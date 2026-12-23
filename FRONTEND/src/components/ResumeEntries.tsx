// Saved projects, research, work experience or activities on the Resume
// page (REQ-RES-1). Students add an entry once, then click it to include
// it when generating.
import React, { useEffect, useState } from "react";
import {
  PROJECT_LIMITS,
  createProject,
  deleteProject,
  getProjects,
  updateProject,
  type ProjectInput,
  type StudentProject,
} from "../services/projectsApi";
import {
  createResearch,
  deleteResearch,
  getResearch,
  updateResearch,
} from "../services/researchApi";
import { activitiesApi, experienceApi } from "../services/experienceApi";
import "./ResumeInputs.css";

export type EntryKind = "project" | "research" | "experience" | "activity";

interface Props {
  kind: EntryKind;
  selectedIds: Set<number>;
  onToggle: (id: number) => void;
  onAdded: (id: number) => void;
  onDeleted: (id: number) => void;
  // the saved entries, whenever they load or change
  onLoaded?: (rows: StudentProject[]) => void;
  // leave out the heading, when a surrounding section already shows it
  hideHeading?: boolean;
}

// Everything that differs between the Projects and Research sections.
const CONFIG = {
  project: {
    noun: "project",
    plural: "projects",
    heading: "Your Projects:",
    hint: "Class, club, personal or work projects. Click a project to include it.",
    titleLabel: "Title",
    titlePlaceholder: "e.g. Campus dining menu app",
    organizationLabel: "Organization or class",
    organizationPlaceholder: "e.g. a class, club, client or company",
    descriptionLabel: "What did you do?",
    descriptionPlaceholder: "A sentence or two about what you built and your role.",
    resultsPlaceholder: "e.g. Used by 300 students in its first month; won 2nd place at QU Hacks",
    skillsLabel: "Tools and skills used",
    skillsPlaceholder: "e.g. Canva, Excel, Teamwork",
    api: {
      list: getProjects,
      create: createProject,
      update: updateProject,
      remove: deleteProject,
    },
  },
  research: {
    noun: "research",
    plural: "research",
    heading: "Your Research:",
    hint: "Independent study, lab work, a thesis or faculty-led research. Click one to include it.",
    titleLabel: "Title",
    titlePlaceholder: "e.g. Sleep and study habits of first-year students",
    organizationLabel: "Lab, department or advisor",
    organizationPlaceholder: "e.g. Psychology Dept., with Prof. Lee",
    descriptionLabel: "What did you research?",
    descriptionPlaceholder: "Your question, your role and the methods you used.",
    resultsPlaceholder: "e.g. Found a 20% drop in GPA with under 6 hours of sleep; presented a poster",
    skillsLabel: "Methods, tools and skills used",
    skillsPlaceholder: "e.g. Survey design, R, Literature review",
    api: {
      list: getResearch,
      create: createResearch,
      update: updateResearch,
      remove: deleteResearch,
    },
  },
  experience: {
    noun: "job",
    plural: "jobs",
    heading: "Your Work Experience:",
    hint: "Jobs, internships, co-ops and part-time work. Click one to include it.",
    titleLabel: "Job title",
    titlePlaceholder: "e.g. Marketing Intern, Patient Care Tech, Server",
    organizationLabel: "Employer",
    organizationPlaceholder: "e.g. Hartford HealthCare",
    descriptionLabel: "What did you do?",
    descriptionPlaceholder: "Your main duties and what you worked on.",
    resultsPlaceholder: "e.g. Trained 5 new hires; raised event turnout 30%",
    skillsLabel: "Tools and skills used",
    skillsPlaceholder: "e.g. Customer service, Excel, Patient care",
    api: experienceApi,
  },
  activity: {
    noun: "activity",
    plural: "activities",
    heading: "Your Activities & Leadership:",
    hint: "Clubs, sports, Greek life, student government and volunteer roles. Click one to include it.",
    titleLabel: "Organization",
    titlePlaceholder: "e.g. Student Government Association",
    organizationLabel: "Your role or position",
    organizationPlaceholder: "e.g. Treasurer",
    descriptionLabel: "What did you do?",
    descriptionPlaceholder: "Your responsibilities and anything you led or organized.",
    resultsPlaceholder: "e.g. Grew membership from 20 to 45; managed a $15,000 budget",
    skillsLabel: "Skills used",
    skillsPlaceholder: "e.g. Budgeting, Leadership, Event planning",
    api: activitiesApi,
  },
} satisfies Record<
  EntryKind,
  {
    noun: string;
    plural: string;
    heading: string;
    hint: string;
    titleLabel: string;
    titlePlaceholder: string;
    organizationLabel: string;
    organizationPlaceholder: string;
    descriptionLabel: string;
    descriptionPlaceholder: string;
    resultsPlaceholder: string;
    skillsLabel: string;
    skillsPlaceholder: string;
    api: {
      list: () => Promise<StudentProject[]>;
      create: (body: ProjectInput) => Promise<StudentProject>;
      update: (id: number, body: ProjectInput) => Promise<StudentProject>;
      remove: (id: number) => Promise<void>;
    };
  }
>;

type Draft = {
  title: string;
  organization: string;
  location: string;
  startDate: string;
  endDate: string;
  description: string;
  results: string;
  skills: string;
};
const EMPTY: Draft = {
  title: "",
  organization: "",
  location: "",
  startDate: "",
  endDate: "",
  description: "",
  results: "",
  skills: "",
};

// "Fall 2025 – Present", for the entry cards
const dates = (p: StudentProject) =>
  p.startDate && p.endDate ? `${p.startDate} – ${p.endDate}` : p.startDate || p.endDate || "";

// Comma-separated skills, without blanks or case-insensitive repeats.
const splitSkills = (text: string) => {
  const seen = new Set<string>();
  return text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => {
      const key = s.toLowerCase();
      if (!s || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const ResumeEntries: React.FC<Props> = ({
  kind,
  selectedIds,
  onToggle,
  onAdded,
  onDeleted,
  onLoaded,
  hideHeading = false,
}) => {
  const cfg = CONFIG[kind];
  const { api } = cfg;
  const [projects, setProjects] = useState<StudentProject[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // null: form closed; "new": adding; a number: editing that project
  const [editing, setEditing] = useState<"new" | number | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // tell the page whenever the list changes
  useEffect(() => {
    if (projects && onLoaded) onLoaded(projects);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  useEffect(() => {
    api
      .list()
      .then((rows) => setProjects(Array.isArray(rows) ? rows : []))
      .catch((e: Error) => {
        setProjects([]);
        setLoadError(e.message || `Couldn't load your ${cfg.plural}.`);
      });
  }, [api, cfg.plural]);

  const openForm = (project?: StudentProject) => {
    setEditing(project ? project.id : "new");
    setDraft(
      project
        ? {
            title: project.title,
            organization: project.organization ?? "",
            location: project.location ?? "",
            startDate: project.startDate ?? "",
            endDate: project.endDate ?? "",
            description: project.description ?? "",
            results: project.results ?? "",
            skills: project.skills.join(", "),
          }
        : EMPTY,
    );
    setFormError(null);
  };

  const closeForm = () => {
    setEditing(null);
    setDraft(EMPTY);
    setFormError(null);
  };

  const addNoun =
    kind === "research"
      ? "research"
      : kind === "experience"
        ? "a job"
        : kind === "activity"
          ? "an activity"
          : "a project";
  const skillList = splitSkills(draft.skills);
  const draftError = !draft.title.trim()
    ? `Give your ${cfg.noun} a title.`
    : skillList.length > PROJECT_LIMITS.maxSkills
      ? `List up to ${PROJECT_LIMITS.maxSkills} skills.`
      : skillList.some((s) => s.length > PROJECT_LIMITS.skill)
        ? `Keep each skill under ${PROJECT_LIMITS.skill} characters.`
        : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draftError) return setFormError(draftError);
    const body = {
      title: draft.title.trim(),
      organization: draft.organization.trim() || null,
      location: draft.location.trim() || null,
      startDate: draft.startDate.trim() || null,
      endDate: draft.endDate.trim() || null,
      description: draft.description.trim() || null,
      results: draft.results.trim() || null,
      skills: skillList,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editing === "new") {
        const created = await api.create(body);
        setProjects((prev) => [...(prev ?? []), created]);
        onAdded(created.id);
      } else if (editing != null) {
        const updated = await api.update(editing, body);
        setProjects((prev) => (prev ?? []).map((p) => (p.id === updated.id ? updated : p)));
      }
      closeForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : `Couldn't save your ${cfg.noun}.`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (project: StudentProject) => {
    if (!window.confirm(`Delete "${project.title}"? This can't be undone.`)) return;
    try {
      await api.remove(project.id);
      setProjects((prev) => (prev ?? []).filter((p) => p.id !== project.id));
      onDeleted(project.id);
      if (editing === project.id) closeForm();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : `Couldn't delete your ${cfg.noun}.`);
    }
  };

  return (
    <div className="card-row">
      {!hideHeading && <span className="field-label">{cfg.heading}</span>}
      <p className="ri-hint">{cfg.hint}</p>

      {projects === null ? (
        <p className="ri-hint">Loading your {cfg.plural}...</p>
      ) : (
        <div className="class-grid">
          {projects.map((p) => {
            const selected = selectedIds.has(p.id);
            return (
              <div
                key={p.id}
                className={`class-option-box ri-project${selected ? " selected" : ""}`}
              >
                <button
                  type="button"
                  className="ri-project-toggle"
                  aria-pressed={selected}
                  onClick={() => onToggle(p.id)}
                >
                  <span className="class-option-code ri-project-title">{p.title}</span>
                  {(p.organization || dates(p)) && (
                    <span className="class-option-name">
                      {[p.organization, dates(p)].filter(Boolean).join(" · ")}
                    </span>
                  )}
                  {p.skills.length > 0 && (
                    <span className="class-option-name">{p.skills.join(" · ")}</span>
                  )}
                </button>
                <span className="ri-project-actions">
                  <button
                    type="button"
                    className="ri-icon-btn"
                    aria-label={`Edit ${p.title}`}
                    onClick={() => openForm(p)}
                  >
                    <i className="bi bi-pencil" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ri-icon-btn"
                    aria-label={`Delete ${p.title}`}
                    onClick={() => remove(p)}
                  >
                    <i className="bi bi-trash" aria-hidden="true" />
                  </button>
                </span>
              </div>
            );
          })}

          {editing === null && (
            <button type="button" className="ri-add-box" onClick={() => openForm()}>
              <i className="bi bi-plus-lg" aria-hidden="true" /> Add {addNoun}
            </button>
          )}
        </div>
      )}

      {loadError && <p className="ri-error">{loadError}</p>}

      {editing !== null && (
        <form className="ri-form" onSubmit={save} noValidate>
          <h3 className="ri-form-title">
            {editing === "new" ? `Add ${addNoun}` : `Edit ${cfg.noun}`}
          </h3>

          <label className="ri-label" htmlFor={`${kind}-title`}>
            {cfg.titleLabel}
          </label>
          <input
            id={`${kind}-title`}
            className="ri-input"
            value={draft.title}
            maxLength={PROJECT_LIMITS.title}
            placeholder={cfg.titlePlaceholder}
            autoFocus
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />

          <label className="ri-label" htmlFor={`${kind}-organization`}>
            {cfg.organizationLabel} <span className="ri-optional">(optional)</span>
          </label>
          <input
            id={`${kind}-organization`}
            className="ri-input"
            value={draft.organization}
            maxLength={PROJECT_LIMITS.organization}
            placeholder={cfg.organizationPlaceholder}
            onChange={(e) => setDraft({ ...draft, organization: e.target.value })}
          />

          <div className="ri-field-row">
            <div>
              <label className="ri-label" htmlFor={`${kind}-start`}>
                Start <span className="ri-optional">(optional)</span>
              </label>
              <input
                id={`${kind}-start`}
                className="ri-input"
                value={draft.startDate}
                maxLength={PROJECT_LIMITS.date}
                placeholder="e.g. Fall 2025"
                onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
              />
            </div>
            <div>
              <label className="ri-label" htmlFor={`${kind}-end`}>
                End <span className="ri-optional">(optional)</span>
              </label>
              <input
                id={`${kind}-end`}
                className="ri-input"
                value={draft.endDate}
                maxLength={PROJECT_LIMITS.date}
                placeholder="e.g. Present"
                onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
              />
            </div>
            <div>
              <label className="ri-label" htmlFor={`${kind}-location`}>
                Location <span className="ri-optional">(optional)</span>
              </label>
              <input
                id={`${kind}-location`}
                className="ri-input"
                value={draft.location}
                maxLength={PROJECT_LIMITS.location}
                placeholder="e.g. Hamden, CT"
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
              />
            </div>
          </div>

          <label className="ri-label" htmlFor={`${kind}-description`}>
            {cfg.descriptionLabel} <span className="ri-optional">(optional)</span>
          </label>
          <textarea
            id={`${kind}-description`}
            className="ri-input ri-textarea"
            value={draft.description}
            maxLength={PROJECT_LIMITS.description}
            rows={3}
            placeholder={cfg.descriptionPlaceholder}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
          <span className="ri-count">
            {draft.description.length}/{PROJECT_LIMITS.description}
          </span>

          <label className="ri-label" htmlFor={`${kind}-results`}>
            Results <span className="ri-optional">(optional)</span>
          </label>
          <textarea
            id={`${kind}-results`}
            className="ri-input ri-textarea"
            value={draft.results}
            maxLength={PROJECT_LIMITS.results}
            rows={2}
            placeholder={cfg.resultsPlaceholder}
            onChange={(e) => setDraft({ ...draft, results: e.target.value })}
          />
          <span className="ri-count">
            {draft.results.length}/{PROJECT_LIMITS.results}
          </span>

          <label className="ri-label" htmlFor={`${kind}-skills`}>
            {cfg.skillsLabel} <span className="ri-optional">(comma separated)</span>
          </label>
          <input
            id={`${kind}-skills`}
            className="ri-input"
            value={draft.skills}
            placeholder={cfg.skillsPlaceholder}
            onChange={(e) => setDraft({ ...draft, skills: e.target.value })}
          />

          {formError && <p className="ri-error">{formError}</p>}

          <div className="ri-form-actions">
            <button type="button" className="btn-export" onClick={closeForm} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-generate ri-save" disabled={saving}>
              {saving ? "Saving..." : editing === "new" ? `Add ${cfg.noun}` : "Save changes"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default ResumeEntries;
