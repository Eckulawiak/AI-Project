import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm, type SubmitHandler } from "react-hook-form";
import { saveSession } from "./Session";
import ForgotPasswordModal from "./ForgotPasswordModal";
import VerifyEmailCode from "./components/VerifyEmailCode";
import type { Session } from "./Session";

interface LoginModalProps {
  showModal: boolean;
  onClose: () => void;
}

interface ILoginInput {
  email: string;
  password: string;
}

const LoginModal: React.FC<LoginModalProps> = ({ showModal, onClose }) => {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  // Set when an account that never confirmed its email tries to log in
  const [unverifiedEmail, setUnverifiedEmail] = useState("");

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ILoginInput>();

  const onSubmit: SubmitHandler<ILoginInput> = async (data) => {
    setServerError("");
    setLoading(true);

    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_BASE_URL}/api/auth/login`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: data.email,
            password: data.password,
          }),
        },
      );

      if (!res.ok) {
        const err = await res.json();
        if (err.code === "EMAIL_NOT_VERIFIED") {
          const email = data.email.trim();
          setUnverifiedEmail(
            email.endsWith("@quinnipiac.edu") ? email : `${email}@quinnipiac.edu`,
          );
          return;
        }
        throw new Error(err.error || "Login failed");
      }

      finishLogin(await res.json());
    } catch (err: any) {
      setServerError(err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const finishLogin = (session: Session) => {
    saveSession(session);
    setUnverifiedEmail("");
    handleClose();

    if (session.userType === "Administrator") navigate("/adminDashboard");
    else if (session.userType === "Student") navigate("/studentdashboard");
    else navigate("/facultyAdmin");
  };

  const handleClose = () => {
    reset();
    setServerError("");
    onClose();
  };

  const handleForgotPassword = (e: React.MouseEvent) => {
    e.preventDefault();
    reset();
    setServerError("");
    setShowForgotPassword(true);
  };

  if (!showModal) return null;

  return (
    <>
      <div
        className="modal fade show d-block"
        style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
        onClick={handleClose}
      >
        <div
          className="modal-dialog modal-dialog-centered"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content">
            <div className="modal-header">
              <button
                type="button"
                className="btn-close"
                onClick={handleClose}
              ></button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleSubmit(onSubmit)}>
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

                <div className="mb-3">
                  <input
                    type="password"
                    className={`form-control ${errors.password ? "is-invalid" : ""}`}
                    placeholder="Password"
                    {...register("password", {
                      required: "Password is required",
                    })}
                  />
                  {errors.password && (
                    <div className="invalid-feedback">
                      {errors.password.message}
                    </div>
                  )}
                </div>

                {serverError && (
                  <div className="alert alert-danger" role="alert">
                    {serverError}
                  </div>
                )}

                <a href="#" onClick={handleForgotPassword}>
                  Forgot Password
                </a>
                <br />

                <div className="d-flex gap-2">
                  <button
                    type="submit"
                    className="btn btn-dark flex-grow-1"
                    disabled={loading}
                  >
                    {loading ? "Logging In..." : "Log In"}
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
            </div>
          </div>
        </div>
      </div>

      {/* Verify Email modal stacked on top, for accounts that never
          entered their sign-up code */}
      {unverifiedEmail && (
        <div
          className="modal fade show d-block"
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
          onClick={() => setUnverifiedEmail("")}
        >
          <div
            className="modal-dialog modal-dialog-centered"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content">
              <div className="modal-header border-0 pb-0">
                <div>
                  <h5 className="modal-title fw-bold">Verify Your Email</h5>
                  <p className="text-muted small mb-0">
                    Your account isn't verified yet. We're sending a 6-digit
                    code to {unverifiedEmail}. It expires in 15 minutes.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-close"
                  onClick={() => setUnverifiedEmail("")}
                />
              </div>
              <div className="modal-body pt-3">
                <VerifyEmailCode
                  email={unverifiedEmail}
                  sendOnMount
                  onVerified={finishLogin}
                  onCancel={() => setUnverifiedEmail("")}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Forgot Password modal stacked on top */}
      <ForgotPasswordModal
        showModal={showForgotPassword}
        onClose={() => setShowForgotPassword(false)}
      />
    </>
  );
};

export default LoginModal;
