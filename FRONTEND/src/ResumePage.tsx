// Resume page: pick classes, projects and research, generate bullet points
// one block per course, project or research (REQ-RES-2), regenerate any single block
// (REQ-RES-5), edit bullets inline and save the draft (REQ-RES-4), then
// review it and download it as PDF or Word (REQ-SAFE-3, REQ-RES-6).
// Edits save on their own (REQ-RES-7): a couple of seconds after the last
// change, when the tab is hidden and as the page closes. Until the server
// has them they're also kept on this device and restored on the next visit,
// so closing the browser or an expired login loses nothing.
// Each bullet is its own block with Edit, Save, Export and Regenerate
// suggestion controls, and once there are bullet points the student picks
// one of two templates to place them into (REQ-RES-3).
// Grades and personal identifiers are stripped on the server (REQ-RES-8).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "./Navbar";
import Footer from "./footer";
import ResumeEntries from "./components/ResumeEntries";
import CareerGoalsInput from "./components/CareerGoalsInput";
import BulletBlock from "./components/BulletBlock";
import ResumeTemplatePicker from "./components/ResumeTemplatePicker";
import { TEMPLATES } from "./career/resumeTemplates";
import { apiClient } from "./services/apiClient";
import { getProjects, type StudentProject } from "./services/projectsApi";
import { getResearch } from "./services/researchApi";
import {
  downloadResume,
  generateBlocks,
  getDraft,
  getResumeOptions,
  regenerateBullet,
  saveDraft,
  saveDraftOnExit,
  savedElsewhere,
  setReviewed,
  type BlockKind,
  type ExportFormat,
  type ResumeDraft,
  type DraftBlock,
  type GeneratedBlock,
  type ResumeHeader,
  type ResumeTemplate,
} from "./services/resumeApi";
import { clearBackup, readBackup, writeBackup } from "./services/resumeBackup";
import { CLASS_YEARS, type StudentProfile } from "./career/careerData";
import "./studentDashboard.css";
import "./ResumePage.css";

interface ClassOption {
  courseCode: string;
  courseName: string;
  offerings: { id: string; altName: string | null }[];
}

type BlockStatus = "ready" | "loading" | "error";
interface UiBullet {
  id: number;
  text: string;
  edited: boolean;
  // a new suggestion for this bullet is being written, or failed
  busy?: boolean;
  error?: string;
}
interface UiBlock {
  key: string;
  kind: BlockKind;
  refId: number;
  heading: string;
  bullets: UiBullet[];
  status: BlockStatus;
  error?: string;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
// how long after the last change an autosave starts, and the wait before
// trying again after a failed one
const AUTOSAVE_DELAY_MS = 1500;
const AUTOSAVE_RETRY_MS = 10000;
const keyOf = (kind: BlockKind, id: number) => `${kind}:${id}`;
const KIND_LABEL: Record<BlockKind, string> = {
  course: "Class",
  project: "Project",
  research: "Research",
};
const toggleIn = (s: Set<number>, id: number) => {
  const next = new Set(s);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};
const without = (s: Set<number>, id: number) => {
  const next = new Set(s);
  next.delete(id);
  return next;
};
const titlesById = (rows: StudentProject[]) =>
  Object.fromEntries(rows.map((p) => [p.id, p.title])) as Record<number, string>;
const yearLabel = (y: string | null) => CLASS_YEARS.find((c) => c.id === y)?.label;

// The resume's content as one string, to tell whether anything changed.
// Field by field, not JSON.stringify of the blocks: the saved copy comes
// back from Postgres (jsonb) with its keys in a different order.
const contentKey = (blocks: DraftBlock[]) =>
  JSON.stringify(
    blocks.map((b) => [b.kind, b.refId, b.heading, b.bullets.map((x) => [x.text, x.edited])]),
  );

// What gets saved, and what "unsaved changes" compares against. Tidied
// exactly as the server stores it (ResumeDraftModel.parseDraft): spaces and
// line breaks inside a bullet become single spaces, and headings are
// trimmed to 200 characters. Otherwise the saved copy would never match the
// page and autosave would keep saving.
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const toDraft = (blocks: UiBlock[]): DraftBlock[] =>
  blocks
    .filter((b) => b.status === "ready")
    .map(({ key, kind, refId, heading, bullets }) => ({
      key,
      kind,
      refId,
      heading: heading.trim().slice(0, 200),
      bullets: bullets
        .map((x) => ({ text: tidy(x.text), edited: x.edited }))
        .filter((x) => x.text),
    }));

// Shows its children only after a second, so quick replies don't flash a
// spinner (REQ-PERF-1: loading indicator after 1 s).
const AfterOneSecond: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setShow(true), 1000);
    return () => window.clearTimeout(t);
  }, []);
  return show ? <>{children}</> : null;
};

// The template the student picked, remembered on this device.
const TEMPLATE_KEY = "qu_resume_template";
const readTemplate = (): ResumeTemplate => {
  try {
    const t = window.localStorage.getItem(TEMPLATE_KEY);
    return t === "modern" ? "modern" : "classic";
  } catch {
    return "classic";
  }
};

const ResumePage: React.FC = () => {
  const nextId = useRef(1);
  const bullet = (text: string, edited = false): UiBullet => ({
    id: nextId.current++,
    text,
    edited,
  });

  // who the resume is for
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [completed, setCompleted] = useState<Set<number>>(new Set());
  const [loadError, setLoadError] = useState("");
  const [header, setHeader] = useState<ResumeHeader | null>(null);
  const [template, setTemplate] = useState<ResumeTemplate>(readTemplate);

  // what to include
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [classQuery, setClassQuery] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({}); // course code -> offering id
  const [projectIds, setProjectIds] = useState<Set<number>>(new Set());
  const [projectTitles, setProjectTitles] = useState<Record<number, string>>({});
  const [researchIds, setResearchIds] = useState<Set<number>>(new Set());
  const [researchTitles, setResearchTitles] = useState<Record<number, string>>({});
  const [goals, setGoals] = useState<string[]>([""]);

  // the resume
  const [blocks, setBlocks] = useState<UiBlock[]>([]);
  const [savedBlocks, setSavedBlocks] = useState<DraftBlock[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // autosave (REQ-RES-7): only once the saved resume has loaded, so a
  // failed load can never overwrite it with an empty one
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [restored, setRestored] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  // the resume was saved in another tab or on another device since these
  // edits started: autosave stops until the student picks a version
  const [conflict, setConflict] = useState<ResumeDraft | null>(null);
  const [copied, setCopied] = useState(false);

  // review and export (REQ-SAFE-3, REQ-RES-6)
  const [reviewedAt, setReviewedAt] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [downloading, setDownloading] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState("");

  // --- load: profile, completed courses, saved draft ---
  useEffect(() => {
    getResumeOptions()
      .then(({ profile, completedCourseIds, header }) => {
        setProfile(profile);
        setHeader(header ?? null);
        setCompleted(new Set(completedCourseIds));
        if (profile.careerGoal) setGoals((g) => (g.some((x) => x.trim()) ? g : [profile.careerGoal!]));
      })
      .catch((e) => setLoadError(errorText(e)));

    getDraft()
      .then((draft) => {
        // Edits from a visit that ended before they were saved: put them
        // back if they were made on this same saved version. If the resume
        // was saved somewhere else since, the saved one wins.
        const backup = readBackup();
        const restore =
          backup &&
          backup.base === draft.updatedAt &&
          contentKey(backup.blocks) !== contentKey(draft.blocks)
            ? backup.blocks
            : null;
        if (backup && !restore) clearBackup();

        setBlocks(
          (restore ?? draft.blocks).map((b) => ({
            ...b,
            bullets: b.bullets.map((x) => bullet(x.text, x.edited)),
            status: "ready" as const,
          })),
        );
        setSavedBlocks(draft.blocks);
        setSavedAt(draft.updatedAt);
        setReviewedAt(draft.reviewedAt ?? null);
        setRestored(!!restore);
        setDraftLoaded(true);
      })
      .catch((e) => setSaveError(`Couldn't load your saved resume. ${errorText(e)}`));

    getProjects()
      .then((ps) => setProjectTitles(titlesById(ps)))
      .catch(() => {});
    getResearch()
      .then((rs) => setResearchTitles(titlesById(rs)))
      .catch(() => {});
  }, []);

  // --- the classes in the student's major, completed ones picked ---
  useEffect(() => {
    if (!profile?.majorId) return;
    setClassesLoading(true);
    apiClient<ClassOption[]>(`/courses/majors/${profile.majorId}`)
      .then((list) => {
        const items = Array.isArray(list) ? list : [];
        setClasses(items);
        setPicked((prev) => {
          const next = { ...prev };
          for (const c of items) {
            const done = c.offerings.find((o) => completed.has(Number(o.id)));
            if (done && !next[c.courseCode]) next[c.courseCode] = done.id;
          }
          return next;
        });
      })
      .catch(() => setClasses([]))
      .finally(() => setClassesLoading(false));
  }, [profile?.majorId, completed]);

  const isCompleted = useCallback(
    (c: ClassOption) => c.offerings.some((o) => completed.has(Number(o.id))),
    [completed],
  );

  const visibleClasses = useMemo(() => {
    const q = classQuery.trim().toLowerCase();
    return classes
      .filter((c) => !q || `${c.courseCode} ${c.courseName}`.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(isCompleted(b)) - Number(isCompleted(a)) ||
          a.courseCode.localeCompare(b.courseCode),
      );
  }, [classes, classQuery, isCompleted]);

  const inResume = useMemo(() => new Set(blocks.map((b) => b.key)), [blocks]);
  const courseKey = (c: ClassOption) =>
    picked[c.courseCode] ? keyOf("course", Number(picked[c.courseCode])) : null;
  const courseHeading = (offeringId: number) => {
    const c = classes.find((x) => x.offerings.some((o) => Number(o.id) === offeringId));
    return c ? `${c.courseCode}: ${c.courseName}` : "Class";
  };

  // Picked but not on the resume yet: what "Generate" will write.
  const newCourseIds = classes
    .map((c) => (picked[c.courseCode] ? Number(picked[c.courseCode]) : null))
    .filter((id): id is number => id != null && !inResume.has(keyOf("course", id)));
  const newProjectIds = [...projectIds].filter((id) => !inResume.has(keyOf("project", id)));
  const newResearchIds = [...researchIds].filter((id) => !inResume.has(keyOf("research", id)));
  const newCount = newCourseIds.length + newProjectIds.length + newResearchIds.length;
  const anyLoading = blocks.some((b) => b.status === "loading");

  const careerGoals = () => goals.map((g) => g.trim()).filter(Boolean);

  const fromServer = (g: GeneratedBlock, fallbackHeading: string): UiBlock => ({
    key: g.key,
    kind: g.kind,
    refId: g.refId,
    heading: g.heading || fallbackHeading,
    bullets: g.bullets.map((t) => bullet(t)),
    status: g.error ? "error" : "ready",
    error: g.error,
  });

  const headingFor = (kind: BlockKind, id: number) =>
    kind === "course"
      ? courseHeading(id)
      : kind === "project"
        ? (projectTitles[id] ?? "Project")
        : (researchTitles[id] ?? "Research");

  // --- generate new sections (REQ-RES-2) ---
  const generateNew = async () => {
    if (newCount === 0) return;
    const pending: UiBlock[] = [
      ...newCourseIds.map((id) => ({ kind: "course" as const, id })),
      ...newProjectIds.map((id) => ({ kind: "project" as const, id })),
      ...newResearchIds.map((id) => ({ kind: "research" as const, id })),
    ].map(({ kind, id }) => ({
      key: keyOf(kind, id),
      kind,
      refId: id,
      heading: headingFor(kind, id),
      bullets: [],
      status: "loading",
    }));
    setBlocks((bs) => [...bs, ...pending]);

    try {
      const { blocks: made } = await generateBlocks({
        courseIds: newCourseIds,
        projectIds: newProjectIds,
        researchIds: newResearchIds,
        careerGoals: careerGoals(),
      });
      const byKey = new Map(made.map((g) => [g.key, g]));
      setBlocks((bs) =>
        bs.map((b) => {
          const g = byKey.get(b.key);
          if (b.status !== "loading" || !pending.some((p) => p.key === b.key)) return b;
          return g
            ? fromServer(g, b.heading)
            : { ...b, status: "error", error: "Couldn't generate bullet points. Try again." };
        }),
      );
    } catch (e) {
      const msg = errorText(e);
      setBlocks((bs) =>
        bs.map((b) =>
          pending.some((p) => p.key === b.key) ? { ...b, status: "error", error: msg } : b,
        ),
      );
    }
  };

  // --- regenerate or retry one block: only that block is sent (REQ-RES-5) ---
  const regenerate = async (key: string) => {
    const target = blocks.find((b) => b.key === key);
    if (!target) return;
    setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, status: "loading", error: undefined } : b)));
    try {
      const { blocks: made } = await generateBlocks({
        courseIds: target.kind === "course" ? [target.refId] : [],
        projectIds: target.kind === "project" ? [target.refId] : [],
        researchIds: target.kind === "research" ? [target.refId] : [],
        careerGoals: careerGoals(),
      });
      const g = made.find((x) => x.key === key);
      setBlocks((bs) =>
        bs.map((b) => {
          if (b.key !== key) return b;
          if (!g) return { ...b, status: "error", error: "Couldn't generate bullet points. Try again." };
          // A failed regenerate keeps the bullets the student already had.
          if (g.error) return { ...b, status: b.bullets.length ? "ready" : "error", error: g.error };
          return fromServer(g, b.heading);
        }),
      );
    } catch (e) {
      const msg = errorText(e);
      setBlocks((bs) =>
        bs.map((b) =>
          b.key === key ? { ...b, status: b.bullets.length ? "ready" : "error", error: msg } : b,
        ),
      );
    }
  };

  // --- edit (REQ-RES-4) ---
  const updateBlock = (key: string, fn: (b: UiBlock) => UiBlock) =>
    setBlocks((bs) => bs.map((b) => (b.key === key ? fn(b) : b)));
  const editBullet = (key: string, id: number, text: string) =>
    updateBlock(key, (b) => ({
      ...b,
      bullets: b.bullets.map((x) => (x.id === id ? { ...x, text, edited: true } : x)),
    }));
  const removeBullet = (key: string, id: number) =>
    updateBlock(key, (b) => ({ ...b, bullets: b.bullets.filter((x) => x.id !== id) }));
  const addBullet = (key: string) =>
    updateBlock(key, (b) => ({ ...b, bullets: [...b.bullets, bullet("", true)] }));
  const setBullet = (key: string, id: number, patch: Partial<UiBullet>) =>
    updateBlock(key, (b) => ({
      ...b,
      bullets: b.bullets.map((x) => (x.id === id ? { ...x, ...patch } : x)),
    }));

  // REQ-RES-3: a new version of one bullet; the rest of the section stays.
  const regenerateOne = async (key: string, id: number) => {
    const b = blocks.find((x) => x.key === key);
    const target = b?.bullets.find((x) => x.id === id);
    if (!b || !target) return;
    setBullet(key, id, { busy: true, error: undefined });
    try {
      const { bullet: fresh } = await regenerateBullet({
        kind: b.kind,
        refId: b.refId,
        current: tidy(target.text),
        others: b.bullets.filter((x) => x.id !== id).map((x) => tidy(x.text)).filter(Boolean),
        careerGoals: careerGoals(),
      });
      setBullet(key, id, { text: fresh, edited: false, busy: false, error: undefined });
    } catch (e) {
      // the bullet the student had stays
      setBullet(key, id, { busy: false, error: errorText(e) });
    }
  };

  // Export one bullet: copy it to paste anywhere. True when it worked.
  const exportBullet = async (text: string) => {
    try {
      await navigator.clipboard.writeText(tidy(text));
      return true;
    } catch {
      setSaveError("Couldn't copy. Select the text and copy it instead.");
      return false;
    }
  };

  // "Save" on a bullet: save the resume now, once this render's edits are in.
  const [saveRequest, setSaveRequest] = useState(0);

  const removeBlock = (key: string) => setBlocks((bs) => bs.filter((b) => b.key !== key));
  const moveBlock = (key: string, by: -1 | 1) =>
    setBlocks((bs) => {
      const i = bs.findIndex((b) => b.key === key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= bs.length) return bs;
      const next = [...bs];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  // --- save ---
  const draft = toDraft(blocks);
  const dirty = contentKey(draft) !== contentKey(savedBlocks);

  const draftKey = contentKey(draft);

  // The latest values, for the save and page-close handlers below.
  const latest = useRef({ draft, dirty, draftLoaded, savedAt, conflict });
  latest.current = { draft, dirty, draftLoaded, savedAt, conflict };
  const savingRef = useRef(false);
  // Content the server saved differently from how it was sent. Never sent
  // again as is, so autosave can't loop; the next edit clears it.
  const rewrittenRef = useRef<string | null>(null);

  const save = useCallback(async () => {
    if (savingRef.current || !latest.current.draftLoaded || latest.current.conflict) return;
    savingRef.current = true;
    setSaving(true);
    const sending = latest.current.draft;
    try {
      const saved = await saveDraft(sending, latest.current.savedAt);
      rewrittenRef.current =
        contentKey(saved.blocks) === contentKey(sending) ? null : contentKey(sending);
      setSavedBlocks(saved.blocks);
      setSavedAt(saved.updatedAt);
      // the server clears the review when the content changed
      setReviewedAt(saved.reviewedAt ?? null);
      setSaveError("");
      // nothing left that only this device has
      if (contentKey(latest.current.draft) === contentKey(saved.blocks)) clearBackup();
    } catch (e) {
      const newer = savedElsewhere(e);
      if (newer) {
        setConflict(newer);
        setSaveError("");
        return;
      }
      // the browser says "Failed to fetch" when the server can't be reached
      const reason = errorText(e) === "Failed to fetch" ? "Can't reach the server." : errorText(e);
      setSaveError(
        `Couldn't save your resume. ${reason.replace(/[.!]?$/, ".")} Your changes are kept on this device, and we'll keep trying.`,
      );
      window.setTimeout(() => setRetryTick((t) => t + 1), AUTOSAVE_RETRY_MS);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, []);

  // Autosave a moment after the last change; edits restart the wait.
  // Waits while sections are being written, and for a save in progress.
  useEffect(() => {
    if (!draftLoaded || !dirty || anyLoading || saving || conflict) return;
    if (rewrittenRef.current === draftKey) return;
    const t = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [draftKey, dirty, anyLoading, saving, draftLoaded, retryTick, conflict, save]);

  useEffect(() => {
    if (saveRequest > 0) void save();
  }, [saveRequest, save]);

  // Keep unsaved edits on this device until the server has them.
  useEffect(() => {
    if (!draftLoaded) return;
    if (dirty) writeBackup({ base: savedAt, blocks: latest.current.draft, at: Date.now() });
    else clearBackup();
  }, [draftKey, dirty, draftLoaded, savedAt]);

  // Save right away when the tab is hidden, and send a last save as the
  // page closes (the on-device copy covers it if that one doesn't land).
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden" && latest.current.dirty) void save();
    };
    const onClose = () => {
      const { dirty, draftLoaded, draft, savedAt, conflict } = latest.current;
      if (dirty && draftLoaded && !conflict) saveDraftOnExit(draft, savedAt);
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onClose);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onClose);
    };
  }, [save]);

  // --- saved in another tab: the student picks which version to keep ---
  const useNewer = () => {
    if (!conflict) return;
    setBlocks(
      conflict.blocks.map((b) => ({
        ...b,
        bullets: b.bullets.map((x) => bullet(x.text, x.edited)),
        status: "ready" as const,
      })),
    );
    setSavedBlocks(conflict.blocks);
    setSavedAt(conflict.updatedAt);
    setReviewedAt(conflict.reviewedAt ?? null);
    clearBackup();
    setConflict(null);
  };
  const keepMine = () => {
    if (!conflict) return;
    // these edits now build on the newer save, and autosave replaces it
    setSavedBlocks(conflict.blocks);
    setSavedAt(conflict.updatedAt);
    setReviewedAt(conflict.reviewedAt ?? null);
    rewrittenRef.current = null;
    setConflict(null);
  };

  // Which bullets the saved resume already has, per section.
  const savedTexts = useMemo(
    () => new Map(savedBlocks.map((b) => [b.key, new Set(b.bullets.map((x) => tidy(x.text)))])),
    [savedBlocks],
  );

  // --- review and export: always of the saved resume ---
  const savedBullets = savedBlocks.reduce((n, b) => n + b.bullets.length, 0);
  const reviewed = !!reviewedAt;
  const canReview = savedBullets > 0 && !dirty && !saving && !anyLoading;
  const canExport = reviewed && canReview;

  const toggleReviewed = async (next: boolean) => {
    const before = reviewedAt;
    // tick the box right away; put it back if the server says no
    setReviewedAt(next ? new Date().toISOString() : null);
    setReviewing(true);
    setExportError("");
    try {
      const d = await setReviewed(next, savedAt);
      setReviewedAt(d.reviewedAt ?? null);
    } catch (e) {
      setReviewedAt(before);
      setExportError(errorText(e));
    } finally {
      setReviewing(false);
    }
  };

  const pickTemplate = (t: ResumeTemplate) => {
    setTemplate(t);
    try {
      window.localStorage.setItem(TEMPLATE_KEY, t);
    } catch {
      // remembered for this visit only
    }
  };
  const templateName = TEMPLATES.find((t) => t.id === template)!.name;

  const download = async (format: ExportFormat) => {
    setDownloading(format);
    setExportError("");
    try {
      await downloadResume(format, template);
    } catch (e) {
      setExportError(errorText(e));
    } finally {
      setDownloading(null);
    }
  };

  const exportHint =
    savedBullets === 0 && !dirty
      ? "Write and save your bullet points to download your resume."
      : dirty
        ? "Save your changes, then review your resume to download it."
        : !reviewed
          ? "The AI wrote these bullet points. Read each one, fix anything that isn't accurate, then check the box to download."
          : `Reviewed ${new Date(reviewedAt!).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}. Downloads use your saved resume in the ${templateName} template.`;

  const copyAll = async () => {
    const text = draft
      .map((b) => [b.heading, ...b.bullets.map((x) => `• ${x.text}`)].join("\n"))
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setSaveError("Couldn't copy. Select the text and copy it instead.");
    }
  };

  const who = profile
    ? [
        profile.major,
        profile.classYear && yearLabel(profile.classYear),
        profile.careerGoal && `Goal: ${profile.careerGoal}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className="dashboard-page">
      <Navbar />

      <main className="dashboard-main rp-main">
        <section className="rp-head">
          <div>
            <h1 className="dashboard-title">Resume Builder</h1>
            <p className="dashboard-subtitle">
              {profile?.firstName ? `${profile.firstName}'s resume bullet points` : "Your resume bullet points"}
              {who && <span className="rp-who"> · {who}</span>}
            </p>
          </div>
          <div className="rp-save">
            <span className={`rp-save-status${saveError && dirty ? " failed" : ""}`} role="status">
              {conflict ? (
                "Changed in another tab"
              ) : saving ? (
                "Saving…"
              ) : dirty ? (
                saveError ? (
                  "Not saved yet. Retrying…"
                ) : (
                  "Saving soon…"
                )
              ) : savedAt ? (
                <>
                  <i className="bi bi-cloud-check" aria-hidden="true" /> All changes saved ·{" "}
                  {new Date(savedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                </>
              ) : (
                ""
              )}
            </span>
            <button
              type="button"
              className="btn-generate"
              onClick={() => void save()}
              disabled={!draftLoaded || !dirty || saving || anyLoading || !!conflict}
              title="Your resume saves on its own. Use this to save right now."
            >
              Save now
            </button>
          </div>
        </section>

        {loadError && (
          <p className="rp-alert" role="alert">
            <i className="bi bi-exclamation-circle" /> Couldn't load your profile. {loadError}
          </p>
        )}
        {saveError && (
          <p className="rp-alert" role="alert">
            <i className="bi bi-exclamation-circle" /> {saveError}
          </p>
        )}
        {conflict && (
          <div className="rp-conflict" role="alert">
            <p>
              <i className="bi bi-exclamation-triangle" aria-hidden="true" /> Your resume was saved in
              another tab or on another device
              {conflict.updatedAt
                ? ` (${new Date(conflict.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })})`
                : ""}
              , after you started these edits. Which version do you want to keep?
            </p>
            <div className="rp-conflict-btns">
              <button type="button" className="btn-export" onClick={useNewer}>
                Use the newer saved version
              </button>
              <button type="button" className="rp-text-btn" onClick={keepMine}>
                Keep the edits on this page
              </button>
            </div>
          </div>
        )}
        {restored && (
          <p className="rp-info" role="status">
            <i className="bi bi-arrow-counterclockwise" aria-hidden="true" /> We brought back changes
            from your last visit that hadn't been saved yet.{" "}
            {dirty ? "They're being saved now." : "They're saved now."}
            <button
              type="button"
              className="rp-info-close"
              aria-label="Dismiss"
              onClick={() => setRestored(false)}
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          </p>
        )}

        <div className="rp-layout">
          {/* ---------------- what to include ---------------- */}
          <section className="rp-panel" aria-labelledby="rp-include-title">
            <h2 id="rp-include-title" className="card-title">
              What to include
            </h2>

            <div className="card-row">
              <span className="field-label">Classes</span>
              {!profile?.majorId ? (
                <p className="ri-hint">
                  <Link to="/skill-assessment">Add your major</Link> to see your classes here.
                </p>
              ) : (
                <>
                  <p className="ri-hint">
                    Classes you've completed are picked for you.
                    {profile.major ? ` Showing ${profile.major}.` : ""}
                  </p>
                  {classes.length > 8 && (
                    <input
                      id="rp-class-search"
                      className="ri-input rp-search"
                      placeholder="Search classes"
                      aria-label="Search classes"
                      value={classQuery}
                      onChange={(e) => setClassQuery(e.target.value)}
                    />
                  )}
                  {classesLoading && <p className="ri-hint">Loading classes…</p>}
                  <ul className="rp-class-list">
                    {visibleClasses.map((c) => {
                      const key = courseKey(c);
                      const added = key != null && inResume.has(key);
                      const checked = !!picked[c.courseCode];
                      return (
                        <li key={c.courseCode} className="rp-class">
                          <label className="rp-class-label">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={added}
                              onChange={() =>
                                setPicked((p) => {
                                  const next = { ...p };
                                  if (next[c.courseCode]) delete next[c.courseCode];
                                  else next[c.courseCode] = c.offerings[0]!.id;
                                  return next;
                                })
                              }
                            />
                            <span>
                              <strong>{c.courseCode}</strong> {c.courseName}
                            </span>
                          </label>
                          {isCompleted(c) && <span className="rp-tag">Completed</span>}
                          {added && <span className="rp-tag rp-tag-in">On resume</span>}
                          {checked && !added && c.offerings.length > 1 && (
                            <select
                              className="rp-version"
                              aria-label={`${c.courseCode} version`}
                              value={picked[c.courseCode]}
                              onChange={(e) =>
                                setPicked((p) => ({ ...p, [c.courseCode]: e.target.value }))
                              }
                            >
                              {c.offerings.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.altName || "Standard"}
                                </option>
                              ))}
                            </select>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {!classesLoading && classes.length === 0 && (
                    <p className="ri-hint">No classes are listed for your major yet.</p>
                  )}
                </>
              )}
            </div>

            <ResumeEntries
              kind="project"
              selectedIds={projectIds}
              onToggle={(id) => setProjectIds((s) => toggleIn(s, id))}
              onAdded={(id) => {
                setProjectIds((s) => new Set(s).add(id));
                getProjects()
                  .then((ps) => setProjectTitles(titlesById(ps)))
                  .catch(() => {});
              }}
              onDeleted={(id) => setProjectIds((s) => without(s, id))}
            />

            <ResumeEntries
              kind="research"
              selectedIds={researchIds}
              onToggle={(id) => setResearchIds((s) => toggleIn(s, id))}
              onAdded={(id) => {
                setResearchIds((s) => new Set(s).add(id));
                getResearch()
                  .then((rs) => setResearchTitles(titlesById(rs)))
                  .catch(() => {});
              }}
              onDeleted={(id) => setResearchIds((s) => without(s, id))}
            />

            <CareerGoalsInput goals={goals} onChange={setGoals} />

            <button
              type="button"
              className="btn-generate rp-generate"
              onClick={generateNew}
              disabled={newCount === 0 || anyLoading}
            >
              <i className="bi bi-stars" aria-hidden="true" />{" "}
              {newCount === 0
                ? "Pick a class, project or research to add"
                : `Write bullet points for ${newCount} ${newCount === 1 ? "item" : "items"}`}
            </button>
            <p className="ri-hint rp-privacy">
              <i className="bi bi-shield-lock" aria-hidden="true" /> Only your classes' skills,
              your projects, your research and your goals are sent to the AI. Grades and personal details never
              are.
            </p>
          </section>

          {/* ---------------- the resume ---------------- */}
          <section className="rp-panel rp-resume" aria-labelledby="rp-resume-title">
            <div className="rp-resume-head">
              <h2 id="rp-resume-title" className="card-title">
                Your resume
              </h2>
              <button
                type="button"
                className="btn-export"
                onClick={copyAll}
                disabled={draft.length === 0}
              >
                <i className="bi bi-clipboard" aria-hidden="true" /> {copied ? "Copied" : "Copy all"}
              </button>
            </div>

            {(blocks.length > 0 || savedBullets > 0) && (
              <div
                className={`rp-export${canExport ? " ready" : ""}`}
                role="group"
                aria-labelledby="rp-export-title"
              >
                <h3 id="rp-export-title" className="rp-export-title">
                  <i className="bi bi-download" aria-hidden="true" /> Download your resume
                </h3>
                <label className={`rp-review${canReview ? "" : " disabled"}`}>
                  <input
                    type="checkbox"
                    checked={reviewed && canReview}
                    disabled={!canReview || reviewing}
                    onChange={(e) => toggleReviewed(e.target.checked)}
                  />
                  <span>I've read every bullet point and checked that it's accurate.</span>
                </label>
                <p className="ri-hint rp-export-hint" role="status">
                  {exportHint}
                </p>
                <div className="rp-export-btns">
                  <button
                    type="button"
                    className="btn-export"
                    disabled={!canExport || reviewing || downloading !== null}
                    onClick={() => download("pdf")}
                  >
                    <i className="bi bi-file-earmark-pdf" aria-hidden="true" />{" "}
                    {downloading === "pdf" ? "Preparing…" : "Download PDF"}
                  </button>
                  <button
                    type="button"
                    className="btn-export"
                    disabled={!canExport || reviewing || downloading !== null}
                    onClick={() => download("docx")}
                  >
                    <i className="bi bi-file-earmark-word" aria-hidden="true" />{" "}
                    {downloading === "docx" ? "Preparing…" : "Download Word"}
                  </button>
                </div>
                {exportError && (
                  <p className="rp-export-error" role="alert">
                    <i className="bi bi-exclamation-circle" aria-hidden="true" /> {exportError}
                  </p>
                )}
              </div>
            )}

            {blocks.length === 0 && (
              <p className="placeholder-text rp-empty">
                Pick classes, projects or research on the left and click{" "}
                <strong>Write bullet points</strong>. Each class, project and research gets its own
                section that you can edit or regenerate.
              </p>
            )}

            {blocks.map((b, i) => (
              <article key={b.key} className={`rp-block ${b.status}`} aria-busy={b.status === "loading"}>
                <header className="rp-block-head">
                  <div className="rp-block-title">
                    <span className="rp-kind">{KIND_LABEL[b.kind]}</span>
                    <h3>{b.heading}</h3>
                  </div>
                  <div className="rp-block-actions">
                    <button
                      type="button"
                      className="rp-icon"
                      aria-label={`Move ${b.heading} up`}
                      disabled={i === 0}
                      onClick={() => moveBlock(b.key, -1)}
                    >
                      <i className="bi bi-arrow-up" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="rp-icon"
                      aria-label={`Move ${b.heading} down`}
                      disabled={i === blocks.length - 1}
                      onClick={() => moveBlock(b.key, 1)}
                    >
                      <i className="bi bi-arrow-down" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="rp-text-btn"
                      disabled={b.status === "loading"}
                      title="Write new bullet points for this section only. Your edits here are replaced."
                      onClick={() => regenerate(b.key)}
                    >
                      <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Regenerate
                    </button>
                    <button
                      type="button"
                      className="rp-icon"
                      aria-label={`Remove ${b.heading}`}
                      disabled={b.status === "loading"}
                      onClick={() => removeBlock(b.key)}
                    >
                      <i className="bi bi-trash" aria-hidden="true" />
                    </button>
                  </div>
                </header>

                {b.status === "loading" && (
                  <AfterOneSecond>
                    <p className="rp-loading" role="status">
                      <span className="rp-spinner" aria-hidden="true" /> Writing bullet points…
                    </p>
                  </AfterOneSecond>
                )}

                {b.error && b.status !== "loading" && (
                  <div className="rp-block-error" role="alert">
                    <span>
                      <i className="bi bi-exclamation-circle" aria-hidden="true" /> {b.error}
                    </span>
                    <button type="button" className="rp-text-btn" onClick={() => regenerate(b.key)}>
                      Retry
                    </button>
                  </div>
                )}

                {b.status !== "loading" && b.bullets.length > 0 && (
                  <ul className="rp-bullets">
                    {b.bullets.map((x, j) => (
                      <BulletBlock
                        key={x.id}
                        id={x.id}
                        index={j + 1}
                        section={b.heading}
                        text={x.text}
                        edited={x.edited}
                        saved={savedTexts.get(b.key)?.has(tidy(x.text)) ?? false}
                        regenerating={!!x.busy}
                        error={x.error}
                        onChange={(text) => editBullet(b.key, x.id, text)}
                        onSave={() => setSaveRequest((n) => n + 1)}
                        onExport={() => exportBullet(x.text)}
                        onRegenerate={() => regenerateOne(b.key, x.id)}
                        onDelete={() => removeBullet(b.key, x.id)}
                      />
                    ))}
                  </ul>
                )}

                {b.status !== "loading" && (b.status === "ready" || b.bullets.length > 0) && (
                  <button type="button" className="ri-link-btn" onClick={() => addBullet(b.key)}>
                    <i className="bi bi-plus-lg" aria-hidden="true" /> Add a bullet point
                  </button>
                )}
              </article>
            ))}
          </section>
        </div>

        {/* REQ-RES-3: once there are bullet points, place them in a template */}
        {draft.some((b) => b.bullets.length > 0) && (
          <ResumeTemplatePicker
            template={template}
            onChange={pickTemplate}
            header={header}
            blocks={draft}
          />
        )}
      </main>

      <Footer />
    </div>
  );
};

export default ResumePage;
