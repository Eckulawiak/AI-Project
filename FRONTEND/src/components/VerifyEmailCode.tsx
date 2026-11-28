import React, { useEffect, useRef, useState } from "react";
import type { Session } from "../Session";

// The "enter your 6-digit code" step of sign-up. Same look and behaviour as
// the code step of Forgot Password, but it calls /verify-email and
// /resend-verification. Used by Create Account (right after sign-up) and by
// Log In (when an unverified account tries to sign in).

interface VerifyEmailCodeProps {
  /** Full QU email address the code was sent to. */
  email: string;
  /** Message shown above the code box (e.g. "We sent you a code"). */
  initialMessage?: string;
  /** Ask the server for a fresh code as soon as this step opens. */
  sendOnMount?: boolean;
  onVerified: (session: Session) => void;
  onCancel: () => void;
  /** Optional link back to the previous step. */
  onBack?: () => void;
}

const API = import.meta.env.VITE_API_BASE_URL;

const VerifyEmailCode: React.FC<VerifyEmailCodeProps> = ({
  email,
  initialMessage = "",
  sendOnMount = false,
  onVerified,
  onCancel,
  onBack,
}) => {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState(initialMessage);
  const sentOnMount = useRef(false);

  const handleResend = async () => {
    setError("");
    setResending(true);
    try {
      const res = await fetch(`${API}/api/auth/resend-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Couldn't send a new code");
      }
      setCode("");
      setSuccessMessage("A new code has been sent. Check your inbox.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResending(false);
    }
  };

  useEffect(() => {
    if (sendOnMount && !sentOnMount.current) {
      sentOnMount.current = true;
      handleResend();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendOnMount]);

  const handleVerify = async () => {
    if (code.trim().length !== 6)
      return setError("Please enter the 6-digit code.");
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: code.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Invalid code");
      }
      onVerified((await res.json()) as Session);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {successMessage && (
        <div className="alert alert-success py-2 small">{successMessage}</div>
      )}
      <div className="mb-3">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="form-control text-center fs-4 fw-bold"
          placeholder="000000"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && handleVerify()}
          style={{ letterSpacing: "0.4em" }}
          aria-label="6-digit verification code"
          autoFocus
        />
      </div>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <div className="d-flex gap-2 mb-2">
        <button
          type="button"
          className="btn btn-dark flex-grow-1"
          onClick={handleVerify}
          disabled={loading || code.length !== 6}
        >
          {loading ? "Verifying..." : "Verify & Log In"}
        </button>
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
      <div className="d-flex justify-content-between">
        {onBack ? (
          <button
            type="button"
            className="btn btn-link btn-sm p-0 text-muted"
            onClick={onBack}
          >
            ← Back
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="btn btn-link btn-sm p-0 text-muted"
          onClick={handleResend}
          disabled={resending}
        >
          {resending ? "Sending..." : "Resend code"}
        </button>
      </div>
    </div>
  );
};

export default VerifyEmailCode;
