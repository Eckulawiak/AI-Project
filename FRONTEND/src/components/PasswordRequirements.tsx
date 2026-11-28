import React from "react";
import { PASSWORD_RULES } from "../passwordRules";

// Live checklist under a password field: each rule turns green once met.
const PasswordRequirements: React.FC<{ password: string }> = ({
  password,
}) => (
  <ul className="list-unstyled small text-start mt-2 mb-0" aria-label="Password requirements">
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
