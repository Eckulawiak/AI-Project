// The parts of the resume the AI never writes: contact details, education,
// certifications, notable achievements and custom sections. (Grouped skills are a separate feature still to come.) Typed once, saved with one button, and
// placed on every download as they are. None of it is sent to the AI.
import React, { useEffect, useRef, useState } from "react";
import {
  DETAILS_LIMITS as L,
  detailsSavedElsewhere,
  getDetails,
  saveDetails,
  type Certification,
  type DetailItem,
  type EducationEntry,
  type ResumeDetails,
  type ResumeHeader,
} from "../services/resumeApi";
import "./ResumeInputs.css";

interface Props {
  header: ResumeHeader | null;
  // the details as last loaded or saved, for the template preview
  onChange: (details: ResumeDetails) => void;
}

type Form = Omit<ResumeDetails, "updatedAt">;

const EMPTY_EDU: EducationEntry = {
  institution: "",
  location: "",
  degree: "",
  field: "",
  startDate: "",
  endDate: "",
  honors: "",
  coursework: "",
};
const EMPTY_CERT: Certification = { name: "", issuer: "", date: "", description: "" };
const EMPTY_ITEM: DetailItem = { title: "", date: "", description: "" };

const toForm = (d: ResumeDetails, header: ResumeHeader | null): Form => ({
  phone: d.phone,
  location: d.location,
  contactEmail: d.contactEmail,
  linkedinUrl: d.linkedinUrl,
  websiteUrl: d.websiteUrl,
  // never saved: start from the student's QU degree. Once saved, an empty
  // list stays empty, so removing every school sticks.
  education:
    d.education.length || d.updatedAt
    ? d.education
    : [{ ...EMPTY_EDU, institution: "Quinnipiac University", location: "Hamden, CT", field: header?.major ?? "" }],
  certifications: d.certifications,
  achievements: d.achievements ?? [],
  customSections: d.customSections ?? [],
});

const formKey = (f: Form) => JSON.stringify(f);

const ResumeDetailsForm: React.FC<Props> = ({ header, onChange }) => {
  const [form, setForm] = useState<Form | null>(null);
  const [savedKey, setSavedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  // the saved version the form started from, sent with each save
  const [version, setVersion] = useState<string | null>(null);
  // newer details saved in another tab or on another device
  const [conflict, setConflict] = useState<ResumeDetails | null>(null);
  // the form as it is now, for a save that finishes after more typing
  const latest = useRef<Form | null>(null);
  latest.current = form;

  // Load once the header is known, so the first education entry can start
  // from the student's major.
  const headerReady = header !== null;
  useEffect(() => {
    if (!headerReady || form) return;
    getDetails()
      .then((d) => {
        const f = toForm(d, header);
        setForm(f);
        setSavedKey(d.updatedAt ? formKey(f) : "");
        setVersion(d.updatedAt);
        onChange(d);
      })
      .catch((e: Error) => {
        setLoadError(e.message || "Couldn't load your resume details.");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerReady]);

  if (loadError)
    return (
      <section className="rp-panel rd-panel">
        <h2 className="card-title">Resume details</h2>
        <p className="ri-error">{loadError}</p>
      </section>
    );
  if (!form)
    return (
      <section className="rp-panel rd-panel">
        <h2 className="card-title">Resume details</h2>
        <p className="ri-hint">Loading your resume details…</p>
      </section>
    );

  const dirty = formKey(form) !== savedKey;
  const set = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setSavedNote(false);
  };
  const setAt = <K extends "education" | "certifications" | "achievements">(
    key: K,
    i: number,
    patch: Partial<Form[K][number]>,
  ) => set({ [key]: form[key].map((x, j) => (j === i ? { ...x, ...patch } : x)) } as Partial<Form>);
  const removeAt = (key: "education" | "certifications" | "achievements" | "customSections", i: number) =>
    set({ [key]: (form[key] as unknown[]).filter((_, j) => j !== i) } as Partial<Form>);
  // custom sections: their heading, and the items inside them
  const setSection = (i: number, fn: (s: Form["customSections"][number]) => Form["customSections"][number]) =>
    set({ customSections: form.customSections.map((s, j) => (j === i ? fn(s) : s)) });
  const setSectionItem = (i: number, k: number, patch: Partial<DetailItem>) =>
    setSection(i, (s) => ({ ...s, items: s.items.map((x, j) => (j === k ? { ...x, ...patch } : x)) }));

  // title, date and description: one line of achievements or a custom section
  const itemFields = (
    id: string,
    it: DetailItem,
    onPatch: (patch: Partial<DetailItem>) => void,
    titleLabel: string,
    titlePlaceholder: string,
    descriptionPlaceholder: string,
  ) => (
    <>
      <div className="ri-field-row rd-item-row">
        {input(`${id}-title`, titleLabel, it.title, (v) => onPatch({ title: v }), L.itemTitle, titlePlaceholder)}
        {input(`${id}-date`, "Date (optional)", it.date, (v) => onPatch({ date: v }), L.date, "e.g. Spring 2025")}
      </div>
      {input(`${id}-desc`, "Details (optional)", it.description, (v) => onPatch({ description: v }), L.itemDescription, descriptionPlaceholder)}
    </>
  );

  // What is saved now becomes the form's starting point. Typing done while
  // the save was running is kept, and still shows as unsaved.
  const applySaved = (saved: ResumeDetails, sent: Form | null) => {
    const f = toForm(saved, header);
    const typedSince = sent !== null && latest.current !== null && formKey(latest.current) !== formKey(sent);
    if (!typedSince) setForm(f);
    setSavedKey(formKey(f));
    setVersion(saved.updatedAt);
    onChange(saved);
  };

  const save = async () => {
    const sent = form;
    setSaving(true);
    setError("");
    try {
      const saved = await saveDetails(sent, version);
      applySaved(saved, sent);
      setSavedNote(true);
    } catch (e) {
      const newer = detailsSavedElsewhere(e);
      if (newer) setConflict(newer);
      else setError(e instanceof Error ? e.message : "Couldn't save your resume details.");
    } finally {
      setSaving(false);
    }
  };

  const input = (
    id: string,
    label: string,
    value: string,
    onValue: (v: string) => void,
    max: number,
    placeholder = "",
  ) => (
    <div>
      <label className="ri-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="ri-input"
        value={value}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => onValue(e.target.value)}
      />
    </div>
  );

  return (
    <section className="rp-panel rd-panel" aria-labelledby="rd-title">
      <div className="rd-head">
        <div>
          <h2 id="rd-title" className="card-title">
            Your info
          </h2>
          <p className="ri-hint">
            How employers reach you, where you study, and anything else you want listed. These go on
            your resume exactly as you type them and are never sent to the AI.
          </p>
        </div>
      </div>
      {error && (
        <p className="ri-error" role="alert">
          {error}
        </p>
      )}
      {conflict && (
        <div className="rp-conflict" role="alert">
          <p>
            <i className="bi bi-exclamation-triangle" aria-hidden="true" /> Your details were saved in
            another tab or on another device after you opened this page. Which version do you want to
            keep?
          </p>
          <div className="rp-conflict-btns">
            <button
              type="button"
              className="btn-export"
              onClick={() => {
                applySaved(conflict, null);
                setConflict(null);
              }}
            >
              Use the newer saved version
            </button>
            <button
              type="button"
              className="rp-text-btn"
              onClick={() => {
                // build on the newer save; the next Save replaces it
                setVersion(conflict.updatedAt);
                setConflict(null);
              }}
            >
              Keep what's on this page
            </button>
          </div>
        </div>
      )}

      <details className="rd-group" open>
        <summary>Contact</summary>
        <div className="ri-field-row">
          {input("rd-email", "Email", form.contactEmail, (v) => set({ contactEmail: v }), L.email, header?.email || "you@example.com")}
          {input("rd-phone", "Phone", form.phone, (v) => set({ phone: v }), L.phone, "e.g. 203.555.0100")}
          {input("rd-location", "City, state", form.location, (v) => set({ location: v }), L.location, "e.g. Hamden, CT")}
        </div>
        <div className="ri-field-row">
          {input("rd-linkedin", "LinkedIn", form.linkedinUrl, (v) => set({ linkedinUrl: v }), L.url, "linkedin.com/in/you")}
          {input("rd-website", "Website or portfolio", form.websiteUrl, (v) => set({ websiteUrl: v }), L.url, "yourname.com")}
        </div>
        <p className="ri-hint rd-note">Leave the email blank to use your QU email.</p>
      </details>

      <details className="rd-group" open={form.education.length > 0}>
        <summary>Education ({form.education.length})</summary>
        {form.education.map((e, i) => (
          <fieldset className="rd-item" key={i}>
            <legend className="sr-only">School {i + 1}</legend>
            <div className="ri-field-row">
              {input(`rd-edu-${i}-inst`, "School", e.institution, (v) => setAt("education", i, { institution: v }), L.institution, "e.g. Quinnipiac University")}
              {input(`rd-edu-${i}-loc`, "Location", e.location, (v) => setAt("education", i, { location: v }), L.location, "e.g. Hamden, CT")}
            </div>
            <div className="ri-field-row">
              {input(`rd-edu-${i}-deg`, "Degree", e.degree, (v) => setAt("education", i, { degree: v }), L.degree, "e.g. Bachelor of Science")}
              {input(`rd-edu-${i}-field`, "Major or field", e.field, (v) => setAt("education", i, { field: v }), L.field, "e.g. Nursing, Marketing, Psychology")}
            </div>
            <div className="ri-field-row">
              {input(`rd-edu-${i}-start`, "Start (optional)", e.startDate, (v) => setAt("education", i, { startDate: v }), L.date, "e.g. Aug 2022")}
              {input(`rd-edu-${i}-end`, "Graduation", e.endDate, (v) => setAt("education", i, { endDate: v }), L.date, "e.g. May 2026")}
              {/* GPA field would go here */}
            </div>
            {input(`rd-edu-${i}-honors`, "Honors (optional)", e.honors, (v) => setAt("education", i, { honors: v }), L.honors, "e.g. Dean's List: Fall 2023, Spring 2025")}
            {input(`rd-edu-${i}-courses`, "Relevant coursework (optional)", e.coursework, (v) => setAt("education", i, { coursework: v }), L.coursework, "e.g. Public Relations, Health Policy, Statistics")}
            <button type="button" className="ri-link-btn rd-remove" onClick={() => removeAt("education", i)}>
              <i className="bi bi-trash" aria-hidden="true" /> Remove this school
            </button>
          </fieldset>
        ))}
        {form.education.length < L.maxEducation && (
          <button type="button" className="ri-link-btn" onClick={() => set({ education: [...form.education, { ...EMPTY_EDU }] })}>
            <i className="bi bi-plus-lg" aria-hidden="true" /> Add a school or degree
          </button>
        )}
      </details>

      <details className="rd-group" open={form.certifications.length > 0}>
        <summary>Certifications ({form.certifications.length})</summary>
        {form.certifications.map((c, i) => (
          <fieldset className="rd-item" key={i}>
            <legend className="sr-only">Certification {i + 1}</legend>
            <div className="ri-field-row">
              {input(`rd-cert-${i}-name`, "Certification", c.name, (v) => setAt("certifications", i, { name: v }), L.certName, "e.g. CPR and First Aid")}
              {input(`rd-cert-${i}-issuer`, "Issued by (optional)", c.issuer, (v) => setAt("certifications", i, { issuer: v }), L.issuer, "e.g. American Red Cross")}
              {input(`rd-cert-${i}-date`, "Date (optional)", c.date, (v) => setAt("certifications", i, { date: v }), L.date, "e.g. March 2026")}
            </div>
            {input(`rd-cert-${i}-desc`, "What it covers (optional)", c.description, (v) => setAt("certifications", i, { description: v }), L.certDescription, "e.g. Adult, child and infant CPR")}
            <button type="button" className="ri-link-btn rd-remove" onClick={() => removeAt("certifications", i)}>
              <i className="bi bi-trash" aria-hidden="true" /> Remove this certification
            </button>
          </fieldset>
        ))}
        {form.certifications.length < L.maxCertifications && (
          <button type="button" className="ri-link-btn" onClick={() => set({ certifications: [...form.certifications, { ...EMPTY_CERT }] })}>
            <i className="bi bi-plus-lg" aria-hidden="true" /> Add a certification
          </button>
        )}
      </details>

      <details className="rd-group" open={form.achievements.length > 0}>
        <summary>Notable achievements ({form.achievements.length})</summary>
        <p className="ri-hint rd-note">
          Awards, honors, scholarships, publications, presentations: anything you're proud of.
        </p>
        {form.achievements.map((a, i) => (
          <fieldset className="rd-item" key={i}>
            <legend className="sr-only">Achievement {i + 1}</legend>
            {itemFields(
              `rd-ach-${i}`,
              a,
              (patch) => setAt("achievements", i, patch),
              "Achievement",
              "e.g. Presidential Scholarship, Best Poster Award",
              "e.g. Awarded to the top 5% of incoming students",
            )}
            <button type="button" className="ri-link-btn rd-remove" onClick={() => removeAt("achievements", i)}>
              <i className="bi bi-trash" aria-hidden="true" /> Remove this achievement
            </button>
          </fieldset>
        ))}
        {form.achievements.length < L.maxAchievements && (
          <button type="button" className="ri-link-btn" onClick={() => set({ achievements: [...form.achievements, { ...EMPTY_ITEM }] })}>
            <i className="bi bi-plus-lg" aria-hidden="true" /> Add an achievement
          </button>
        )}
      </details>

      <details className="rd-group" open={form.customSections.length > 0}>
        <summary>Other sections ({form.customSections.length})</summary>
        <p className="ri-hint rd-note">
          Anything else, under a heading you choose, like "Volunteer Work", "Languages" or "Clinical
          Rotations".
        </p>
        {form.customSections.map((sec, i) => (
          <fieldset className="rd-item" key={i}>
            <legend className="sr-only">Section {i + 1}</legend>
            {input(`rd-sec-${i}-heading`, "Section heading on your resume", sec.heading, (v) => setSection(i, (s) => ({ ...s, heading: v })), L.heading, "e.g. Volunteer Work")}
            {sec.items.map((it, k) => (
              <div className="rd-subitem" key={k}>
                {itemFields(
                  `rd-sec-${i}-${k}`,
                  it,
                  (patch) => setSectionItem(i, k, patch),
                  "Item",
                  "e.g. Connecticut Food Bank",
                  "e.g. Packed and delivered meals every other weekend",
                )}
                <button
                  type="button"
                  className="ri-link-btn rd-remove"
                  onClick={() => setSection(i, (s) => ({ ...s, items: s.items.filter((_, j) => j !== k) }))}
                >
                  <i className="bi bi-x-lg" aria-hidden="true" /> Remove this item
                </button>
              </div>
            ))}
            {sec.items.length < L.maxItems && (
              <button
                type="button"
                className="ri-link-btn"
                onClick={() => setSection(i, (s) => ({ ...s, items: [...s.items, { ...EMPTY_ITEM }] }))}
              >
                <i className="bi bi-plus-lg" aria-hidden="true" /> Add an item
              </button>
            )}
            <button type="button" className="ri-link-btn rd-remove" onClick={() => removeAt("customSections", i)}>
              <i className="bi bi-trash" aria-hidden="true" /> Remove this section
            </button>
          </fieldset>
        ))}
        {form.customSections.length < L.maxCustomSections && (
          <button
            type="button"
            className="ri-link-btn"
            onClick={() => set({ customSections: [...form.customSections, { heading: "", items: [{ ...EMPTY_ITEM }] }] })}
          >
            <i className="bi bi-plus-lg" aria-hidden="true" /> Add a section
          </button>
        )}
      </details>

      {/* Grouped skills (a separate feature) would go here */}

      <div className="rd-footer">
        <div className="rd-save">
          {savedNote && !dirty && (
            <span className="rp-save-status" role="status">
              <i className="bi bi-cloud-check" aria-hidden="true" /> Saved
            </span>
          )}
          <button
            type="button"
            className="btn-generate"
            onClick={() => void save()}
            disabled={!dirty || saving}
          >
            {saving ? "Saving…" : "Save details"}
          </button>
        </div>
      </div>
    </section>
  );
};

export default ResumeDetailsForm;
