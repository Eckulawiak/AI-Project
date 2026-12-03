import React from "react";
import { PASSWORD_RULES } from "../passwordRules";

// Live checklist for a password field: each rule turns green once met.
// className overrides the default spacing (below a field: "mt-2 mb-0").
const PasswordRequirements: React.FC<{
  password: string;
  className?: string;
}> = ({ password, className = "mt-2 mb-0" }) => (
  <ul
    className={`list-unstyled small text-start ${className}`}
    aria-label="Password requirements"
  >
    {PASSWORD_RULES.map((rule) => {
      const met = rule.ok(password);
      return (
        <li key={rule.label} className={met ? "text-success" : "text-muted"}>
          <i
            className={`bi ${met ? "bi-check-circle-fill" : "bi-circle"} me-2`}
            aria-hidden="true"
          />
          {rule.label}
          <span className="visually-hidden">{met ? " (met)" : " (not met)"}</span>
        </li>
      );
    })}
  </ul>
);

export default PasswordRequirements;
