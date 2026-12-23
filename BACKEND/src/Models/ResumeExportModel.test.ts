// Resume export (REQ-RES-6) and the review gate (REQ-SAFE-3).
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";

// The models import the Supabase client, which needs these to load. No test
// here talks to Supabase.
process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";

const { buildResumeContent, exportBlocker, exportFileName, renderResumeDocx, renderResumePdf } =
  await import("./ResumeExportModel.js");
const { sameContent } = await import("./ResumeDraftModel.js");
const { EMPTY_DETAILS, parseDetails } = await import("./ResumeDetailsModel.js");

type Block = Parameters<typeof buildResumeContent>[1][number];
const block = (kind: Block["kind"], refId: number, heading: string, bullets: string[]): Block => ({
  key: `${kind}:${refId}`,
  kind,
  refId,
  heading,
  bullets: bullets.map((text) => ({ text, edited: false })),
});

const header = {
  name: "Jordan Rivera",
  email: "jordan.rivera@quinnipiac.edu",
  major: "Software Engineering",
  school: "School of Computing & Engineering",
};

const blocks: Block[] = [
  block("project", 3, "Campus Dining App", ["Built a React app showing daily dining hall menus"]),
  block("course", 12, "SER 225: Intro to Software Development", [
    "Developed Java applications in a team of four",
    "Applied version control with Git",
  ]),
  block("research", 5, "Sleep and Study Habits", ["Surveyed 120 students on study habits"]),
  block("project", 4, "Budget Tracker", ["Designed a budgeting tool with Supabase"]),
  block("course", 13, "SER 325: Empty section", []),
];

const saved = (overrides: Partial<{ updatedAt: string | null; reviewedAt: string | null }> = {}) => ({
  blocks,
  updatedAt: "2026-12-01T10:00:00Z",
  reviewedAt: "2026-12-01T10:05:00Z",
  ...overrides,
});

test("export is blocked until the saved resume is reviewed", () => {
  assert.equal(exportBlocker(saved()), null);
  assert.match(exportBlocker(saved({ reviewedAt: null }))!, /Review your resume/);
  assert.match(
    exportBlocker(saved({ reviewedAt: "2026-12-01T09:00:00Z" }))!,
    /changed since you reviewed it/,
  );
  assert.match(
    exportBlocker({ blocks: [], updatedAt: null, reviewedAt: null })!,
    /Save a resume with bullet points/,
  );
});

test("saving the same content keeps the review, any change clears it", () => {
  // jsonb can return keys in another order; that is not a change
  const reordered = blocks.map((b) => ({
    bullets: b.bullets.map((x) => ({ edited: x.edited, text: x.text })),
    heading: b.heading,
    refId: b.refId,
    kind: b.kind,
    key: b.key,
  }));
  assert.equal(sameContent(blocks, reordered), true);

  const edited = structuredClone(blocks);
  edited[0]!.bullets[0] = { text: "Built a React app", edited: true };
  assert.equal(sameContent(blocks, edited), false);
  assert.equal(sameContent(blocks, [blocks[1]!, blocks[0]!, ...blocks.slice(2)]), false);
});

test("sections follow the student's order and leave out empty ones", () => {
  const content = buildResumeContent(header, blocks);
  assert.deepEqual(
    content.sections.map((s) => [s.title, s.entries.map((e) => e.heading)]),
    [
      ["Projects", ["Campus Dining App", "Budget Tracker"]],
      ["Relevant Coursework", ["SER 225: Intro to Software Development"]],
      ["Research", ["Sleep and Study Habits"]],
    ],
  );
  assert.equal(content.education[0]!.heading, "Quinnipiac University");
  assert.equal(content.education[0]!.detail, "Software Engineering, School of Computing & Engineering");
  // only the school email: the school name stays beside it
  assert.deepEqual(
    content.contact.map((c) => c.text),
    ["jordan.rivera@quinnipiac.edu", "Quinnipiac University"],
  );
});

const details = {
  ...EMPTY_DETAILS,
  phone: "203.555.0100",
  location: "Hamden, CT",
  contactEmail: "jordan@example.com",
  linkedinUrl: "https://www.linkedin.com/in/jordan/",
  education: [
    {
      institution: "Quinnipiac University",
      location: "Hamden, CT",
      degree: "Bachelor of Science",
      field: "Software Engineering",
      startDate: "",
      endDate: "May 2026",
      honors: "Dean's List: Fall 2023",
      coursework: "Databases, Cloud Computing",
    },
  ],
  certifications: [
    { name: "AWS Cloud Practitioner", issuer: "Amazon Web Services", date: "March 2026", description: "" },
  ],
  achievements: [
    { title: "Best Paper Award", date: "Dec 2026", description: "IEEE student conference" },
  ],
  customSections: [
    { heading: "Volunteer Work", items: [{ title: "Habitat for Humanity", date: "2025", description: "" }] },
  ],
};

const fullBlocks: Block[] = [
  ...blocks,
  block("experience", 7, "Electrician's Assistant", ["Built custom electrical cabinets"]),
  block("activity", 8, "Tau Kappa Epsilon", ["Managed chapter finances"]),
];
const meta = new Map([
  ["experience:7", { organization: "TSR Electric", location: "Curtis Bay, MD", startDate: "Summer 2024", endDate: "Summer 2025" }],
  ["activity:8", { organization: "E-Board Treasurer", location: null, startDate: "Spring 2024", endDate: "Present" }],
  ["project:3", { organization: null, location: null, startDate: null, endDate: "Fall 2025" }],
]);

test("resume details and entry dates fill in the full resume", () => {
  const content = buildResumeContent(header, fullBlocks, details, meta);
  assert.deepEqual(
    content.contact.map((c) => c.text),
    ["jordan@example.com", "203.555.0100", "Hamden, CT", "linkedin.com/in/jordan"],
  );
  assert.deepEqual(content.education, [
    {
      heading: "Quinnipiac University",
      headingRight: "Hamden, CT",
      detail: "Bachelor of Science, Software Engineering",
      detailRight: "May 2026",
      lines: [
        { label: "Honors", text: "Dean's List: Fall 2023" },
        { label: "Relevant Coursework", text: "Databases, Cloud Computing" },
      ],
      bullets: [],
    },
  ]);
  const titles = content.sections.map((s) => s.title);
  assert.deepEqual(titles, [
    "Projects",
    "Relevant Coursework",
    "Research",
    "Experience",
    "Activities & Leadership",
    "Certifications",
    "Notable Achievements",
    "Volunteer Work",
  ]);
  assert.deepEqual(content.sections[6]!.lines, [
    { label: "Best Paper Award", text: "(Dec 2026) IEEE student conference" },
  ]);
  assert.deepEqual(content.sections[7]!.lines, [{ label: "Habitat for Humanity", text: "(2025)" }]);
  const job = content.sections[3]!.entries[0]!;
  assert.equal(job.headingRight, "Summer 2024 – Summer 2025");
  assert.equal(job.detail, "TSR Electric");
  assert.equal(job.detailRight, "Curtis Bay, MD");
  assert.equal(content.sections[0]!.entries[0]!.headingRight, "Fall 2025");
  assert.deepEqual(content.sections[5]!.lines, [
    { label: "AWS Cloud Practitioner", text: "(Amazon Web Services, March 2026)" },
  ]);
});

test("the full resume renders in both formats and templates", async () => {
  const content = buildResumeContent(header, fullBlocks, details, meta);
  for (const template of ["classic", "modern"] as const) {
    const xml = strFromU8(
      unzipSync(new Uint8Array(await renderResumeDocx(content, template)))["word/document.xml"]!,
    );
    const text = xml.replace(/<[^>]+>/g, "");
    for (const want of [
      "203.555.0100",
      "linkedin.com/in/jordan",
      "TSR Electric",
      "Summer 2024 – Summer 2025",
      "Databases, Cloud Computing",
      "AWS Cloud Practitioner",
      "Best Paper Award",
      "Habitat for Humanity",
      "Managed chapter finances",
    ])
      assert.ok(text.includes(want.replace(/&/g, "&amp;")), `${template}: ${want}`);
    const pdf = await renderResumePdf(content, template);
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-", template);
  }
});

test("resume details are checked and blank entries dropped", () => {
  const ok = parseDetails({
    linkedinUrl: "linkedin.com/in/jordan",
    education: [{ institution: "Quinnipiac University", honors: "Dean's List" }, { institution: "  " }],
  });
  assert.ok("details" in ok);
  assert.equal(ok.details.linkedinUrl, "https://linkedin.com/in/jordan");
  assert.equal(ok.details.education.length, 1);

  assert.match((parseDetails({ websiteUrl: "javascript:alert(1)" }) as any).error, /web address/);
  assert.match((parseDetails({ contactEmail: "nope" }) as any).error, /email address/);
  assert.match((parseDetails({ education: [{ degree: "BS" }] }) as any).error, /school a name/);
  assert.match(
    (parseDetails({ customSections: [{ heading: "", items: [{ title: "Habitat" }] }] }) as any).error,
    /heading for your resume/,
  );
  assert.match((parseDetails({ customSections: [{ heading: "Volunteer", items: [] }] }) as any).error, /at least one item/);
  assert.match((parseDetails({ achievements: [{ date: "2025" }] }) as any).error, /item a title/);
  const blank = parseDetails({ achievements: [{ title: " " }], customSections: [{ heading: "", items: [{}] }] });
  assert.ok("details" in blank);
  assert.deepEqual([blank.details.achievements, blank.details.customSections], [[], []]);
});

test("file names are safe and named after the student", () => {
  assert.equal(exportFileName(header, "pdf"), "Jordan_Rivera_Resume.pdf");
  assert.equal(exportFileName({ ...header, name: "Zoë O'Neil-Smith" }, "docx"), "Zo_O_Neil_Smith_Resume.docx");
  assert.equal(exportFileName({ ...header, name: "!!!" }, "docx"), "Resume.docx");
});

test("the Word file holds every saved bullet and heading", async () => {
  const content = buildResumeContent(header, blocks);
  const file = await renderResumeDocx(content);
  const xml = strFromU8(unzipSync(new Uint8Array(file))["word/document.xml"]!);
  const text = xml.replace(/<[^>]+>/g, "");
  for (const s of content.sections) {
    assert.ok(text.includes(s.title.toUpperCase()), s.title);
    for (const e of s.entries) {
      assert.ok(text.includes(e.heading.replace(/&/g, "&amp;")), e.heading);
      for (const b of e.bullets) assert.ok(text.includes(b), b);
    }
  }
  assert.ok(text.includes("Jordan Rivera"));
  assert.ok(!text.includes("Empty section"), "empty sections are left out");
});

test("the PDF renders", async () => {
  const file = await renderResumePdf(buildResumeContent(header, blocks));
  assert.equal(file.subarray(0, 5).toString(), "%PDF-");
  assert.ok(file.length > 1000);
});

test("both templates hold every saved bullet and heading", async () => {
  const content = buildResumeContent(header, blocks);
  for (const template of ["classic", "modern"] as const) {
    const xml = strFromU8(
      unzipSync(new Uint8Array(await renderResumeDocx(content, template)))["word/document.xml"]!,
    );
    const text = xml.replace(/<[^>]+>/g, "");
    assert.ok(text.includes("Jordan Rivera"), template);
    for (const s of content.sections)
      for (const e of s.entries) for (const b of e.bullets) assert.ok(text.includes(b), `${template}: ${b}`);
    const pdf = await renderResumePdf(content, template);
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-", template);
  }
});

test("the two templates look different", async () => {
  const content = buildResumeContent(header, blocks);
  const xml = async (t: "classic" | "modern") =>
    strFromU8(unzipSync(new Uint8Array(await renderResumeDocx(content, t)))["word/document.xml"]!);
  const classic = await xml("classic");
  const modern = await xml("modern");
  // Classic centers the name and uses uppercase titles; Modern doesn't
  assert.ok(classic.includes('w:jc w:val="center"'));
  assert.ok(!modern.includes('w:jc w:val="center"'));
  assert.ok(classic.includes("PROJECTS") && !modern.includes("PROJECTS"));
  assert.ok(modern.includes("FFB718"), "Modern uses the gold accent");
});
