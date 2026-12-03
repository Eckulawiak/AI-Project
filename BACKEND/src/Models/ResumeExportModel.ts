// Resume export (REQ-RES-6): the student's saved, reviewed resume as a PDF
// or Word file. Built on the server from what is stored, so the file always
// matches the saved content, never unsaved edits on screen. Export needs a
// review first (REQ-SAFE-3), see ResumeDraftModel.setReviewed.
//
// Layout (the same in both formats): name, email and school at the top,
// then Education, then one section per kind of block (Relevant Coursework,
// Projects, Research) in the order the student arranged them.
import React from "react";
import {
  Document as PdfDocument,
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
  LevelFormat,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import { supabase } from "../Database/supabaseClient.js";
import { bulletCount, getDraft, type DraftBlock, type ResumeDraft } from "./ResumeDraftModel.js";

export type ExportFormat = "pdf" | "docx";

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

export type ResumeEntry = { heading: string; bullets: string[] };
export type ResumeSection = { title: string; entries: ResumeEntry[] };
export type ResumeContent = {
  header: ResumeHeader;
  education: { institution: string; detail: string | null };
  sections: ResumeSection[];
};

const SECTION_TITLE: Record<DraftBlock["kind"], string> = {
  course: "Relevant Coursework",
  project: "Projects",
  research: "Research",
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

// Group the student's blocks into resume sections. A section appears where
// the student's first block of that kind is; blocks keep their order inside
// it. Sections with no bullet points are left out.
export function buildResumeContent(header: ResumeHeader, blocks: DraftBlock[]): ResumeContent {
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
    section.entries.push({ heading: b.heading.trim(), bullets });
  }
  const detail = [header.major, header.school].filter(Boolean).join(", ") || null;
  return { header, education: { institution: UNIVERSITY, detail }, sections };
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
  bulletRow: { flexDirection: "row", marginTop: 2, paddingLeft: 8 },
  bulletDot: { width: 10 },
  bulletText: { flex: 1 },
});

export async function renderResumePdf(content: ResumeContent): Promise<Buffer> {
  const h = React.createElement;
  const contact = [content.header.email, UNIVERSITY].filter(Boolean).join("  |  ");
  const section = (title: string, children: React.ReactNode[]) =>
    h(
      View,
      { style: pdfStyles.section, key: title },
      h(Text, { style: pdfStyles.sectionTitle }, title),
      ...children,
    );

  const doc = h(
    PdfDocument,
    { title: `${content.header.name} Resume`, author: content.header.name },
    h(
      Page,
      { size: "LETTER", style: pdfStyles.page },
      h(Text, { style: pdfStyles.name }, content.header.name),
      h(Text, { style: pdfStyles.contact }, contact),
      section("Education", [
        h(
          View,
          { style: pdfStyles.entry, key: "edu" },
          h(Text, { style: pdfStyles.entryHeading }, content.education.institution),
          content.education.detail
            ? h(Text, { style: pdfStyles.entryDetail }, content.education.detail)
            : null,
        ),
      ]),
      ...content.sections.map((s) =>
        section(
          s.title,
          s.entries.map((e, i) =>
            h(
              View,
              { style: pdfStyles.entry, key: `${s.title}-${i}`, wrap: false },
              h(Text, { style: pdfStyles.entryHeading }, e.heading),
              ...e.bullets.map((b, j) =>
                h(
                  View,
                  { style: pdfStyles.bulletRow, key: j },
                  h(Text, { style: pdfStyles.bulletDot }, "•"),
                  h(Text, { style: pdfStyles.bulletText }, b),
                ),
              ),
            ),
          ),
        ),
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

export async function renderResumeDocx(content: ResumeContent): Promise<Buffer> {
  const contact = [content.header.email, UNIVERSITY].filter(Boolean).join("  |  ");

  const sectionTitle = (title: string) =>
    new Paragraph({
      spacing: { before: 240, after: 100 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: WORD_NAVY, space: 1 } },
      children: [
        new TextRun({ text: title.toUpperCase(), bold: true, size: 22, color: WORD_NAVY, characterSpacing: 16 }),
      ],
    });

  const entryHeading = (text: string) =>
    new Paragraph({
      spacing: { before: 80, after: 20 },
      keepNext: true,
      children: [new TextRun({ text, bold: true })],
    });

  const bullet = (text: string, last: boolean) =>
    new Paragraph({
      numbering: { reference: "resume-bullets", level: 0 },
      spacing: { after: last ? 80 : 20 },
      children: [new TextRun(text)],
    });

  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: content.header.name, bold: true, size: 40, color: WORD_NAVY })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [new TextRun({ text: contact, size: 20, color: WORD_GRAY })],
    }),
    sectionTitle("Education"),
    entryHeading(content.education.institution),
  ];
  if (content.education.detail)
    children.push(
      new Paragraph({ children: [new TextRun({ text: content.education.detail, color: WORD_GRAY })] }),
    );
  for (const s of content.sections) {
    children.push(sectionTitle(s.title));
    for (const e of s.entries) {
      children.push(entryHeading(e.heading));
      e.bullets.forEach((b, i) => children.push(bullet(b, i === e.bullets.length - 1)));
    }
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
              text: "•",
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
): Promise<{ file: Buffer; fileName: string } | { blocked: string }> {
  const draft = await getDraft(studentId);
  const blocked = exportBlocker(draft);
  if (blocked) return { blocked };
  const header = await getResumeHeader(studentId);
  const content = buildResumeContent(header, draft.blocks);
  const file = format === "pdf" ? await renderResumePdf(content) : await renderResumeDocx(content);
  return { file, fileName: exportFileName(header, format) };
}
