// One resume bullet point in its own block (REQ-RES-3), with Edit, Save,
// Export and Regenerate suggestion controls. Edit opens it for typing;
// Save keeps the change and saves the resume right away; Export copies the
// bullet to paste anywhere; Regenerate asks the AI for a new version of
// this bullet only.
import React, { useEffect, useRef, useState } from "react";

// A textarea that grows with its text.
const BulletInput: React.FC<{
  id: string;
  value: string;
  label: string;
  onChange: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
}> = ({ id, value, label, onChange, onSave, onCancel }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      id={id}
      className="rp-bullet-input"
      rows={1}
      value={value}
      aria-label={label}
      maxLength={400}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onSave();
      }}
    />
  );
};

interface Props {
  id: number;
  index: number; // 1-based, for labels
  section: string;
  text: string;
  edited: boolean;
  // the saved resume already has this bullet as it is now
  saved: boolean;
  regenerating: boolean;
  error?: string;
  onChange: (text: string) => void;
  onSave: () => void;
  onExport: () => Promise<boolean>;
  onRegenerate: () => void;
  onDelete: () => void;
}

const BulletBlock: React.FC<Props> = ({
  id,
  index,
  section,
  text,
  edited,
  saved,
  regenerating,
  error,
  onChange,
  onSave,
  onExport,
  onRegenerate,
  onDelete,
}) => {
  // a new, empty bullet starts open for typing
  const [editing, setEditing] = useState(text === "");
  const [before, setBefore] = useState(text);
  const [copied, setCopied] = useState(false);
  const [slow, setSlow] = useState(false);
  const label = `${section}, bullet ${index}`;

  // REQ-PERF-1: the "writing" note only after a second
  useEffect(() => {
    if (!regenerating) return setSlow(false);
    const t = window.setTimeout(() => setSlow(true), 1000);
    return () => window.clearTimeout(t);
  }, [regenerating]);

  const startEdit = () => {
    setBefore(text);
    setEditing(true);
  };
  const save = () => {
    setEditing(false);
    onSave();
  };
  const cancel = () => {
    onChange(before);
    setEditing(false);
  };
  const exportIt = async () => {
    if (await onExport()) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const canSave = editing ? text.trim() !== "" : !saved;

  return (
    <li className={`rp-bullet-block${editing ? " editing" : ""}`} aria-busy={regenerating}>
      <div className="rp-bullet-main">
        <span className="rp-dot" aria-hidden="true">
          •
        </span>
        {editing ? (
          <BulletInput
            id={`rp-bullet-${id}`}
            value={text}
            label={label}
            onChange={onChange}
            onSave={() => canSave && save()}
            onCancel={cancel}
          />
        ) : (
          <p className="rp-bullet-text" id={`rp-bullet-${id}`}>
            {text || <span className="rp-bullet-empty">Empty bullet point</span>}
          </p>
        )}
        {edited && !editing && <span className="rp-edited">Edited</span>}
        <button
          type="button"
          className="rp-icon rp-bullet-delete"
          aria-label={`Delete ${label}`}
          disabled={regenerating}
          onClick={onDelete}
        >
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
      </div>

      {regenerating && slow && (
        <p className="rp-loading rp-bullet-note" role="status">
          <span className="rp-spinner" aria-hidden="true" /> Writing a new suggestion…
        </p>
      )}
      {error && !regenerating && (
        <p className="rp-bullet-error" role="alert">
          <i className="bi bi-exclamation-circle" aria-hidden="true" /> {error}
        </p>
      )}

      <div className="rp-bullet-controls" role="group" aria-label={`Controls for ${label}`}>
        {editing ? (
          <button type="button" className="rp-ctl" onClick={cancel}>
            <i className="bi bi-x-circle" aria-hidden="true" /> Cancel
          </button>
        ) : (
          <button
            type="button"
            className="rp-ctl"
            aria-label={`Edit ${label}`}
            disabled={regenerating}
            onClick={startEdit}
          >
            <i className="bi bi-pencil" aria-hidden="true" /> Edit
          </button>
        )}
        <button
          type="button"
          className={`rp-ctl${canSave ? " primary" : ""}`}
          aria-label={canSave ? `Save ${label}` : `${label} is saved`}
          disabled={!canSave || regenerating}
          onClick={save}
        >
          <i className={`bi ${canSave ? "bi-floppy" : "bi-check2"}`} aria-hidden="true" />{" "}
          {canSave ? "Save" : "Saved"}
        </button>
        <button
          type="button"
          className="rp-ctl"
          aria-label={`Export ${label}: copy it to paste anywhere`}
          title="Copy this bullet point to paste anywhere"
          disabled={!text.trim() || regenerating}
          onClick={exportIt}
        >
          <i className={`bi ${copied ? "bi-clipboard-check" : "bi-box-arrow-up"}`} aria-hidden="true" />{" "}
          {copied ? "Copied" : "Export"}
        </button>
        <button
          type="button"
          className="rp-ctl"
          aria-label={`Regenerate suggestion for ${label}`}
          title="Ask the AI for a new version of this bullet point only"
          disabled={regenerating || editing}
          onClick={onRegenerate}
        >
          <i className="bi bi-arrow-clockwise" aria-hidden="true" />{" "}
          {error ? "Retry" : "Regenerate"}
        </button>
      </div>
    </li>
  );
};

export default BulletBlock;
