import { supabase } from "../Database/supabaseClient.js";

export async function findStudentByEmail(email: string) {
  const { data } = await supabase
    .from("student")
    .select(
      "student_id, student_qu_email, firstname, lastname, major, password, reset_code, reset_code_expiry",
    )
    .eq("student_qu_email", email)
    .single();
  return data ?? null;
}

export async function findFacultyByEmail(email: string) {
  const { data } = await supabase
    .from("faculty_admin")
    .select(
      "faculty_id, faculty_qu_email, firstname, lastname, type, password, reset_code, reset_code_expiry",
    )
    .eq("faculty_qu_email", email)
    .single();
  return data ?? null;
}

// --- Email verification (migrations/email_verification.sql) ---

export type AccountKind = "student" | "faculty";

const ACCOUNT_TABLE: Record<AccountKind, { table: string; idCol: string }> = {
  student: { table: "student", idCol: "student_id" },
  faculty: { table: "faculty_admin", idCol: "faculty_id" },
};

export interface EmailVerification {
  email_verified: boolean;
  verification_code: string | null;
  verification_code_expiry: string | null;
}

/**
 * Reads an account's verification columns. Returns null if they can't be
 * read (for example the migration hasn't run yet); callers treat that as
 * "verified" so login never breaks because of this feature.
 */
export async function getEmailVerification(
  kind: AccountKind,
  id: number | string,
): Promise<EmailVerification | null> {
  const { table, idCol } = ACCOUNT_TABLE[kind];
  const { data, error } = await supabase
    .from(table)
    .select("email_verified, verification_code, verification_code_expiry")
    .eq(idCol, id)
    .single();
  if (error || !data) return null;
  return data as EmailVerification;
}

export async function updateEmailVerification(
  kind: AccountKind,
  id: number | string,
  fields: Partial<EmailVerification>,
): Promise<void> {
  const { table, idCol } = ACCOUNT_TABLE[kind];
  const { error } = await supabase.from(table).update(fields).eq(idCol, id);
  if (error) throw error;
}
