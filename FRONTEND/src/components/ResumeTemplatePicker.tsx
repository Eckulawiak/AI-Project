// Pick one of two resume templates for the generated bullet points
// (REQ-RES-3), with a live preview. The PDF and Word downloads use the same
// layout (see BACKEND ResumeExportModel). Sections are grouped the same way
// as the download: one per kind, where its first block is.
import React from "react";
import type {
  DraftBlock,
  ResumeDetails,
  ResumeHeader,
  ResumeTemplate,
} from "../services/resumeApi";
import type { StudentProject } from "../services/projectsApi";
import { TEMPLATES } from "../career/resumeTemplates";

const SECTION_TITLE: Record<DraftBlock["kind"], string> = {
  course: "Academic Highlights",
  project: "Projects",
  research: "Research",
  experience: "Experience",
  activity: "Activities & Leadership",
};
const UNIVERSITY = "Quinnipiac University";

type Line = { label: string; text: string };
type Entry = {
  heading: string;
  headingRight?: string;
  detail?: string;
  detailRight?: string;
  lines?: Line[];
  bullets: string[];
};
type Sec = { title: string; entries: Entry[]; lines?: Line[] };

const dateRange = (start?: string | null, end?: string | null) =>
  start && end ? `${start} – ${end}` : start || end || "";
const displayUrl = (url: string) =>
  url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");

// Same grouping as the download (BACKEND ResumeExportModel.buildResumeContent).
function sections(
  blocks: DraftBlock[],
  details: ResumeDetails | null,
  entries: Record<string, StudentProject>,
) {
  const out: Sec[] = [];
  const byKind = new Map<string, Sec>();
  for (const b of blocks) {
    const bullets = b.bullets.map((x) => x.text.trim()).filter(Boolean);
    if (bullets.length === 0) continue;
    let s = byKind.get(b.kind);
    if (!s) {
      s = { title: SECTION_TITLE[b.kind], entries: [] };
      byKind.set(b.kind, s);
      out.push(s);
    }
    const m = entries[b.key];
    s.entries.push({
      heading: b.heading,
      headingRight: dateRange(m?.startDate, m?.endDate) || undefined,
      detail: m?.organization || undefined,
      detailRight: m?.location || undefined,
      bullets,
    });
  }
  if (details?.certifications.length)
    out.push({
      title: "Certifications",
      entries: [],
      lines: details.certifications.map((c) => {
        const source = [c.issuer, c.date].filter(Boolean).join(", ");
        return { label: c.name, text: [source && `(${source})`, c.description].filter(Boolean).join(" ") };
      }),
    });
  const itemLine = (x: { title: string; date: string; description: string }): Line => ({
    label: x.title,
    text: [x.date && `(${x.date})`, x.description].filter(Boolean).join(" "),
  });
  if (details?.achievements?.length)
    out.push({ title: "Notable Achievements", entries: [], lines: details.achievements.map(itemLine) });
  for (const c of details?.customSections ?? [])
    if (c.items.length) out.push({ title: c.heading, entries: [], lines: c.items.map(itemLine) });
  return out;
}

// "NUR 210: Health Assessment" -> "Health Assessment": the classes on the
// resume, for the Relevant Coursework line (same as the download).
function courseNames(blocks: DraftBlock[]) {
  const names = blocks
    .filter((b) => b.kind === "course" && b.bullets.some((x) => x.text.trim()))
    .map((b) => b.heading.replace(/^[^:]*:\s*/, "").trim())
    .filter(Boolean);
  return [...new Set(names)];
}

function education(
  header: ResumeHeader | null,
  details: ResumeDetails | null,
  courses: string[],
): Entry[] {
  const coursework: Line[] = courses.length
    ? [{ label: "Relevant Coursework", text: courses.join(", ") }]
    : [];
  if (!details?.education.length) {
    const detail = [header?.major, header?.school].filter(Boolean).join(", ");
    return [{ heading: UNIVERSITY, detail: detail || undefined, lines: coursework, bullets: [] }];
  }
  // the QU entry gets the line; without one, the first school does
  const quIndex = Math.max(
    0,
    details.education.findIndex((e) => /quinnipiac/i.test(e.institution)),
  );
  return details.education.map((e, i) => {
    const lines: Line[] = [];
    if (e.honors) lines.push({ label: "Honors", text: e.honors });
    if (i === quIndex) lines.push(...coursework);
    return {
      heading: e.institution,
      headingRight: e.location || undefined,
      // GPA would go here, after the degree
      detail: [e.degree, e.field].filter(Boolean).join(", ") || undefined,
      detailRight: dateRange(e.startDate, e.endDate) || undefined,
      lines,
      bullets: [],
    };
  });
}

function contact(header: ResumeHeader | null, details: ResumeDetails | null) {
  const email = details?.contactEmail || header?.email;
  const parts = [
    email,
    details?.phone,
    details?.location,
    details?.linkedinUrl && displayUrl(details.linkedinUrl),
    details?.websiteUrl && displayUrl(details.websiteUrl),
  ].filter(Boolean) as string[];
  if (parts.length <= 1) parts.push(UNIVERSITY);
  return parts.join("  |  ");
}

const Row: React.FC<{ className: string; text?: string; right?: string }> = ({
  className,
  text,
  right,
}) => (
  <p className={`${className} rt-row`}>
    <span>{text}</span>
    {right && <span className="rt-right">{right}</span>}
  </p>
);

const EntryView: React.FC<{ e: Entry }> = ({ e }) => (
  <div className="rt-entry">
    <Row className="rt-entry-heading" text={e.heading} right={e.headingRight} />
    {(e.detail || e.detailRight) && <Row className="rt-detail" text={e.detail} right={e.detailRight} />}
    {e.lines?.map((l, i) => <LineView key={i} l={l} />)}
    {e.bullets.length > 0 && (
      <ul className="rt-bullets">
        {e.bullets.map((b, j) => (
          <li key={j}>{b}</li>
        ))}
      </ul>
    )}
  </div>
);

const LineView: React.FC<{ l: Line }> = ({ l }) => (
  <p className="rt-line">
    <strong>{l.text ? `${l.label}: ` : l.label}</strong>
    {l.text}
  </p>
);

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
  details?: ResumeDetails | null;
  entries?: Record<string, StudentProject>;
}> = ({ template, header, blocks, details = null, entries = {} }) => (
  <div className={`rt-paper rt-${template}`}>
    <div className="rt-header">
      <p className="rt-name">{header?.name || "Your Name"}</p>
      <p className="rt-contact">{contact(header, details)}</p>
    </div>
    <Section title="Education">
      {education(header, details, courseNames(blocks)).map((e, i) => (
        <EntryView key={i} e={e} />
      ))}
    </Section>
    {sections(blocks, details, entries).map((s, i) => (
      <Section key={`${i}-${s.title}`} title={s.title}>
        {s.entries.map((e, i) => (
          <EntryView key={i} e={e} />
        ))}
        {s.lines?.map((l, i) => <LineView key={i} l={l} />)}
      </Section>
    ))}
  </div>
);

const ResumeTemplatePicker: React.FC<{
  template: ResumeTemplate;
  onChange: (t: ResumeTemplate) => void;
  header: ResumeHeader | null;
  blocks: DraftBlock[];
  details?: ResumeDetails | null;
  entries?: Record<string, StudentProject>;
}> = ({ template, onChange, header, blocks, details, entries }) => (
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
      <ResumePreview
        template={template}
        header={header}
        blocks={blocks}
        details={details}
        entries={entries}
      />
    </div>
  </section>
);

export default ResumeTemplatePicker;
