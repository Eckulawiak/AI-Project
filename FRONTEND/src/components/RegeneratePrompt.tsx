// The pop-up behind a section's Regenerate button: the student can say how
// they want the section rewritten (optional), then regenerate it. The
// instructions go to the AI with that section only; the server keeps its
// rules, so a request can't make it invent experience or results.
import React, { useEffect, useRef, useState } from "react";

const SUGGESTIONS = [
  "Make it shorter",
  "Add more detail",
  "Use stronger action verbs",
  "Focus on teamwork",
  "Focus on leadership",
  "More technical",
  "Highlight the results",
];

const MAX = 200; // same limit as the server

interface Props {
  section: string;
  initial: string;
  onRegenerate: (instructions: string) => void;
  onClose: () => void;
}

const RegeneratePrompt: React.FC<Props> = ({ section, initial, onRegenerate, onClose }) => {
  const [text, setText] = useState(initial);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    // Esc closes; Tab stays inside the pop-up
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = dialogRef.current.querySelectorAll<HTMLElement>("button, textarea");
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const add = (s: string) => {
    const next = text.trim() ? `${text.trim().replace(/[.,;]?$/, "")}, ${s.toLowerCase()}` : s;
    setText(next.slice(0, MAX));
    inputRef.current?.focus();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onRegenerate(text.replace(/\s+/g, " ").trim());
  };

  return (
    <div className="rg-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="rg-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rg-title"
      >
        <form onSubmit={submit}>
          <h2 id="rg-title" className="rg-title">
            Regenerate {section}
          </h2>
          <label htmlFor="rg-input" className="rg-label">
            How should these bullet points be written? <span className="rg-optional">(optional)</span>
          </label>
          <textarea
            id="rg-input"
            ref={inputRef}
            className="ri-input rg-input"
            rows={3}
            maxLength={MAX}
            placeholder="e.g. Focus on the database work and mention I led the team"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(e);
            }}
          />
          <p className="rg-count">
            {text.length}/{MAX}
          </p>
          <div className="rg-suggestions" aria-label="Suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="rg-chip" onClick={() => add(s)}>
                {s}
              </button>
            ))}
          </div>
          <p className="ri-hint rg-note">
            This replaces the bullet points in this section, including any you edited. The AI only
            uses what you've entered for this class, project or research, so it won't add
            experience or results you didn't have.
          </p>
          <div className="rg-actions">
            <button type="button" className="rp-text-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-generate rg-go">
              <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Regenerate
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RegeneratePrompt;
