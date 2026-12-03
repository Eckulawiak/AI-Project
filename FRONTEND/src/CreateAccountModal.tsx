import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useForm, type SubmitHandler } from "react-hook-form";
import { saveSession, type Session } from "./Session";
import { useSchools } from "./hooks/useSchools";
import { validatePassword } from "./passwordRules";
import PasswordRequirements from "./components/PasswordRequirements";
import VerifyEmailCode from "./components/VerifyEmailCode";

interface CreateAccountModalProps {
  showModal: boolean;
  onClose: () => void;
}

interface IFormInput {
  userType: "Student" | "Faculty/Administrator" | "Administrator";
  firstName: string;
  lastName: string;
  email: string;
  school?: string;
  major?: string;
  password: string;
  confirmPassword: string;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL;

if (!API_BASE) {
  throw new Error("VITE_API_BASE_URL is not defined");
}

// Dev/testing only; the backend must also set ALLOW_ADMIN_SIGNUP=true
const ALLOW_ADMIN_SIGNUP = import.meta.env.VITE_ALLOW_ADMIN_SIGNUP === "true";

const CreateAccountModal: React.FC<CreateAccountModalProps> = ({
  showModal,
  onClose,
}) => {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  // Sign-up mirrors Forgot Password: fill in details, then enter the
  // 6-digit code emailed to the QU address.
  const [step, setStep] = useState<"details" | "verify">("details");
  const [pendingEmail, setPendingEmail] = useState("");
  const schools = useSchools();

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm<IFormInput>({
    defaultValues: {
      userType: "Student",
      email: "",
      firstName: "",
      lastName: "",
      school: "",
      major: "",
      password: "",
      confirmPassword: "",
    },
  });

  const userType = watch("userType");
  const password = watch("password");
  const school = watch("school");

  // Only the selected school's majors
  const majorsList = schools.find((s) => String(s.id) === school)?.majors ?? [];

  // A new school invalidates the previously picked major
  useEffect(() => {
    setValue("major", "");
  }, [school, setValue]);

  const onSubmit: SubmitHandler<IFormInput> = async (data) => {
    setServerError("");
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userType: data.userType,
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          major: data.major,
          password: data.password,
          // confirmPassword is intentionally omitted — frontend-only concern
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to create account");
      }

      const body = await res.json();
      if (body.pendingVerification) {
        setPendingEmail(body.email ?? `${data.email}@quinnipiac.edu`);
        setStep("verify");
      } else {
        finishLogin(body);
      }
    } catch (err: any) {
      setServerError(err.message || "Failed to create account");
    } finally {
      setLoading(false);
    }
  };

  const finishLogin = (session: Session) => {
    saveSession({
      token: session.token,
      userType: session.userType,
      userEmail: session.userEmail,
    });

    handleClose();

    if (session.userType === "Student") {
      navigate("/studentdashboard");
    } else if (session.userType === "Administrator") {
      navigate("/adminDashboard");
    } else {
      navigate("/facultyAdmin");
    }
  };

  const handleClose = () => {
    reset();
    setServerError("");
    setStep("details");
    setPendingEmail("");
    onClose();
  };

  if (!showModal) return null;

  return (
    <div
      className="modal fade show d-block"
      style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
      onClick={handleClose}
    >
      <div
        className="modal-dialog modal-dialog-centered modal-dialog-scrollable"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content">
          <div className="modal-header border-0 pb-0">
            <div>
              <h5 className="modal-title fw-bold">
                {step === "details" ? "Create Account" : "Verify Your Email"}
              </h5>
              <p className="text-muted small mb-0">
                {step === "details"
                  ? "We'll email a code to your Quinnipiac address to confirm it's you."
                  : `We sent a 6-digit code to ${pendingEmail}. It expires in 15 minutes.`}
              </p>
            </div>
            <button
              type="button"
              className="btn-close"
              onClick={handleClose}
            ></button>
          </div>
          <div className="modal-body pt-3">
            {/* Step indicators (same style as Forgot Password) */}
            <div className="d-flex gap-2 mb-4">
              {(["details", "verify"] as const).map((s, i) => (
                <div
                  key={s}
                  className="flex-grow-1 rounded"
                  style={{
                    height: 4,
                    backgroundColor:
                      step === s || (i === 0 && step === "verify")
                        ? "#212529"
                        : "#dee2e6",
                    transition: "background-color 0.3s ease",
                  }}
                />
              ))}
            </div>

            {step === "verify" ? (
              <VerifyEmailCode
                email={pendingEmail}
                initialMessage="Account created. Check your inbox for your code."
                onVerified={finishLogin}
                onCancel={handleClose}
                onBack={() => setStep("details")}
              />
            ) : (
            <form onSubmit={handleSubmit(onSubmit)}>
              <div className="mb-3">
                <select className="form-select" {...register("userType")}>
                  <option value="Student">Student</option>
                  <option value="Faculty/Administrator">
                    Faculty/Administrator
                  </option>
                  {ALLOW_ADMIN_SIGNUP && (
                    <option value="Administrator">Administrator</option>
                  )}
                </select>
              </div>

              <div className="mb-3">
                <input
                  type="text"
                  className={`form-control ${errors.firstName ? "is-invalid" : ""}`}
                  placeholder="First Name..."
                  {...register("firstName", {
                    required: "First Name is required",
                  })}
                />
                {errors.firstName && (
                  <div className="invalid-feedback">
                    {errors.firstName.message}
                  </div>
                )}
              </div>

              <div className="mb-3">
                <input
                  type="text"
                  className={`form-control ${errors.lastName ? "is-invalid" : ""}`}
                  placeholder="Last Name..."
                  {...register("lastName", {
                    required: "Last Name is required",
                  })}
                />
                {errors.lastName && (
                  <div className="invalid-feedback">
                    {errors.lastName.message}
                  </div>
                )}
              </div>

              {/* School Dropdown narrows the Major list */}
              {userType === "Student" && (
                <div className="mb-3">
                  <select
                    className={`form-select ${errors.school ? "is-invalid" : ""}`}
                    {...register("school", {
                      required:
                        userType === "Student" ? "School is required" : false,
                    })}
                  >
                    <option value="">Select School...</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {errors.school && (
                    <div className="invalid-feedback">
                      {errors.school.message}
                    </div>
                  )}
                </div>
              )}

              {/* Dynamic Major Dropdown */}
              {userType === "Student" && (
                <div className="mb-3">
                  <select
                    className={`form-select ${errors.major ? "is-invalid" : ""}`}
                    disabled={!school}
                    {...register("major", {
                      required:
                        userType === "Student" ? "Major is required" : false,
                    })}
                  >
                    <option value="">
                      {school ? "Select Major..." : "Select a school first"}
                    </option>
                    {majorsList.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  {errors.major && (
                    <div className="invalid-feedback">
                      {errors.major.message}
                    </div>
                  )}
                </div>
              )}

              <div className="mb-3">
                <div className="input-group">
                  <input
                    type="text"
                    className={`form-control ${errors.email ? "is-invalid" : ""}`}
                    placeholder="Quinnipiac E-Mail"
                    {...register("email", { required: "Email is required" })}
                  />
                  <span className="input-group-text" id="basic-addon2">
                    @quinnipiac.edu
                  </span>
                  {errors.email && (
                    <div className="invalid-feedback">
                      {errors.email.message}
                    </div>
                  )}
                </div>
              </div>

              <PasswordRequirements
                password={password ?? ""}
                className="mb-2"
              />

              <div className="mb-3">
                <input
                  type="password"
                  className={`form-control ${errors.password ? "is-invalid" : ""}`}
                  placeholder="Password"
                  autoComplete="new-password"
                  {...register("password", {
                    validate: (val) => validatePassword(val) ?? true,
                  })}
                />
                {errors.password && (
                  <div className="invalid-feedback">
                    {errors.password.message}
                  </div>
                )}
              </div>

              <div className="mb-3">
                <input
                  type="password"
                  className={`form-control ${errors.confirmPassword ? "is-invalid" : ""}`}
                  placeholder="Confirm Password"
                  {...register("confirmPassword", {
                    required: "Please confirm your password",
                    validate: (val) =>
                      val === password || "Passwords do not match",
                  })}
                />
                {errors.confirmPassword && (
                  <div className="invalid-feedback">
                    {errors.confirmPassword.message}
                  </div>
                )}
              </div>

              {serverError && (
                <div className="alert alert-danger" role="alert">
                  {serverError}
                </div>
              )}

              <div className="d-flex gap-2">
                <button
                  type="submit"
                  className="btn btn-dark flex-grow-1"
                  disabled={loading}
                >
                  {loading ? "Sending Code..." : "Create Account"}
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={handleClose}
                >
                  Cancel
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreateAccountModal;
