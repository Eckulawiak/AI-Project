// Keeps grades and personal identifiers out of anything sent to the AI
// gateway (REQ-RES-8, REQ-SEC-3). Resume input is built from course skill
// mappings and the student's own projects and goals, so this mostly guards
// free text a student typed: a project description that mentions "GPA 3.8"
// or an email address never leaves the server.

type Rule = { name: string; pattern: RegExp };

// A word whose first letter may be either case ("Got" at the start of a
// sentence, "got" in the middle), for rules that must stay case-sensitive
// elsewhere because letter grades are capitals.
const word = (w: string) => `[${w[0]!.toUpperCase()}${w[0]!.toLowerCase()}]${w.slice(1)}`;
const words = (...ws: string[]) => `(?:${ws.map(word).join("|")})`;

// Verbs that come before a grade: "got a B+", "received a 92".
const GRADE_VERBS = words(
  "earned", "earning", "earn", "got", "get", "getting", "received", "receiving", "receive",
  "made", "make", "scored", "score", "achieved", "achieve", "pulled", "finished with",
);
// A letter grade: a capital A-F, optionally + or -, that isn't the start of
// a longer word or abbreviation ("AWS", "B.S.", "C++", "C#").
const LETTER = String.raw`[A-F][+-]?(?![A-Za-z0-9+#]|\.[A-Za-z])`;
// A number grade: "92", "92%", "88.5", "95/100", "95 out of 100".
const NUMBER = String.raw`\d{2,3}(?:\.\d+)?\s*(?:%|percent\b|\/\s*100\b|out of 100\b)?`;
// Model and system metrics that are not grades: "88% accuracy".
const NOT_A_GRADE = String.raw`(?!\s*(?:accuracy|precision|recall|f1|auc|uptime|coverage|confidence|faster|slower|improvement|reduction|increase|decrease|less|more|fewer|of\s+(?:the\s+)?(?:time|users|tests|cases|requests|traffic)))`;
// What follows a letter grade after a verb: "got a B+ in", "earned an A.",
// but not "made a C compiler".
const GRADE_END = String.raw`(?=\s+(?:in|on|for|at|this|last|both|and|from|as|grade|average|overall)\b|\s*[.,;!?)]|\s*$)`;
const GPA_WORD = String.raw`(?:GPA|QPA|G\.P\.A\.?)`;

// Order matters: specific patterns run before the general long-number rule.
const RULES: Rule[] = [
  { name: "email", pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { name: "ssn", pattern: /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g },
  // card numbers: "4111 1111 1111 1111", "4111-1111-1111-1111"
  { name: "card", pattern: /\b\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{1,7}\b/g },
  {
    name: "phone",
    pattern: /(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g,
  },
  // "DOB 01/02/2004", "date of birth: 1/2/04", "born on March 3, 2004"
  {
    name: "dob",
    pattern:
      /\b(?:DOB|D\.O\.B\.?|date\s+of\s+birth|birth\s*date|born(?:\s+on)?)\s*[:=-]?\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|[A-Z][a-z]{2,8}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})/gi,
  },
  // a street address: "275 Mount Carmel Avenue", "12 Oak St."
  {
    name: "address",
    pattern:
      /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Place|Pl|Terrace|Way)\b\.?/g,
  },
  // "GPA 3.8", "GPA: 3.75/4.0", "cumulative GPA of 3.9", "GPA was 3.5"
  {
    name: "gpa",
    pattern: new RegExp(
      String.raw`\b(?:(?:cumulative|overall|major|term|semester)\s+)?${GPA_WORD}(?![A-Za-z])\s*(?:of|is|was|=|:|-)?\s*(?:of|is|was|=|:|-)?\s*\d(?:\.\d{1,2})?(?:\s*\/\s*\d(?:\.\d{1,2})?)?`,
      "gi",
    ),
  },
  // the number first: "a 3.8 GPA", "3.92 cumulative GPA", "3.7/4.0 GPA"
  {
    name: "gpa",
    pattern: new RegExp(
      String.raw`(?:\ban?\s+)?\b[0-4](?:\.\d{1,2})?(?:\s*\/\s*4(?:\.0{1,2})?)?\s+(?:(?:cumulative|overall|major|term|semester)\s+)?${GPA_WORD}(?![A-Za-z])`,
      "gi",
    ),
  },
  // a bare "3.8/4.0"
  { name: "gpa", pattern: /\b[0-4]\.\d{1,2}\s*\/\s*4(?:\.0{1,2})?\b/g },
  // "grade: A-", "final grade of B+", "grades were A", and with a few words
  // between: "my grade in the course was an A"
  {
    name: "grade",
    pattern: new RegExp(
      String.raw`\b(?:${words("final", "letter", "course", "class")}\s+)?[Gg]rades?\b(?:[^.\n]{0,40}?\b(?:of|was|were|is|are)\b)?\s*[:=-]?\s*(?:an?\s+)?${LETTER}(?:\s*(?:,|\/|;|&|and)\s*${LETTER})*`,
      "g",
    ),
  },
  // "final grade of 92", "my grade was 88%"; a number right after "grade"
  // with no linking word is a school year ("tutored grade 10")
  {
    name: "grade",
    pattern: new RegExp(
      String.raw`\b(?:${words("final", "course", "class", "exam", "test")}\s+)?[Gg]rades?\b(?:[^.\n]{0,40}?)?\s*(?:\b(?:of|was|were|is|are)\b|[:=])\s*(?:an?\s+)?${NUMBER}(?!\d|\.\d)`,
      "g",
    ),
  },
  // "earned an A", "Got a B+ in", "received a 92 on", "scored a 95%":
  // the verb stays, the grade goes
  {
    name: "grade",
    pattern: new RegExp(
      String.raw`(?<=\b${GRADE_VERBS}\s+)(?:an?\s+|the\s+)?["']?${LETTER}["']?${GRADE_END}`,
      "g",
    ),
  },
  {
    name: "grade",
    pattern: new RegExp(
      String.raw`(?<=\b${GRADE_VERBS}\s+)(?:an?\s+)?${NUMBER}${NOT_A_GRADE}(?=\s+(?:on|in|for|at)\b|\s*[.,;!?)]|\s*$)`,
      "g",
    ),
  },
  // "a B+ grade", "an A average", "A- final grade"
  {
    name: "grade",
    pattern: new RegExp(
      String.raw`(?:\ban?\s+)?\b[A-F][+-]?\s+(?:${words("final", "letter", "overall")}\s+)?(?:${word("grade")}|${word("average")})\b`,
      "g",
    ),
  },
  // "scored 95%", "score of 88 %", but not "score of 88% accuracy"
  {
    name: "grade",
    pattern: new RegExp(String.raw`\bscored?\s*(?:of\s*)?\d{1,3}(?:\.\d+)?\s*%${NOT_A_GRADE}`, "gi"),
  },
  // "student ID 1234567", "ID #A00123", "Banner ID: A00123456",
  // but not "order ID 4521"
  {
    name: "id",
    pattern:
      /(?<!\b(?:order|transaction|product|session|ticket|request|item|job|record|process|tracking|invoice|issue|bug|task|commit|build|device|container|instance|thread|message|post|video)\s+)\b(?:student\s+|qu\s+|banner\s+|university\s+|school\s+)?id(?:\s*(?:#|no\.?|number))?\s*[:#]?\s*(?=[A-Z0-9-]*\d)[A-Z0-9-]{4,}\b/gi,
  },
  // any other run of 6+ digits (student, banner or account numbers)
  { name: "id", pattern: /\b\d{6,}\b/g },
];

// Names of the kinds of data found, e.g. ["gpa", "email"]. Empty when clean.
export function findSensitive(text: string): string[] {
  const found = new Set<string>();
  for (const { name, pattern } of RULES) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) found.add(name);
    pattern.lastIndex = 0;
  }
  return [...found];
}

// The text with grades and identifiers removed, and the spacing tidied.
export function redactSensitive(text: string): string {
  let out = text;
  for (const { pattern } of RULES) out = out.replace(pattern, "");
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:)])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
