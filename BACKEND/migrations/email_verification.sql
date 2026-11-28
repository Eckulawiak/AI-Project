-- =====================================================================
-- Career Services - email verification on sign-up
-- Independent of the other migrations. Safe to re-run.
--
-- New accounts get a 6-digit code emailed to their QU address (same
-- pattern as the forgot-password reset_code columns) and can't sign in
-- until they enter it.
--
-- email_verified defaults to TRUE so every existing account, and any
-- account made outside the sign-up form (seeds, admin scripts), keeps
-- working. Only POST /api/auth/register inserts FALSE.
--
-- Run this BEFORE deploying the backend that uses it: sign-up writes
-- these columns. (Login keeps working either way.)
-- =====================================================================

alter table student
  add column if not exists email_verified boolean not null default true,
  add column if not exists verification_code text,
  add column if not exists verification_code_expiry timestamptz;

alter table faculty_admin
  add column if not exists email_verified boolean not null default true,
  add column if not exists verification_code text,
  add column if not exists verification_code_expiry timestamptz;

-- make the API see the new columns right away
notify pgrst, 'reload schema';
