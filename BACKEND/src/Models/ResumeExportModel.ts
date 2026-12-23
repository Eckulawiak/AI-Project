// Resume export (REQ-RES-6): the student's saved, reviewed resume as a PDF
// or Word file. Built on the server from what is stored, so the file always
// matches the saved content, never unsaved edits on screen. Export needs a
// review first (REQ-SAFE-3), see ResumeDraftModel.setReviewed.
//
// Content (the same in both formats and both templates): name and contact
// line at the top (email, phone, location, LinkedIn, website),
// then Education (its Relevant Coursework line lists the classes on the
// resume), then one section per kind of block (Academic Highlights,
// Projects, Research, Experience, Activities & Leadership) in
// the order the student arranged them, then Certifications, Notable
// Achievements and the student's own custom sections. Contact details,
// education, certifications, achievements and custom sections come from the
// student's resume details (ResumeDetailsModel); entry dates, employer and
// location from the saved project, research, job or activity. The student picks one of two templates (REQ-RES-3):
//   classic - centered name, uppercase section titles over a navy rule
//   modern  - left-aligned name over a gold accent line, section titles
//             marked with a gold bar

import React from "react";
import {
  Document as PdfDocument,
  Link,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import {
  AlignmentType,
  BorderStyle,
  Document as WordDocument,
  ExternalHyperlink,
  LevelFormat,
  Packer,
  Paragraph,
  TabStopType,
  TextRun,
} from "docx";
import { supabase } from "../Database/supabaseClient.js";
import { bulletCount, getDraft, type DraftBlock, type ResumeDraft } from "./ResumeDraftModel.js";
import {
  EMPTY_DETAILS,
  getDetailsForExport,
  isMissingSchema,
  type DetailItem,
  type ResumeDetails,
} from "./ResumeDetailsModel.js";
import { entryStore, type EntryTable, type ResumeEntry as SavedEntry } from "./ResumeEntriesModel.js";

export type ExportFormat = "pdf" | "docx";

export const RESUME_TEMPLATES = ["classic", "modern"] as const;
export type ResumeTemplate = (typeof RESUME_TEMPLATES)[number];

export const EXPORT_TYPES: Record<ExportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export type ResumeHeader = {
  name: string;
  email: string;
  major: string | null;
  school: string | null;
};

// A labeled line: "Honors: Dean's List", "Relevant Coursework: Pharmacology"
export type LabeledLine = { label: string; text: string };

// One entry: a bold heading with an optional right-aligned note (dates or
// location), an optional gray line under it (employer, role, degree) with
// its own right-aligned note, labeled lines, then bullet points.
export type ResumeEntry = {
  heading: string;
  headingRight?: string;
  detail?: string;
  detailRight?: string;
  lines?: LabeledLine[];
  bullets: string[];
};
export type ResumeSection = { title: string; entries: ResumeEntry[]; lines?: LabeledLine[] };
export type ContactPart = { text: string; href?: string };
export type ResumeContent = {
  header: ResumeHeader;
  contact: ContactPart[];
  education: ResumeEntry[];
  sections: ResumeSection[];
};

// Organization, location and dates of a saved project, research, job or
// activity, by block key ("experience:4").
export type EntryMeta = Pick<SavedEntry, "organization" | "location" | "startDate" | "endDate">;

const SECTION_TITLE: Record<DraftBlock["kind"], string> = {
  course: "Academic Highlights",
  project: "Projects",
  research: "Research",
  experience: "Experience",
  activity: "Activities & Leadership",
};

const UNIVERSITY = "Quinnipiac University";

// Why the saved resume can't be exported yet, or null if it can.
export function exportBlocker(draft: ResumeDraft): string | null {
  if (bulletCount(draft.blocks) === 0)
    return "Save a resume with bullet points before exporting.";
  if (!draft.reviewedAt)
    return "Review your resume and confirm it's accurate before exporting.";
  if (draft.updatedAt && Date.parse(draft.reviewedAt) < Date.parse(draft.updatedAt))
    return "Your resume changed since you reviewed it. Review it again before exporting.";
  return null;
}

export const dateRange = (start?: string | null, end?: string | null) =>
  start && end ? `${start} – ${end}` : start || end || "";

// "https://www.linkedin.com/in/jordan/" -> "linkedin.com/in/jordan"
export const displayUrl = (url: string) =>
  url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");

export function contactParts(header: ResumeHeader, details: ResumeDetails): ContactPart[] {
  const email = details.contactEmail || header.email;
  const parts: ContactPart[] = [];
  if (email) parts.push({ text: email, href: `mailto:${email}` });
  if (details.phone) parts.push({ text: details.phone });
  if (details.location) parts.push({ text: details.location });
  for (const url of [details.linkedinUrl, details.websiteUrl])
    if (url) parts.push({ text: displayUrl(url), href: url });
  // nothing but the school email: keep the school name beside it, as before
  if (parts.length <= 1) parts.push({ text: UNIVERSITY });
  return parts;
}

// "NUR 210: Health Assessment" -> "Health Assessment": the classes on the
// resume (course sections with bullet points), for the Relevant Coursework
// line under Education.
export function courseNames(blocks: DraftBlock[]): string[] {
  const names = blocks
    .filter((b) => b.kind === "course" && b.bullets.some((x) => x.text.trim()))
    .map((b) => b.heading.replace(/^[^:]*:\s*/, "").trim())
    .filter(Boolean);
  return [...new Set(names)];
}

// The QU entry gets the Relevant Coursework line (the classes come from
// QU's catalog); without one, the first school does.
function educationEntries(
  header: ResumeHeader,
  details: ResumeDetails,
  courses: string[],
): ResumeEntry[] {
  const coursework: LabeledLine[] = courses.length
    ? [{ label: "Relevant Coursework", text: courses.join(", ") }]
    : [];
  if (details.education.length === 0) {
    const detail = [header.major, header.school].filter(Boolean).join(", ");
    return [
      {
        heading: UNIVERSITY,
        ...(detail ? { detail } : {}),
        ...(coursework.length ? { lines: coursework } : {}),
        bullets: [],
      },
    ];
  }
  const quIndex = Math.max(
    0,
    details.education.findIndex((e) => /quinnipiac/i.test(e.institution)),
  );
  return details.education.map((e, i) => {
    const degree = [e.degree, e.field].filter(Boolean).join(", ");
    // GPA would go here, after the degree: "Bachelor of Science, Software Engineering. GPA: 3.45"
    const detail = degree;
    const lines: LabeledLine[] = [];
    if (e.honors) lines.push({ label: "Honors", text: e.honors });
    if (i === quIndex) lines.push(...coursework);
    const when = dateRange(e.startDate, e.endDate);
    return {
      heading: e.institution,
      ...(e.location ? { headingRight: e.location } : {}),
      ...(detail ? { detail } : {}),
      ...(when ? { detailRight: when } : {}),
      ...(lines.length ? { lines } : {}),
      bullets: [],
    };
  });
}

// Group the student's blocks into resume sections. A section appears where
// the student's first block of that kind is; blocks keep their order inside
// it. Sections with no bullet points are left out. Certifications, notable
// achievements and custom sections from the resume details come last. (Grouped skills, a separate feature, would go
// after them.)
export function buildResumeContent(
  header: ResumeHeader,
  blocks: DraftBlock[],
  details: ResumeDetails = EMPTY_DETAILS,
  meta: Map<string, EntryMeta> = new Map(),
): ResumeContent {
  const sections: ResumeSection[] = [];
  const byKind = new Map<DraftBlock["kind"], ResumeSection>();
  for (const b of blocks) {
    const bullets = b.bullets.map((x) => x.text.trim()).filter(Boolean);
    if (bullets.length === 0) continue;
    let section = byKind.get(b.kind);
    if (!section) {
      section = { title: SECTION_TITLE[b.kind], entries: [] };
      byKind.set(b.kind, section);
      sections.push(section);
    }
    const m = meta.get(b.key);
    const when = dateRange(m?.startDate, m?.endDate);
    section.entries.push({
      heading: b.heading.trim(),
      ...(when ? { headingRight: when } : {}),
      ...(m?.organization ? { detail: m.organization } : {}),
      ...(m?.location ? { detailRight: m.location } : {}),
      bullets,
    });
  }

  if (details.certifications.length > 0)
    sections.push({
      title: "Certifications",
      entries: [],
      lines: details.certifications.map((c) => {
        const source = [c.issuer, c.date].filter(Boolean).join(", ");
        const text = [source && `(${source})`, c.description].filter(Boolean).join(" ");
        return { label: c.name, text };
      }),
    });

  const itemLine = (x: DetailItem): LabeledLine => ({
    label: x.title,
    text: [x.date && `(${x.date})`, x.description].filter(Boolean).join(" "),
  });
  if (details.achievements?.length)
    sections.push({ title: "Notable Achievements", entries: [], lines: details.achievements.map(itemLine) });
  for (const c of details.customSections ?? [])
    if (c.items.length) sections.push({ title: c.heading, entries: [], lines: c.items.map(itemLine) });

  return {
    header,
    contact: contactParts(header, details),
    education: educationEntries(header, details, courseNames(blocks)),
    sections,
  };
}

const ENTRY_TABLES: Partial<Record<DraftBlock["kind"], EntryTable>> = {
  project: "student_projects",
  research: "student_research",
  experience: "student_experience",
  activity: "student_activities",
};

// Organization, location and dates of the saved entries the resume uses.
// Deleted entries just have none, and so does every entry while the
// migration hasn't been run. Any other database failure fails the export.
export async function loadEntryMeta(
  studentId: number,
  blocks: DraftBlock[],
): Promise<Map<string, EntryMeta>> {
  const meta = new Map<string, EntryMeta>();
  await Promise.all(
    Object.entries(ENTRY_TABLES).map(async ([kind, table]) => {
      const ids = blocks.filter((b) => b.kind === kind).map((b) => b.refId);
      if (ids.length === 0) return;
      try {
        for (const e of await entryStore(table!).getByIds(studentId, ids))
          meta.set(`${kind}:${e.id}`, e);
      } catch (e) {
        if (!isMissingSchema((e as { code?: string }).code)) throw e;
        console.warn(`Resume export: ${table} isn't migrated yet; no dates or employers.`);
      }
    }),
  );
  return meta;
}

export async function getResumeHeader(studentId: number): Promise<ResumeHeader> {
  const { data, error } = await supabase
    .from("student")
    .select("firstname, lastname, student_qu_email, major, majors(name, schools(name))")
    .eq("student_id", studentId)
    .single();
  if (error || !data) throw new Error("Student account not found");
  const row = data as any;
  const name = [row.firstname, row.lastname].filter(Boolean).join(" ").trim();
  return {
    name: name || "Your Name",
    email: row.student_qu_email ?? "",
    major: row.majors?.name ?? row.major ?? null,
    school: row.majors?.schools?.name ?? null,
  };
}

// "Jordan_Rivera_Resume.pdf"
export function exportFileName(header: ResumeHeader, format: ExportFormat) {
  const base = header.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Resume";
  return `${base === "Resume" ? base : `${base}_Resume`}.${format}`;
}

// ---------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------
const NAVY = "#131d43";
const GRAY = "#4b5563";

const pdfStyles = StyleSheet.create({
  page: {
    paddingTop: 44,
    paddingBottom: 44,
    paddingHorizontal: 54,
    fontFamily: "Helvetica",
    fontSize: 10.5,
    color: "#111827",
    lineHeight: 1.35,
  },
  name: {
    fontSize: 20,
    fontFamily: "Helvetica-Bold",
    color: NAVY,
    textAlign: "center",
    lineHeight: 1.2,
  },
  contact: { fontSize: 10, color: GRAY, textAlign: "center", marginTop: 6 },
  section: { marginTop: 14 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: NAVY,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    borderBottomWidth: 0.75,
    borderBottomColor: NAVY,
    paddingBottom: 2,
    marginBottom: 6,
  },
  entry: { marginBottom: 7 },
  entryHeading: { fontFamily: "Helvetica-Bold" },
  entryDetail: { color: GRAY },
  row: { flexDirection: "row", justifyContent: "space-between" },
  rowMain: { flex: 1, paddingRight: 8 },
  right: { color: GRAY },
  line: { marginTop: 1 },
  label: { fontFamily: "Helvetica-Bold" },
  link: { color: GRAY, textDecoration: "none" },
  bulletRow: { flexDirection: "row", marginTop: 2, paddingLeft: 8 },
  bulletDot: { width: 10 },
  bulletText: { flex: 1 },
});

const GOLD = "#ffb718";

// Modern: what differs from Classic; everything else is shared.
const modernPdf = StyleSheet.create({
  name: {
    fontSize: 24,
    fontFamily: "Helvetica-Bold",
    color: NAVY,
    lineHeight: 1.15,
  },
  contact: { fontSize: 10, color: GRAY, marginTop: 4 },
  rule: { height: 3, backgroundColor: GOLD, marginTop: 10, width: 64 },
  sectionTitle: {
    fontSize: 11.5,
    fontFamily: "Helvetica-Bold",
    color: NAVY,
    borderLeftWidth: 3,
    borderLeftColor: GOLD,
    paddingLeft: 7,
    marginBottom: 6,
  },
  entryHeading: { fontFamily: "Helvetica-Bold", color: NAVY },
});

export async function renderResumePdf(
  content: ResumeContent,
  template: ResumeTemplate = "classic",
): Promise<Buffer> {
  const h = React.createElement;
  const modern = template === "modern";
  const headingStyle = modern ? modernPdf.entryHeading : pdfStyles.entryHeading;
  const contactStyle = modern ? modernPdf.contact : pdfStyles.contact;
  const contact = h(
    Text,
    { style: contactStyle, key: "contact" },
    ...content.contact.flatMap((c, i) => [
      i > 0 ? "  |  " : "",
      c.href
        ? h(Link, { src: c.href, style: pdfStyles.link, key: i }, c.text)
        : c.text,
    ]),
  );
  const section = (title: string, children: React.ReactNode[]) =>
    h(
      View,
      { style: pdfStyles.section, key: title },
      h(Text, { style: modern ? modernPdf.sectionTitle : pdfStyles.sectionTitle }, title),
      ...children,
    );
  // text on the left, an optional note (dates, location) on the right
  const row = (left: React.ReactNode, right: string | undefined, key: string) =>
    right
      ? h(
          View,
          { style: pdfStyles.row, key },
          h(View, { style: pdfStyles.rowMain }, left),
          h(Text, { style: pdfStyles.right }, right),
        )
      : h(View, { key }, left);
  const labeled = (l: { label: string; text: string }, key: string | number) =>
    h(
      Text,
      { style: pdfStyles.line, key },
      h(Text, { style: pdfStyles.label }, l.text ? `${l.label}: ` : l.label),
      l.text,
    );
  const entry = (e: ResumeEntry, key: string) =>
    h(
      View,
      { style: pdfStyles.entry, key, wrap: false },
      row(h(Text, { style: headingStyle }, e.heading), e.headingRight, "h"),
      e.detail || e.detailRight
        ? row(h(Text, { style: pdfStyles.entryDetail }, e.detail ?? ""), e.detailRight, "d")
        : null,
      ...(e.lines ?? []).map((l, j) => labeled(l, `l${j}`)),
      ...e.bullets.map((b, j) =>
        h(
          View,
          { style: pdfStyles.bulletRow, key: j },
          h(Text, { style: pdfStyles.bulletDot }, modern ? "–" : "•"),
          h(Text, { style: pdfStyles.bulletText }, b),
        ),
      ),
    );
  const header = modern
    ? [
        h(Text, { style: modernPdf.name, key: "name" }, content.header.name),
        contact,
        h(View, { style: modernPdf.rule, key: "rule" }),
      ]
    : [h(Text, { style: pdfStyles.name, key: "name" }, content.header.name), contact];

  const doc = h(
    PdfDocument,
    { title: `${content.header.name} Resume`, author: content.header.name },
    h(
      Page,
      { size: "LETTER", style: pdfStyles.page },
      ...header,
      section(
        "Education",
        content.education.map((e, i) => entry(e, `edu-${i}`)),
      ),
      ...content.sections.map((s) =>
        section(s.title, [
          ...s.entries.map((e, i) => entry(e, `${s.title}-${i}`)),
          ...(s.lines ?? []).map((l, i) => labeled(l, `${s.title}-l${i}`)),
        ]),
      ),
    ),
  );
  return renderToBuffer(doc as React.ReactElement<any>);
}

// ---------------------------------------------------------------------
// Word (.docx)
// ---------------------------------------------------------------------
const WORD_NAVY = "131D43";
const WORD_GRAY = "4B5563";

const WORD_GOLD = "FFB718";

// Right edge of the text on a US Letter page with 0.75" margins, for the
// right-aligned dates and locations.
const WORD_RIGHT_TAB = 12240 - 2 * 1080;

export async function renderResumeDocx(
  content: ResumeContent,
  template: ResumeTemplate = "classic",
): Promise<Buffer> {
  const modern = template === "modern";

  const sectionTitle = (title: string) =>
    modern
      ? new Paragraph({
          spacing: { before: 240, after: 100 },
          border: { left: { style: BorderStyle.SINGLE, size: 24, color: WORD_GOLD, space: 6 } },
          children: [new TextRun({ text: title, bold: true, size: 23, color: WORD_NAVY })],
        })
      : new Paragraph({
          spacing: { before: 240, after: 100 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: WORD_NAVY, space: 1 } },
          children: [
            new TextRun({ text: title.toUpperCase(), bold: true, size: 22, color: WORD_NAVY, characterSpacing: 16 }),
          ],
        });

  // text on the left, an optional note (dates, location) at the right margin
  const rightNote = (right?: string) =>
    right ? [new TextRun({ text: `\t${right}`, color: WORD_GRAY })] : [];
  const tabStops = [{ type: TabStopType.RIGHT, position: WORD_RIGHT_TAB }];

  const entryHeading = (text: string, right?: string) =>
    new Paragraph({
      spacing: { before: 80, after: 20 },
      keepNext: true,
      tabStops,
      children: [
        new TextRun({ text, bold: true, ...(modern ? { color: WORD_NAVY } : {}) }),
        ...rightNote(right),
      ],
    });

  const detailLine = (text: string, right?: string) =>
    new Paragraph({
      keepNext: true,
      tabStops,
      children: [new TextRun({ text, color: WORD_GRAY }), ...rightNote(right)],
    });

  const labeled = (l: LabeledLine) =>
    new Paragraph({
      spacing: { after: 20 },
      children: [
        new TextRun({ text: l.text ? `${l.label}: ` : l.label, bold: true }),
        new TextRun(l.text),
      ],
    });

  const bullet = (text: string, last: boolean) =>
    new Paragraph({
      numbering: { reference: "resume-bullets", level: 0 },
      spacing: { after: last ? 80 : 20 },
      children: [new TextRun(text)],
    });

  const entry = (e: ResumeEntry): Paragraph[] => [
    entryHeading(e.heading, e.headingRight),
    ...(e.detail || e.detailRight ? [detailLine(e.detail ?? "", e.detailRight)] : []),
    ...(e.lines ?? []).map(labeled),
    ...e.bullets.map((b, i) => bullet(b, i === e.bullets.length - 1)),
  ];

  const contactRuns = content.contact.flatMap((c, i) => {
    const sep = i > 0 ? [new TextRun({ text: "  |  ", size: 20, color: WORD_GRAY })] : [];
    const run = new TextRun({ text: c.text, size: 20, color: WORD_GRAY });
    return [...sep, c.href ? new ExternalHyperlink({ link: c.href, children: [run] }) : run];
  });

  const header = modern
    ? [
        new Paragraph({
          children: [new TextRun({ text: content.header.name, bold: true, size: 48, color: WORD_NAVY })],
        }),
        new Paragraph({
          spacing: { after: 120 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: WORD_GOLD, space: 6 } },
          children: contactRuns,
        }),
      ]
    : [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: content.header.name, bold: true, size: 40, color: WORD_NAVY })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 60 },
          children: contactRuns,
        }),
      ];

  const children: Paragraph[] = [
    ...header,
    sectionTitle("Education"),
    ...content.education.flatMap(entry),
  ];
  for (const s of content.sections) {
    children.push(sectionTitle(s.title));
    for (const e of s.entries) children.push(...entry(e));
    for (const l of s.lines ?? []) children.push(labeled(l));
  }

  const doc = new WordDocument({
    creator: content.header.name,
    title: `${content.header.name} Resume`,
    styles: {
      default: { document: { run: { font: "Calibri", size: 21, color: "111827" } } },
    },
    numbering: {
      config: [
        {
          reference: "resume-bullets",
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: modern ? "–" : "•",
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 220 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 }, // US Letter
            margin: { top: 880, bottom: 880, left: 1080, right: 1080 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

// Everything the export route needs: the file, or why there isn't one.
export async function exportResume(
  studentId: number,
  format: ExportFormat,
  template: ResumeTemplate = "classic",
): Promise<{ file: Buffer; fileName: string } | { blocked: string }> {
  const draft = await getDraft(studentId);
  const blocked = exportBlocker(draft);
  if (blocked) return { blocked };
  const [header, details, meta] = await Promise.all([
    getResumeHeader(studentId),
    getDetailsForExport(studentId),
    loadEntryMeta(studentId, draft.blocks),
  ]);
  const content = buildResumeContent(header, draft.blocks, details, meta);
  const file =
    format === "pdf"
      ? await renderResumePdf(content, template)
      : await renderResumeDocx(content, template);
  return { file, fileName: exportFileName(header, format) };
}
