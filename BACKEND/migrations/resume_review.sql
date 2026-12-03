-- =====================================================================
-- Career Services - resume review before export (REQ-RES-6, REQ-SAFE-3)
-- Run after resume_drafts.sql. Safe to re-run; never deletes anything.
--
-- A student must confirm they've reviewed their saved resume before it
-- can be downloaded as PDF or Word. reviewed_at records when; saving a
-- change to the resume clears it, so new or regenerated AI content is
-- always reviewed again before export.
-- =====================================================================

alter table resume_drafts
  add column if not exists reviewed_at timestamptz;

-- make the API see the new column right away
notify pgrst, 'reload schema';
