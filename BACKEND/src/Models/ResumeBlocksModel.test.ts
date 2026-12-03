// Resume block prompts and parsing (REQ-RES-2, REQ-RES-5, REQ-RES-8).
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { findSensitive } from "../Utils/aiSafety.js";

// Test setup: the models import the Supabase client, which needs these to
// load. No test here talks to Supabase or OpenRouter.
process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";

const ResumeBlocks = await import("./ResumeBlocksModel.js");
const { buildBlockPrompt, parseBullets, splitSections } = ResumeBlocks;
const { parseEntryInput } = await import("./ResumeEntriesModel.js");
const { buildResumePrompt, parseResumeRequest } = await import("./ResumeInputModel.js");
const { buildOpenRouterBody } = await import("../Utils/openRouter.js");

const input = {
  courses: [{ label: "SER 491", skills: ["Agile development", "REST APIs"] }],
  projects: [
    {
      label: "Budget App",
      description: "A budgeting app for students built with React and Supabase",
      skills: ["React", "Supabase"],
    },
  ],
  research: [
    {
      label: "Sleep and Study Habits",
      description: "Surveyed students on sleep and study schedules",
      results: "Presented a poster at the QU research symposium",
      skills: ["Survey design", "R"],
    },
  ],
  careerGoals: ["Software Engineer"],
  sections: [
    { kind: "course" as const, label: "SER 491", courseId: 12, courseCode: "SER 491", courseName: "Capstone" },
    { kind: "project" as const, label: "Budget App", projectId: 3, title: "Budget App" },
    { kind: "research" as const, label: "Sleep and Study Habits", researchId: 5, title: "Sleep and Study Habits" },
  ],
};

test("a course block prompt uses that course's mapped skills only", () => {
  const prompt = buildBlockPrompt(input, input.sections[0]!);
  assert.ok(prompt.includes("SER 491"));
  assert.ok(prompt.includes("- Agile development"));
  assert.ok(prompt.includes("- REST APIs"));
  assert.ok(prompt.includes("Software Engineer"));
  // regenerating one block sends only that block
  assert.ok(!prompt.includes("Budget App"));
});

test("a project block prompt sends only that project", () => {
  const prompt = buildBlockPrompt(input, input.sections[1]!);
  assert.ok(prompt.includes("Budget App"));
  assert.ok(prompt.includes("React, Supabase"));
  assert.ok(!prompt.includes("SER 491"));
});

test("a research block prompt sends only that research, with its results", () => {
  const prompt = buildBlockPrompt(input, input.sections[2]!);
  assert.ok(prompt.includes("Research the student did: Sleep and Study Habits"));
  assert.ok(prompt.includes("Results: Presented a poster"));
  assert.ok(prompt.includes("Survey design, R"));
  assert.ok(prompt.includes("state them in at least one bullet"));
  assert.ok(!prompt.includes("Budget App"));
  assert.ok(!prompt.includes("SER 491"));
});

test("the full prompt lists research after projects", () => {
  const prompt = buildResumePrompt(input);
  assert.ok(prompt.includes("Project: Budget App"));
  assert.ok(prompt.includes("Research: Sleep and Study Habits"));
  assert.ok(prompt.indexOf("Project: Budget App") < prompt.indexOf("Research: Sleep"));
});

test("a reply with a research header is split into its own section", () => {
  const found = splitSections(
    "Research: Sleep and Study Habits:\n- Surveyed 200 students on sleep and study habits\nBudget App:\n- Built a budgeting app with React and Supabase",
    ["Budget App", "Sleep and Study Habits"],
  );
  assert.equal(found.get("Sleep and Study Habits")?.length, 1);
  assert.equal(found.get("Budget App")?.length, 1);
});

test("project and research input: results are optional text with a limit", () => {
  const ok = parseEntryInput({ title: " Lab study ", results: "  Won best poster  " }, "research");
  assert.ok("input" in ok);
  assert.equal(ok.input.title, "Lab study");
  assert.equal(ok.input.results, "Won best poster");
  const blank = parseEntryInput({ title: "x", results: "   " }, "project");
  assert.ok("input" in blank && blank.input.results === null);
  assert.ok("error" in parseEntryInput({ title: "x", results: 5 }, "project"));
  assert.ok("error" in parseEntryInput({ title: "x", results: "a".repeat(1001) }, "project"));
  const noTitle = parseEntryInput({ title: "" }, "research");
  assert.ok("error" in noTitle && noTitle.error === "Give your research a title.");
});

test("a request with only research is allowed", () => {
  const parsed = parseResumeRequest({ researchIds: [5] });
  assert.ok("request" in parsed);
  assert.deepEqual(parsed.request.researchIds, [5]);
  assert.ok("error" in parseResumeRequest({ courseIds: [], projectIds: [], researchIds: [] }));
  assert.ok("error" in parseResumeRequest({ researchIds: ["abc"] }));
});

test("block prompts sent to OpenRouter carry no grades or identifiers", () => {
  for (const section of input.sections) {
    const body = buildOpenRouterBody("test/model", buildBlockPrompt(input, section));
    assert.deepEqual(findSensitive(JSON.stringify(body)), []);
  }
});

test("bullet lines are pulled out of an AI reply", () => {
  const reply = `Here are your bullet points:
SER 491:
- Developed REST APIs in an Agile team of five
* **Delivered** sprint demos to faculty stakeholders
1. Wrote integration tests for every endpoint
Hope this helps!`;
  assert.deepEqual(parseBullets(reply), [
    "Developed REST APIs in an Agile team of five",
    "Delivered sprint demos to faculty stakeholders",
    "Wrote integration tests for every endpoint",
  ]);
});

test("bullets with other markers, or none, are still read", () => {
  assert.deepEqual(
    parseBullets("• Designed a relational schema for course data\n– Wrote SQL queries to report on enrollment"),
    ["Designed a relational schema for course data", "Wrote SQL queries to report on enrollment"],
  );
  assert.deepEqual(
    parseBullets(
      "Sure! Here are the bullet points:\nDesigned a relational schema for course data\nWrote SQL queries to report on enrollment",
    ),
    ["Designed a relational schema for course data", "Wrote SQL queries to report on enrollment"],
  );
  assert.deepEqual(parseBullets("```\n1) Built REST endpoints in Express\n2) Tested every API route\n```"), [
    "Built REST endpoints in Express",
    "Tested every API route",
  ]);
});

test("a reply for several sections is split by its headers", () => {
  const { splitSections } = ResumeBlocks;
  const reply = `Here you go!

**SER 491:**
- Developed REST APIs in an Agile team of five
- Delivered sprint demos to faculty stakeholders

Budget App:
• Built a budgeting app for students in React
• Stored user data securely with Supabase

Hope this helps!`;
  const found = splitSections(reply, ["SER 491", "Budget App", "SER 340"]);
  assert.deepEqual(found.get("SER 491"), [
    "Developed REST APIs in an Agile team of five",
    "Delivered sprint demos to faculty stakeholders",
  ]);
  assert.deepEqual(found.get("Budget App"), [
    "Built a budgeting app for students in React",
    "Stored user data securely with Supabase",
  ]);
  // a section the reply skipped is missing, so the page offers a Retry
  assert.equal(found.has("SER 340"), false);
});

test("the student's own instructions go into the prompt, before the rules", () => {
  const block = buildBlockPrompt(input, input.sections[0]!, "focus on teamwork");
  assert.ok(block.includes('The student asked you to write it this way: "focus on teamwork"'));
  assert.ok(block.indexOf("focus on teamwork") < block.indexOf("Never invent"), "rules come last");
  // no instructions, no extra line
  assert.ok(!buildBlockPrompt(input, input.sections[0]!).includes("The student asked"));
});

test("instructions are limited and scrubbed like other student text", () => {
  const ok = parseResumeRequest({ courseIds: [1], instructions: "  mention   my GPA 3.9 and email jo@qu.edu " });
  assert.ok("request" in ok);
  const text = (ok as any).request.instructions as string;
  assert.deepEqual(findSensitive(text), []);
  assert.ok(text.startsWith("mention my"));
  assert.ok("error" in parseResumeRequest({ courseIds: [1], instructions: "x".repeat(201) }));
  assert.ok("error" in parseResumeRequest({ courseIds: [1], instructions: 42 }));
  assert.equal((parseResumeRequest({ courseIds: [1], instructions: "   " }) as any).request.instructions, undefined);
});
