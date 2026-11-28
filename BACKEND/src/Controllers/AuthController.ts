import { type Request, type Response } from "express";
import { supabase } from "../Database/supabaseClient.js";
import {
  findFacultyByEmail,
  findStudentByEmail,
  getEmailVerification,
  updateEmailVerification,
  type AccountKind,
} from "../Models/UserModel.js";
import {
  verifyPassword,
  hashPassword,
  validatePassword,
} from "../Utils/password.js";
import { signToken } from "../Utils/jwt.js";
import { getMajors } from "../Models/MajorsModel.js";
import { findMajorByName } from "../Models/MajorModel.js";
import nodemailer from "nodemailer";

// --- 0. SHARED HELPERS ---

function toQuEmail(email: string): string {
  const trimmed = String(email).trim();
  return trimmed.endsWith("@quinnipiac.edu")
    ? trimmed
    : `${trimmed}@quinnipiac.edu`;
}

const CODE_TTL_MS = 15 * 60 * 1000;

function codeExpiry(): string {
  return new Date(Date.now() + CODE_TTL_MS).toISOString();
}

// Accounts made before email verification existed, or while the migration
// hasn't run, count as verified so they can still sign in.
async function isEmailVerified(
  kind: AccountKind,
  id: number | string,
): Promise<boolean> {
  const v = await getEmailVerification(kind, id);
  return v === null || v.email_verified !== false;
}

const EMAIL_NOT_VERIFIED = {
  error:
    "Please verify your email before signing in. We can send you a new code.",
  code: "EMAIL_NOT_VERIFIED",
};

// --- 1. LOGIN & LOGOUT ---

export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const fullEmail = email.endsWith("@quinnipiac.edu")
    ? email
    : `${email}@quinnipiac.edu`;

  // Check Student table
  const student = await findStudentByEmail(fullEmail);
  if (student && (await verifyPassword(password, student.password))) {
    if (!(await isEmailVerified("student", student.student_id)))
      return res.status(403).json(EMAIL_NOT_VERIFIED);

    const token = signToken({
      userId: student.student_id,
      userType: "Student",
      userEmail: student.student_qu_email,
    });

    try {
      await supabase.from("auditlogs").insert({
        user_id: student.student_id,
        email: student.student_qu_email || fullEmail,
        user_type: "STUDENT",
        action: "LOGIN",
      });
    } catch (auditError) {
      console.error("Failed to insert student audit log:", auditError);
    }

    return res.json({ token, userType: "Student" });
  }

  // Check Faculty table
  const faculty = await findFacultyByEmail(fullEmail);
  if (faculty && (await verifyPassword(password, faculty.password))) {
    if (!(await isEmailVerified("faculty", faculty.faculty_id)))
      return res.status(403).json(EMAIL_NOT_VERIFIED);

    const userTypeStr =
      faculty.type === true ? "Administrator" : "Faculty/Administrator";
    const token = signToken({
      userId: faculty.faculty_id,
      userType: userTypeStr,
      userEmail: fullEmail,
    });

    try {
      await supabase.from("auditlogs").insert({
        user_id: faculty.faculty_id,
        email: fullEmail,
        user_type: faculty.type === true ? "ADMIN" : "FACULTY",
        action: "LOGIN",
      });
    } catch (auditError) {
      console.error("Failed to insert faculty/admin audit log:", auditError);
    }

    return res.json({ token, userType: userTypeStr });
  }

  return res.status(401).json({ error: "Invalid email or password" });
};

export const logout = async (req: Request, res: Response) => {
  const { user_id, email, user_type } = req.body;
  if (user_id && email && user_type) {
    try {
      await supabase.from("auditlogs").insert({
        user_id,
        email,
        user_type,
        action: "LOGOUT",
      });
    } catch (auditError) {
      console.error("Failed to insert logout audit log:", auditError);
    }
  }
  return res.json({ message: "Logged out successfully" });
};

// --- 2. REGISTRATION ---

export const fetchMajors = async (_req: Request, res: Response) => {
  try {
    const majors = await getMajors();
    res.json(majors);
  } catch (error: any) {
    console.error("Error fetching majors:", error);
    res.status(500).json({ error: "Failed to fetch majors" });
  }
};

// Sign-up creates the account unverified and emails a 6-digit code, the
// same way Forgot Password does. The user gets a session only after
// POST /verify-email. Signing up again with an email that is still
// unverified replaces the details and sends a fresh code, so an abandoned
// sign-up never locks the address.
export const register = async (req: Request, res: Response) => {
  const { userType, firstName, lastName, email, major, password } = req.body;

  if (!email || !password || !firstName || !lastName) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const passwordError = validatePassword(password);
  if (passwordError) return res.status(400).json({ error: passwordError });

  const fullEmail = toQuEmail(email);
  const hashedPassword = await hashPassword(password);
  const code = generateCode();
  const pending = {
    email_verified: false,
    verification_code: code,
    verification_code_expiry: codeExpiry(),
  };
  const alreadyExists = () =>
    res.status(409).json({ error: "An account with this email already exists" });

  if (userType === "Student") {
    const { data: existing } = await supabase
      .from("student")
      .select("student_id")
      .eq("student_qu_email", fullEmail)
      .maybeSingle();

    const majorRow = major ? await findMajorByName(major) : null;
    const details = {
      password: hashedPassword,
      firstname: firstName,
      lastname: lastName,
      major: major,
      major_id: majorRow?.id ?? null,
    };

    if (existing) {
      if (await isEmailVerified("student", existing.student_id))
        return alreadyExists();
      const { error } = await supabase
        .from("student")
        .update({ ...details, ...pending })
        .eq("student_id", existing.student_id);
      if (error) return res.status(500).json({ error: error.message });
    } else {
      const { error } = await supabase
        .from("student")
        .insert({ student_qu_email: fullEmail, ...details, ...pending });
      if (error) return res.status(500).json({ error: error.message });
    }
  } else {
    // Admin self-signup is for dev/testing only and must be switched on
    // explicitly with ALLOW_ADMIN_SIGNUP=true.
    const isAdmin = userType === "Administrator";
    if (isAdmin && process.env.ALLOW_ADMIN_SIGNUP !== "true") {
      return res
        .status(403)
        .json({ error: "Administrator sign-up is disabled" });
    }

    const { data: existing } = await supabase
      .from("faculty_admin")
      .select("faculty_id")
      .eq("faculty_qu_email", fullEmail)
      .maybeSingle();

    const details = {
      password: hashedPassword,
      firstname: firstName,
      lastname: lastName,
      type: isAdmin,
    };

    if (existing) {
      if (await isEmailVerified("faculty", existing.faculty_id))
        return alreadyExists();
      const { error } = await supabase
        .from("faculty_admin")
        .update({ ...details, ...pending })
        .eq("faculty_id", existing.faculty_id);
      if (error) return res.status(500).json({ error: error.message });
    } else {
      const { error } = await supabase
        .from("faculty_admin")
        .insert({ faculty_qu_email: fullEmail, ...details, ...pending });
      if (error) return res.status(500).json({ error: error.message });
    }
  }

  try {
    await sendVerificationEmail(fullEmail, code);
  } catch (error) {
    console.error("Verification Email Error:", error);
    return res.status(502).json({
      error:
        "We couldn't send your verification email. Please try again in a minute.",
    });
  }

  return res.status(201).json({ pendingVerification: true, email: fullEmail });
};

// Finds the student or faculty/admin account for an email and builds the
// session it would sign in with.
async function findAccount(fullEmail: string) {
  const student = await findStudentByEmail(fullEmail);
  if (student) {
    return {
      kind: "student" as AccountKind,
      id: student.student_id,
      session: () => ({
        token: signToken({
          userId: student.student_id,
          userType: "Student",
          userEmail: student.student_qu_email,
        }),
        userType: "Student",
        userEmail: student.student_qu_email,
      }),
    };
  }
  const faculty = await findFacultyByEmail(fullEmail);
  if (faculty) {
    const userType =
      faculty.type === true ? "Administrator" : "Faculty/Administrator";
    return {
      kind: "faculty" as AccountKind,
      id: faculty.faculty_id,
      session: () => ({
        token: signToken({
          userId: faculty.faculty_id,
          userType,
          userEmail: faculty.faculty_qu_email,
        }),
        userType,
        userEmail: faculty.faculty_qu_email,
      }),
    };
  }
  return null;
}

export const verifyEmail = async (req: Request, res: Response) => {
  try {
    const { email, code } = req.body;
    if (!email || !code)
      return res.status(400).json({ error: "Email and code are required" });

    const account = await findAccount(toQuEmail(email));
    if (!account) return res.status(400).json({ error: "Invalid request" });

    const v = await getEmailVerification(account.kind, account.id);
    if (!v || v.email_verified)
      return res
        .status(400)
        .json({ error: "This email is already verified. Please sign in." });

    if (!v.verification_code || v.verification_code !== String(code).trim())
      return res.status(400).json({ error: "Invalid or expired code" });
    if (
      !v.verification_code_expiry ||
      new Date(v.verification_code_expiry) < new Date()
    )
      return res.status(400).json({ error: "Code has expired" });

    await updateEmailVerification(account.kind, account.id, {
      email_verified: true,
      verification_code: null,
      verification_code_expiry: null,
    });

    return res.json(account.session());
  } catch (error) {
    console.error("Verify Email Error:", error);
    res.status(500).json({ error: "Failed to verify email" });
  }
};

export const resendVerification = async (req: Request, res: Response) => {
  const generic = {
    message: "If that account still needs verifying, a new code was sent.",
  };
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });

    const fullEmail = toQuEmail(email);
    const account = await findAccount(fullEmail);
    if (!account) return res.json(generic);

    const v = await getEmailVerification(account.kind, account.id);
    if (!v || v.email_verified) return res.json(generic);

    const code = generateCode();
    await updateEmailVerification(account.kind, account.id, {
      verification_code: code,
      verification_code_expiry: codeExpiry(),
    });
    await sendVerificationEmail(fullEmail, code);
    res.json(generic);
  } catch (error) {
    console.error("Resend Verification Error:", error);
    res.status(500).json({ error: "Failed to send a new code" });
  }
};

// --- 3. EMAILED CODES (password reset + email verification) ---

function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendCodeEmail(
  toEmail: string,
  code: string,
  { subject, heading, intro, ignore }: Record<string, string>,
): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });

  await transporter.sendMail({
    from: `"QU Career Services" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject,
    html: `
      <div style="font-family: sans-serif; max-width: 400px; margin: 0 auto;">
        <h2>${heading}</h2>
        <p>${intro} It expires in <strong>15 minutes</strong>.</p>
        <div style="font-size: 2rem; font-weight: bold; letter-spacing: 5px; text-align: center; margin: 20px 0;">${code}</div>
        <p>${ignore}</p>
      </div>
    `,
  });
}

function sendResetEmail(toEmail: string, code: string): Promise<void> {
  return sendCodeEmail(toEmail, code, {
    subject: "Your Password Reset Code",
    heading: "Password Reset",
    intro:
      "Use the code below to reset your Quinnipiac account password.",
    ignore: "If you didn't request this, you can ignore this email.",
  });
}

function sendVerificationEmail(toEmail: string, code: string): Promise<void> {
  return sendCodeEmail(toEmail, code, {
    subject: "Verify Your Email",
    heading: "Verify Your Email",
    intro:
      "Use the code below to finish creating your QU Career Services account.",
    ignore:
      "If you didn't try to create an account, you can ignore this email.",
  });
}

export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });

    const fullEmail = email.endsWith("@quinnipiac.edu")
      ? email
      : `${email}@quinnipiac.edu`;
    const student = await findStudentByEmail(fullEmail);
    const faculty = student ? null : await findFacultyByEmail(fullEmail);
    const user = student ?? faculty;

    if (!user)
      return res.json({
        message: "If that email matches an account, a reset code was sent.",
      });

    const code = generateCode();
    const expiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    if (student) {
      await supabase
        .from("student")
        .update({ reset_code: code, reset_code_expiry: expiry })
        .eq("student_id", student.student_id);
    } else {
      await supabase
        .from("faculty_admin")
        .update({ reset_code: code, reset_code_expiry: expiry })
        .eq("faculty_id", faculty!.faculty_id);
    }

    await sendResetEmail(fullEmail, code);
    res.json({
      message: "If that email matches an account, a reset code was sent.",
    });
  } catch (error: any) {
    console.error("Forgot Password Error:", error);
    res
      .status(500)
      .json({ error: "Failed to process forgot password request." });
  }
};

export const verifyCode = async (req: Request, res: Response) => {
  try {
    const { email, code } = req.body;
    if (!email || !code)
      return res.status(400).json({ error: "Email and code are required" });

    const fullEmail = email.endsWith("@quinnipiac.edu")
      ? email
      : `${email}@quinnipiac.edu`;
    const student = await findStudentByEmail(fullEmail);
    const faculty = student ? null : await findFacultyByEmail(fullEmail);
    const user = student ?? faculty;

    if (!user) return res.status(400).json({ error: "Invalid request" });

    const storedCode = (user as any).reset_code;
    const expiry: string = (user as any).reset_code_expiry;

    if (!storedCode || storedCode !== code)
      return res.status(400).json({ error: "Invalid or expired code" });
    if (new Date(expiry) < new Date())
      return res.status(400).json({ error: "Code has expired" });

    res.json({ message: "Code verified" });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to verify code" });
  }
};

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword)
      return res.status(400).json({ error: "All fields are required" });

    const passwordError = validatePassword(newPassword);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const fullEmail = email.endsWith("@quinnipiac.edu")
      ? email
      : `${email}@quinnipiac.edu`;
    const student = await findStudentByEmail(fullEmail);
    const faculty = student ? null : await findFacultyByEmail(fullEmail);
    const user = student ?? faculty;

    if (!user) return res.status(400).json({ error: "Invalid request" });

    const storedCode = (user as any).reset_code;
    const expiry: string = (user as any).reset_code_expiry;

    if (!storedCode || storedCode !== code)
      return res.status(400).json({ error: "Invalid or expired code" });
    if (new Date(expiry) < new Date())
      return res.status(400).json({ error: "Code has expired" });

    const hashed = await hashPassword(newPassword);

    if (student) {
      await supabase
        .from("student")
        .update({ password: hashed, reset_code: null, reset_code_expiry: null })
        .eq("student_id", student.student_id);
      const token = signToken({
        userId: student.student_id,
        userType: "Student",
        userEmail: student.student_qu_email,
      });
      return res.json({ token, userType: "Student" });
    } else {
      await supabase
        .from("faculty_admin")
        .update({ password: hashed, reset_code: null, reset_code_expiry: null })
        .eq("faculty_id", faculty!.faculty_id);
      const userTypeStr =
        faculty!.type === true ? "Administrator" : "Faculty/Administrator";
      const token = signToken({
        userId: faculty!.faculty_id,
        userType: userTypeStr,
        userEmail: faculty!.faculty_qu_email,
      });
      return res.json({ token, userType: userTypeStr });
    }
  } catch (e: unknown) {
    res.status(500).json({ error: "Internal error resetting password" });
  }
};

// --- 4. PROFILE MANAGEMENT ---

export const getProfile = async (req: Request, res: Response) => {
  try {
    const { userId, userType } = req.user!;

    if (userType === "Student") {
      const { data, error } = await supabase
        .from("student")
        .select("firstname, lastname, student_qu_email, major, major_id, career_goal")
        .eq("student_id", userId)
        .single();
      if (error || !data)
        return res.status(404).json({ error: "Student account not found" });
      return res.json({
        firstName: data.firstname,
        lastName: data.lastname,
        email: data.student_qu_email,
        major: data.major,
        majorId: data.major_id,
        careerGoal: data.career_goal ?? null,
      });
    } else {
      const { data, error } = await supabase
        .from("faculty_admin")
        .select("firstname, lastname, faculty_qu_email")
        .eq("faculty_id", userId)
        .single();
      if (error || !data)
        return res.status(404).json({ error: "Faculty account not found" });
      return res.json({
        firstName: data.firstname,
        lastName: data.lastname,
        email: data.faculty_qu_email,
      });
    }
  } catch (e: unknown) {
    res.status(500).json({ error: "Internal server error" });
  }
};

export const updateProfile = async (req: Request, res: Response) => {
  try {
    const { userId, userType } = req.user!;
    const { firstName, lastName, major, password } = req.body;

    if (!firstName?.trim() || !lastName?.trim()) {
      return res
        .status(400)
        .json({ error: "First and last name are required" });
    }
    if (password) {
      const passwordError = validatePassword(password);
      if (passwordError) return res.status(400).json({ error: passwordError });
    }

    const updatePayload: Record<string, any> = {
      firstname: firstName.trim(),
      lastname: lastName.trim(),
    };
    if (password) updatePayload.password = await hashPassword(password);

    if (userType === "Student") {
      if (major !== undefined) {
        updatePayload.major = major.trim();
        updatePayload.major_id =
          (await findMajorByName(major.trim()))?.id ?? null;
      }
      const { error } = await supabase
        .from("student")
        .update(updatePayload)
        .eq("student_id", userId);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from("faculty_admin")
        .update(updatePayload)
        .eq("faculty_id", userId);
      if (error) throw error;
    }

    res.json({ message: "Profile updated successfully" });
  } catch (e: unknown) {
    res.status(500).json({ error: "Failed to update profile" });
  }
};
