// Pick one of two resume templates for the generated bullet points
// (REQ-RES-3), with a live preview. The PDF and Word downloads use the same
// layout (see BACKEND ResumeExportModel). Sections are grouped the same way
// as the download: one per kind, where its first block is.
import React from "react";
import type { DraftBlock, ResumeHeader, ResumeTemplate } from "../services/resumeApi";
import { TEMPLATES } from "../career/resumeTemplates";

const SECTION_TITLE: Record<DraftBlock["kind"], string> = {
  course: "Relevant Coursework",
  project: "Projects",
  research: "Research",
};
const UNIVERSITY = "Quinnipiac University";


function sections(blocks: DraftBlock[]) {
  const out: { title: string; entries: { heading: string; bullets: string[] }[] }[] = [];
  const byKind = new Map<string, (typeof out)[number]>();
  for (const b of blocks) {
    const bullets = b.bullets.map((x) => x.text.trim()).filter(Boolean);
    if (bullets.length === 0) continue;
    let s = byKind.get(b.kind);
    if (!s) {
      s = { title: SECTION_TITLE[b.kind], entries: [] };
      byKind.set(b.kind, s);
      out.push(s);
    }
    s.entries.push({ heading: b.heading, bullets });
  }
  return out;
}

// A small drawing of each layout for the picker.
const Thumb: React.FC<{ template: ResumeTemplate }> = ({ template }) => (
  <span className={`rt-thumb rt-thumb-${template}`} aria-hidden="true">
    <span className="rt-thumb-name" />
    <span className="rt-thumb-contact" />
    {[0, 1].map((i) => (
      <span key={i} className="rt-thumb-section">
        <span className="rt-thumb-title" />
        <span className="rt-thumb-line" />
        <span className="rt-thumb-line short" />
      </span>
    ))}
  </span>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="rt-section">
    <h4 className="rt-section-title">{title}</h4>
    {children}
  </section>
);

export const ResumePreview: React.FC<{
  template: ResumeTemplate;
  header: ResumeHeader | null;
  blocks: DraftBlock[];
}> = ({ template, header, blocks }) => {
  const contact = [header?.email, UNIVERSITY].filter(Boolean).join("  |  ");
  const detail = [header?.major, header?.school].filter(Boolean).join(", ");
  return (
    <div className={`rt-paper rt-${template}`}>
      <div className="rt-header">
        <p className="rt-name">{header?.name || "Your Name"}</p>
        <p className="rt-contact">{contact}</p>
      </div>
      <Section title="Education">
        <p className="rt-entry-heading">{UNIVERSITY}</p>
        {detail && <p className="rt-detail">{detail}</p>}
      </Section>
      {sections(blocks).map((s) => (
        <Section key={s.title} title={s.title}>
          {s.entries.map((e, i) => (
            <div className="rt-entry" key={i}>
              <p className="rt-entry-heading">{e.heading}</p>
              <ul className="rt-bullets">
                {e.bullets.map((b, j) => (
                  <li key={j}>{b}</li>
                ))}
              </ul>
            </div>
          ))}
        </Section>
      ))}
    </div>
  );
};

const ResumeTemplatePicker: React.FC<{
  template: ResumeTemplate;
  onChange: (t: ResumeTemplate) => void;
  header: ResumeHeader | null;
  blocks: DraftBlock[];
}> = ({ template, onChange, header, blocks }) => (
  <section className="rp-panel rt-panel" aria-labelledby="rt-title">
    <h2 id="rt-title" className="card-title">
      Choose a template
    </h2>
    <p className="ri-hint">
      Your bullet points are placed into the template you pick. The preview updates as you edit,
      and your downloads use this template.
    </p>
    <div className="rt-choices" role="radiogroup" aria-label="Resume template">
      {TEMPLATES.map((t) => (
        <label key={t.id} className={`rt-choice${template === t.id ? " selected" : ""}`}>
          <input
            type="radio"
            name="resume-template"
            value={t.id}
            checked={template === t.id}
            onChange={() => onChange(t.id)}
          />
          <Thumb template={t.id} />
          <span className="rt-choice-text">
            <strong>{t.name}</strong>
            <span>{t.blurb}</span>
          </span>
        </label>
      ))}
    </div>
    <div className="rt-preview-wrap">
      <p className="rt-preview-label">
        Preview: {TEMPLATES.find((t) => t.id === template)!.name}
      </p>
      <ResumePreview template={template} header={header} blocks={blocks} />
    </div>
  </section>
);

export default ResumeTemplatePicker;
