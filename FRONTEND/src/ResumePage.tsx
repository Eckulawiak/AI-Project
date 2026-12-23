// Resume page: pick classes, projects and research, generate bullet points
// one block per course, project or research (REQ-RES-2), regenerate any single block
// (REQ-RES-5), edit bullets inline and save the draft (REQ-RES-4), then
// review it and download it as PDF or Word (REQ-SAFE-3, REQ-RES-6).
// Edits save on their own (REQ-RES-7): a couple of seconds after the last
// change, when the tab is hidden and as the page closes. Until the server
// has them they're also kept on this device and restored on the next visit,
// so closing the browser or an expired login loses nothing.
// Each bullet has an Export button; Regenerate on a section opens a pop-up
// where the student can say how to rewrite it. Once there are bullet points
// the student picks one of two templates to place them into (REQ-RES-3).
// Grades and personal identifiers are stripped on the server (REQ-RES-8).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "./Navbar";
import Footer from "./footer";
import ResumeEntries from "./components/ResumeEntries";
import CareerGoalsInput from "./components/CareerGoalsInput";
import BulletBlock from "./components/BulletBlock";
import RegeneratePrompt from "./components/RegeneratePrompt";
import ResumeTemplatePicker from "./components/ResumeTemplatePicker";
import ResumeDetailsForm from "./components/ResumeDetailsForm";
import { TEMPLATES } from "./career/resumeTemplates";
import { apiClient } from "./services/apiClient";
import type { StudentProject } from "./services/projectsApi";
import {
  downloadResume,
  generateBlocks,
  getDraft,
  getResumeOptions,
  saveDraft,
  saveDraftOnExit,
  savedElsewhere,
  setReviewed,
  type BlockKind,
  type ExportFormat,
  type ResumeDraft,
  type DraftBlock,
  type GeneratedBlock,
  type ResumeDetails,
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
}
interface UiBlock {
  key: string;
  kind: BlockKind;
  refId: number;
  heading: string;
  bullets: UiBullet[];
  status: BlockStatus;
  error?: string;
  // what the student last asked for when regenerating it, reused by Retry
  instructions?: string;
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
  experience: "Work experience",
  activity: "Activity",
};
type EntryKind = Exclude<BlockKind, "course">;
const ENTRY_KINDS: EntryKind[] = ["project", "research", "experience", "activity"];
const NO_IDS = () => ({
  project: new Set<number>(),
  research: new Set<number>(),
  experience: new Set<number>(),
  activity: new Set<number>(),
});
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

const STEPS = ["Your info", "What to include", "Edit bullet points", "Template & download"];

const PICK_TITLE: Record<EntryKind, string> = {
  project: "Projects",
  research: "Research",
  experience: "Work experience",
  activity: "Activities & leadership",
};

// The four steps across the top; any step can be opened from here.
const StepNav: React.FC<{ step: number; onStep: (n: number) => void; canDownload: boolean }> = ({
  step,
  onStep,
  canDownload,
}) => (
  <nav className="rp-steps" aria-label="Resume builder steps">
    <ol>
      {STEPS.map((label, i) => (
        <li key={label}>
          <button
            type="button"
            className={`rp-step${i === step ? " current" : ""}${i < step ? " done" : ""}`}
            aria-current={i === step ? "step" : undefined}
            disabled={i === 3 && !canDownload}
            onClick={() => onStep(i)}
          >
            <span className="rp-step-num" aria-hidden="true">
              {i < step ? <i className="bi bi-check-lg" /> : i + 1}
            </span>
            <span className="rp-step-label">{label}</span>
          </button>
        </li>
      ))}
    </ol>
  </nav>
);

const StepFooter: React.FC<{ onBack?: () => void; onNext?: () => void; nextLabel?: string }> = ({
  onBack,
  onNext,
  nextLabel,
}) => (
  <div className="rp-step-footer">
    {onBack ? (
      <button type="button" className="btn-export" onClick={onBack}>
        <i className="bi bi-arrow-left" aria-hidden="true" /> Back
      </button>
    ) : (
      <span />
    )}
    {onNext && nextLabel && (
      <button type="button" className="btn-generate" onClick={onNext}>
        {nextLabel} <i className="bi bi-arrow-right" aria-hidden="true" />
      </button>
    )}
  </div>
);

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
  // picked projects, research, jobs and activities, by kind
  const [entryIds, setEntryIds] = useState<Record<EntryKind, Set<number>>>(NO_IDS);
  // the student's saved entries, by block key ("experience:4"), for
  // headings and the preview's dates and employers
  const [savedEntries, setSavedEntries] = useState<Record<string, StudentProject>>({});
  const [details, setDetails] = useState<ResumeDetails | null>(null);
  // which step of the builder is showing; a returning student with a saved
  // resume starts on Edit
  const [step, setStep] = useState(0);
  const stepChosen = useRef(false);
  const goTo = (n: number) => {
    stepChosen.current = true;
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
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
  // the section whose Regenerate pop-up is open
  const [promptFor, setPromptFor] = useState<string | null>(null);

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
        if (!stepChosen.current && (restore ?? draft.blocks).length > 0) setStep(2);
      })
      .catch((e) => setSaveError(`Couldn't load your saved resume. ${errorText(e)}`));
  }, []);

  const updateIds = (kind: EntryKind, fn: (s: Set<number>) => Set<number>) =>
    setEntryIds((all) => ({ ...all, [kind]: fn(all[kind]) }));
  // a kind's saved entries loaded or changed
  const entriesLoaded = useCallback((kind: EntryKind, rows: StudentProject[]) => {
    setSavedEntries((all) => {
      const next = Object.fromEntries(
        Object.entries(all).filter(([k]) => !k.startsWith(`${kind}:`)),
      );
      for (const r of rows) next[keyOf(kind, r.id)] = r;
      return next;
    });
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
  const newIds = (kind: EntryKind) =>
    [...entryIds[kind]].filter((id) => !inResume.has(keyOf(kind, id)));
  const newCount =
    newCourseIds.length + ENTRY_KINDS.reduce((n, k) => n + newIds(k).length, 0);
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
      : (savedEntries[keyOf(kind, id)]?.title ?? KIND_LABEL[kind]);

  // --- generate new sections (REQ-RES-2) ---
  const generateNew = async () => {
    if (newCount === 0) return;
    goTo(2);
    const pending: UiBlock[] = [
      ...newCourseIds.map((id) => ({ kind: "course" as BlockKind, id })),
      ...ENTRY_KINDS.flatMap((kind) => newIds(kind).map((id) => ({ kind: kind as BlockKind, id }))),
    ].map(({ kind, id }) => ({
      key: keyOf(kind, id),
      kind,
      refId: id,
      heading: headingFor(kind, id),
      bullets: [],
      status: "loading" as const,
    }));
    setBlocks((bs) => [...bs, ...pending]);

    try {
      const { blocks: made } = await generateBlocks({
        courseIds: newCourseIds,
        projectIds: newIds("project"),
        researchIds: newIds("research"),
        experienceIds: newIds("experience"),
        activityIds: newIds("activity"),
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
  // instructions: how the student wants it written, from the pop-up
  const regenerate = async (key: string, instructions = "") => {
    const target = blocks.find((b) => b.key === key);
    if (!target) return;
    setBlocks((bs) =>
      bs.map((b) =>
        b.key === key ? { ...b, status: "loading", error: undefined, instructions } : b,
      ),
    );
    try {
      const { blocks: made } = await generateBlocks({
        courseIds: target.kind === "course" ? [target.refId] : [],
        projectIds: target.kind === "project" ? [target.refId] : [],
        researchIds: target.kind === "research" ? [target.refId] : [],
        experienceIds: target.kind === "experience" ? [target.refId] : [],
        activityIds: target.kind === "activity" ? [target.refId] : [],
        careerGoals: careerGoals(),
        ...(instructions ? { instructions } : {}),
      });
      const g = made.find((x) => x.key === key);
      setBlocks((bs) =>
        bs.map((b) => {
          if (b.key !== key) return b;
          if (!g) return { ...b, status: "error", error: "Couldn't generate bullet points. Try again." };
          // A failed regenerate keeps the bullets the student already had.
          if (g.error) return { ...b, status: b.bullets.length ? "ready" : "error", error: g.error };
          return { ...fromServer(g, b.heading), instructions };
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
          <div className="rp-save" hidden={step !== 2}>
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

        <StepNav step={step} onStep={goTo} canDownload={savedBullets > 0 || blocks.length > 0} />

        {/* ---------------- step 1: your info ---------------- */}
        <div hidden={step !== 0}>
          <ResumeDetailsForm header={header} onChange={setDetails} />
          <StepFooter onNext={() => goTo(1)} nextLabel="Next: add your experience" />
        </div>

        {/* ---------------- step 2: what to include ---------------- */}
        <div hidden={step !== 1}>
          <section className="rp-panel rp-step-panel" aria-labelledby="rp-include-title">
            <h2 id="rp-include-title" className="card-title">
              What should your resume talk about?
            </h2>
            <p className="ri-hint">
              Open a section to add or pick items. The AI writes bullet points for each one you pick.
            </p>

            <details className="rp-pick">
              <summary>
                <span className="rp-pick-title">Classes</span>
                <span className="rp-pick-count">
                  {newCourseIds.length > 0 ? `${newCourseIds.length} picked` : ""}
                </span>
              </summary>
              <div className="card-row">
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
            </details>

            {ENTRY_KINDS.map((kind) => (
              <details className="rp-pick" key={kind}>
                <summary>
                  <span className="rp-pick-title">{PICK_TITLE[kind]}</span>
                  <span className="rp-pick-count">
                    {newIds(kind).length > 0 ? `${newIds(kind).length} picked` : ""}
                  </span>
                </summary>
                <ResumeEntries
                  kind={kind}
                  hideHeading
                  selectedIds={entryIds[kind]}
                  onToggle={(id) => updateIds(kind, (s) => toggleIn(s, id))}
                  onAdded={(id) => updateIds(kind, (s) => new Set(s).add(id))}
                  onDeleted={(id) => updateIds(kind, (s) => without(s, id))}
                  onLoaded={(rows) => entriesLoaded(kind, rows)}
                />
              </details>
            ))}

            <details className="rp-pick">
              <summary>
                <span className="rp-pick-title">Career goal</span>
                <span className="rp-pick-count">{careerGoals().length > 0 ? careerGoals()[0] : "Optional"}</span>
              </summary>
              <CareerGoalsInput goals={goals} onChange={setGoals} />
            </details>

            <button
              type="button"
              className="btn-generate rp-generate"
              onClick={generateNew}
              disabled={newCount === 0 || anyLoading}
            >
              <i className="bi bi-stars" aria-hidden="true" />{" "}
              {newCount === 0
                ? "Pick something to add"
                : `Write bullet points for ${newCount} ${newCount === 1 ? "item" : "items"}`}
            </button>
            <p className="ri-hint rp-privacy">
              <i className="bi bi-shield-lock" aria-hidden="true" /> Only your classes' skills,
              what you wrote about your projects, research, jobs and activities, and your goals are sent
              to the AI. Grades and personal details never are.
            </p>
          </section>
          <StepFooter
            onBack={() => goTo(0)}
            onNext={() => goTo(2)}
            nextLabel={blocks.length > 0 ? "Next: edit your bullet points" : undefined}
          />
        </div>

        {/* ---------------- step 3: edit bullet points ---------------- */}
        <div hidden={step !== 2}>
          <section className="rp-panel rp-step-panel rp-resume" aria-labelledby="rp-resume-title">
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

            {blocks.length === 0 && (
              <p className="placeholder-text rp-empty">
                Nothing here yet.{" "}
                <button type="button" className="rp-inline-link" onClick={() => goTo(1)}>
                  Pick what to include
                </button>{" "}
                and click <strong>Write bullet points</strong>. Each class, project, job or activity
                gets its own section that you can edit or regenerate.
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
                      title="Write new bullet points for this section only. You can say how you want them written."
                      onClick={() => setPromptFor(b.key)}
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
                    <button
                      type="button"
                      className="rp-text-btn"
                      onClick={() => regenerate(b.key, b.instructions)}
                    >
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
                        onChange={(text) => editBullet(b.key, x.id, text)}
                        onExport={() => exportBullet(x.text)}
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
          <StepFooter
            onBack={() => goTo(1)}
            onNext={() => goTo(3)}
            nextLabel={draft.some((b) => b.bullets.length > 0) ? "Next: pick a template and download" : undefined}
          />
        </div>

        {/* ---------------- step 4: template and download ---------------- */}
        <div hidden={step !== 3}>
        {/* REQ-RES-3: once there are bullet points, place them in a template */}
        {draft.some((b) => b.bullets.length > 0) && (
          <ResumeTemplatePicker
            template={template}
            onChange={pickTemplate}
            header={header}
            blocks={draft}
            details={details}
            entries={savedEntries}
          />
        )}

        {/* REQ-SAFE-3, REQ-RES-6: review and download, after picking a template */}
        {(blocks.length > 0 || savedBullets > 0) && (
          <section className="rp-panel rp-export-panel">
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
          </section>
        )}
        {!draft.some((b) => b.bullets.length > 0) && savedBullets === 0 && (
          <section className="rp-panel rp-step-panel">
            <p className="placeholder-text rp-empty">
              Write some bullet points first, then come back here to pick a template and download.
            </p>
          </section>
        )}
        <StepFooter onBack={() => goTo(2)} />
        </div>
      </main>

      {promptFor &&
        (() => {
          const b = blocks.find((x) => x.key === promptFor);
          if (!b) return null;
          return (
            <RegeneratePrompt
              section={b.heading}
              initial={b.instructions ?? ""}
              onClose={() => setPromptFor(null)}
              onRegenerate={(instructions) => {
                setPromptFor(null);
                void regenerate(b.key, instructions);
              }}
            />
          );
        })()}

      <Footer />
    </div>
  );
};

export default ResumePage;
