// The parts of a resume the AI never writes (student_resume_details, one
// row per student): contact details, education entries, certifications,
// notable achievements (awards, honors, publications) and custom sections
// the student names themselves. Grouped skills are a separate feature still to come. The
// student types them once on the Resume page and
// they go on every download as they are. None of it is sent to the AI.
import { supabase } from "../Database/supabaseClient.js";

export type EducationEntry = {
  institution: string;
  location: string;
  degree: string; // "Bachelor of Science"
  field: string; // "Software Engineering"
  startDate: string;
  endDate: string; // or expected graduation, "May 2026"
  // GPA would go here (gpa: string), shown as "GPA: 3.45" after the degree
  honors: string; // "Dean's List: Fall 2023, Spring 2025"
};

export type Certification = {
  name: string;
  issuer: string;
  date: string;
  description: string;
};

// One line of Notable Achievements or of a custom section:
// "Dean's List (Fall 2024): top 10% of the School of Nursing"
export type DetailItem = { title: string; date: string; description: string };

// A section with the student's own heading, e.g. "Volunteer Work".
export type CustomSection = { heading: string; items: DetailItem[] };

export type ResumeDetails = {
  phone: string;
  location: string;
  contactEmail: string;
  linkedinUrl: string;
  websiteUrl: string;
  education: EducationEntry[];
  certifications: Certification[];
  achievements: DetailItem[];
  customSections: CustomSection[];
  updatedAt: string | null;
};

export const DETAILS_LIMITS = {
  phone: 30,
  location: 80,
  email: 120,
  url: 200,
  maxEducation: 5,
  institution: 120,
  degree: 80,
  field: 120,
  date: 40,
  honors: 300,
  maxCertifications: 15,
  certName: 120,
  issuer: 120,
  certDescription: 300,
  maxAchievements: 15,
  maxCustomSections: 5,
  heading: 60,
  maxItems: 15,
  itemTitle: 150,
  itemDescription: 300,
};

export const EMPTY_DETAILS: ResumeDetails = {
  phone: "",
  location: "",
  contactEmail: "",
  linkedinUrl: "",
  websiteUrl: "",
  education: [],
  certifications: [],
  achievements: [],
  customSections: [],
  updatedAt: null,
};

class DetailsError extends Error {}

const text = (value: unknown, max: number, what: string) => {
  if (value == null) return "";
  if (typeof value !== "string") throw new DetailsError(`${what} must be text.`);
  const t = value.replace(/\s+/g, " ").trim();
  if (t.length > max) throw new DetailsError(`Keep the ${what.toLowerCase()} under ${max} characters.`);
  return t;
};

const list = (value: unknown, max: number, what: string): unknown[] => {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new DetailsError(`${what} must be a list.`);
  if (value.length > max) throw new DetailsError(`List up to ${max} ${what.toLowerCase()}.`);
  return value;
};

// "linkedin.com/in/jordan" -> "https://linkedin.com/in/jordan". Only web
// addresses, so a javascript: or mailto: link can't end up in the file.
export function cleanUrl(value: unknown, what: string): string {
  const t = text(value, DETAILS_LIMITS.url, what);
  if (!t) return "";
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  // checked again with the https:// added, so it still fits the column
  if (withScheme.length > DETAILS_LIMITS.url)
    throw new DetailsError(`Keep the ${what.toLowerCase()} under ${DETAILS_LIMITS.url} characters.`);
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new DetailsError(`${what} doesn't look like a web address.`);
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes("."))
    throw new DetailsError(`${what} doesn't look like a web address.`);
  return withScheme;
}

// Returns the cleaned details, or an error message for the student.
// Blank entries (nothing filled in) are dropped.
export function parseDetails(body: unknown): { details: ResumeDetails } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const L = DETAILS_LIMITS;
  try {
    const contactEmail = text(b.contactEmail, L.email, "Email");
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))
      throw new DetailsError("Email doesn't look like an email address.");

    const education: EducationEntry[] = [];
    for (const raw of list(b.education, L.maxEducation, "Schools")) {
      const e = (raw ?? {}) as Record<string, unknown>;
      const entry: EducationEntry = {
        institution: text(e.institution, L.institution, "School name"),
        location: text(e.location, L.location, "School location"),
        degree: text(e.degree, L.degree, "Degree"),
        field: text(e.field, L.field, "Field of study"),
        startDate: text(e.startDate, L.date, "Start date"),
        endDate: text(e.endDate, L.date, "Graduation date"),
        honors: text(e.honors, L.honors, "Honors"),
      };
      if (Object.values(entry).every((v) => !v)) continue;
      if (!entry.institution) throw new DetailsError("Give each school a name.");
      education.push(entry);
    }

    const certifications: Certification[] = [];
    for (const raw of list(b.certifications, L.maxCertifications, "Certifications")) {
      const c = (raw ?? {}) as Record<string, unknown>;
      const cert: Certification = {
        name: text(c.name, L.certName, "Certification name"),
        issuer: text(c.issuer, L.issuer, "Issuer"),
        date: text(c.date, L.date, "Date earned"),
        description: text(c.description, L.certDescription, "Certification description"),
      };
      if (Object.values(cert).every((v) => !v)) continue;
      if (!cert.name) throw new DetailsError("Give each certification a name.");
      certifications.push(cert);
    }

    // one line of achievements or a custom section; null when left blank
    const item = (raw: unknown): DetailItem | null => {
      const x = (raw ?? {}) as Record<string, unknown>;
      const it: DetailItem = {
        title: text(x.title, L.itemTitle, "Title"),
        date: text(x.date, L.date, "Date"),
        description: text(x.description, L.itemDescription, "Description"),
      };
      if (!it.title && !it.date && !it.description) return null;
      if (!it.title) throw new DetailsError("Give each item a title.");
      return it;
    };

    const achievements = list(b.achievements, L.maxAchievements, "Achievements")
      .map(item)
      .filter((x): x is DetailItem => x !== null);

    const customSections: CustomSection[] = [];
    for (const raw of list(b.customSections, L.maxCustomSections, "Custom sections")) {
      const c = (raw ?? {}) as Record<string, unknown>;
      const heading = text(c.heading, L.heading, "Section heading");
      const items = list(c.items, L.maxItems, "Items in a section")
        .map(item)
        .filter((x): x is DetailItem => x !== null);
      if (!heading && items.length === 0) continue;
      if (!heading) throw new DetailsError("Give each custom section a heading for your resume.");
      if (items.length === 0) throw new DetailsError(`Add at least one item under "${heading}".`);
      customSections.push({ heading, items });
    }

    return {
      details: {
        phone: text(b.phone, L.phone, "Phone"),
        location: text(b.location, L.location, "Location"),
        contactEmail,
        linkedinUrl: cleanUrl(b.linkedinUrl, "LinkedIn"),
        websiteUrl: cleanUrl(b.websiteUrl, "Website"),
        education,
        certifications,
        achievements,
        customSections,
        updatedAt: null,
      },
    };
  } catch (e) {
    if (e instanceof DetailsError) return { error: e.message };
    throw e;
  }
}

const COLUMNS =
  "phone, location, contact_email, linkedin_url, website_url, education, certifications, achievements, custom_sections, updated_at";

const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);

function toDetails(row: any): ResumeDetails {
  if (!row) return { ...EMPTY_DETAILS };
  return {
    phone: row.phone ?? "",
    location: row.location ?? "",
    contactEmail: row.contact_email ?? "",
    linkedinUrl: row.linkedin_url ?? "",
    websiteUrl: row.website_url ?? "",
    education: arr<EducationEntry>(row.education),
    certifications: arr<Certification>(row.certifications),
    achievements: arr<DetailItem>(row.achievements),
    customSections: arr<CustomSection>(row.custom_sections),
    updatedAt: row.updated_at ?? null,
  };
}

// Postgres or PostgREST saying the table or a column isn't there: the
// migration hasn't been run on this database yet.
export const isMissingSchema = (code: string | undefined) =>
  code === "42P01" || code === "42703" || code === "PGRST204" || code === "PGRST205";

class DbError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

export async function getDetails(studentId: number): Promise<ResumeDetails> {
  const { data, error } = await supabase
    .from("student_resume_details")
    .select(COLUMNS)
    .eq("student_id", studentId)
    .maybeSingle();
  if (error) throw new DbError(error.message, error.code);
  return toDetails(data);
}

// Details for the download. A database without the table yet (migration
// not run) still exports, just without them. Any other failure fails the
// export, so a resume never goes out quietly missing its details.
export async function getDetailsForExport(studentId: number): Promise<ResumeDetails> {
  try {
    return await getDetails(studentId);
  } catch (e) {
    if (!(e instanceof DbError) || !isMissingSchema(e.code)) throw e;
    console.warn("Resume details table missing; exporting without details:", e.message);
    return { ...EMPTY_DETAILS };
  }
}

// The details changed since the version the student's form started from
// (saved in another tab or on another device). Nothing was written;
// `current` is what is saved now.
export class DetailsConflict extends Error {
  constructor(public current: ResumeDetails) {
    super("Your resume details were changed in another tab or on another device.");
  }
}

// Save the details. baseVersion is the updatedAt of the saved details the
// form started from (null if none were saved yet). The write only happens
// if that is still the saved version, checked in the same statement, so an
// older tab can't silently replace newer details.
export async function saveDetails(
  studentId: number,
  d: ResumeDetails,
  baseVersion: string | null,
): Promise<ResumeDetails> {
  const row = {
    phone: d.phone || null,
    location: d.location || null,
    contact_email: d.contactEmail || null,
    linkedin_url: d.linkedinUrl || null,
    website_url: d.websiteUrl || null,
    education: d.education,
    certifications: d.certifications,
    achievements: d.achievements,
    custom_sections: d.customSections,
    updated_at: new Date().toISOString(),
  };
  const table = () => supabase.from("student_resume_details");

  // first save (or the saved row is gone): insert, and lose to anyone who
  // got there first
  const insert = async () => {
    const { data, error } = await table()
      .insert({ student_id: studentId, ...row })
      .select(COLUMNS)
      .single();
    if (error?.code === "23505") throw new DetailsConflict(await getDetails(studentId));
    if (error || !data) throw new Error(error?.message ?? "Could not save your resume details");
    return toDetails(data);
  };

  if (baseVersion === null) return insert();

  const { data, error } = await table()
    .update(row)
    .eq("student_id", studentId)
    .eq("updated_at", baseVersion)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return toDetails(data);
  // Nothing matched: either newer details were saved (a real conflict), or
  // the saved row no longer exists, so there's nothing newer to lose and
  // this save simply starts it again.
  const current = await getDetails(studentId);
  if (current.updatedAt === null) return insert();
  throw new DetailsConflict(current);
}
