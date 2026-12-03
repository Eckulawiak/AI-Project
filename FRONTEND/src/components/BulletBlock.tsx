// One resume bullet point: edited in place, with an Export button that
// copies it to paste anywhere and a button to delete it. Regenerate is on
// the section, not on each bullet.
import React, { useEffect, useRef, useState } from "react";

interface Props {
  id: number;
  index: number; // 1-based, for labels
  section: string;
  text: string;
  edited: boolean;
  onChange: (text: string) => void;
  onExport: () => Promise<boolean>;
  onDelete: () => void;
}

const BulletBlock: React.FC<Props> = ({
  id,
  index,
  section,
  text,
  edited,
  onChange,
  onExport,
  onDelete,
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const label = `${section}, bullet ${index}`;

  // the textarea grows with its text
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const exportIt = async () => {
    if (await onExport()) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <li className="rp-bullet">
      <span className="rp-dot" aria-hidden="true">
        •
      </span>
      <textarea
        ref={ref}
        id={`rp-bullet-${id}`}
        className="rp-bullet-input"
        rows={1}
        value={text}
        aria-label={label}
        maxLength={400}
        onChange={(e) => onChange(e.target.value)}
      />
      {edited && <span className="rp-edited">Edited</span>}
      <button
        type="button"
        className="rp-ctl"
        aria-label={`Export ${label}: copy it to paste anywhere`}
        title="Copy this bullet point to paste anywhere"
        disabled={!text.trim()}
        onClick={exportIt}
      >
        <i className={`bi ${copied ? "bi-clipboard-check" : "bi-box-arrow-up"}`} aria-hidden="true" />{" "}
        <span className="rp-ctl-label">{copied ? "Copied" : "Export"}</span>
      </button>
      <button
        type="button"
        className="rp-icon rp-bullet-delete"
        aria-label={`Delete ${label}`}
        onClick={onDelete}
      >
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
    </li>
  );
};

export default BulletBlock;
