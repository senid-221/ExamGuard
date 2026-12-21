-- ExamGuard consolidated PostgreSQL database setup
-- Generated from database/schema.sql and migrations 002-009 in order.
-- Intended for a NEW/EMPTY database only. Do not rerun over an existing migrated database.


-- ============================================================
-- SOURCE: database/schema.sql
-- ============================================================
-- ExamGuard multi-tenant PostgreSQL foundation
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE institution_status AS ENUM ('pending','active','suspended');
CREATE TYPE user_role AS ENUM ('platform_admin','institution_admin','teacher','student');
CREATE TYPE exam_status AS ENUM ('draft','scheduled','published','in_progress','completed','archived');
CREATE TABLE institutions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
 status institution_status NOT NULL DEFAULT 'pending', contact_email TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID REFERENCES institutions(id) ON DELETE RESTRICT,
 email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, role user_role NOT NULL, password_hash TEXT,
 is_active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK ((role='platform_admin' AND institution_id IS NULL) OR (role<>'platform_admin' AND institution_id IS NOT NULL))
);
CREATE INDEX users_institution_idx ON users(institution_id);
CREATE TABLE subjects (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 name TEXT NOT NULL, code TEXT, UNIQUE(institution_id,code)
);
CREATE TABLE question_banks (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, created_by UUID REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE questions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 bank_id UUID NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
 question_type TEXT NOT NULL CHECK(question_type IN ('single_choice','multiple_choice','true_false','short_answer','essay')),
 prompt TEXT NOT NULL, options JSONB NOT NULL DEFAULT '[]'::jsonb, answer_key JSONB,
 points NUMERIC(8,2) NOT NULL DEFAULT 1 CHECK(points>=0)
);
CREATE TABLE examinations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, instructions TEXT,
 status exam_status NOT NULL DEFAULT 'draft', starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
 duration_minutes INTEGER NOT NULL CHECK(duration_minutes>0), total_points NUMERIC(10,2) NOT NULL DEFAULT 0, created_by UUID REFERENCES users(id) ON DELETE SET NULL,
 CHECK(ends_at IS NULL OR starts_at IS NULL OR ends_at>starts_at)
);
CREATE TABLE exam_questions (
 exam_id UUID NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
 question_id UUID NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
 position INTEGER NOT NULL, points_override NUMERIC(8,2), PRIMARY KEY(exam_id,question_id), UNIQUE(exam_id,position)
);
CREATE TABLE exam_attempts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 exam_id UUID NOT NULL REFERENCES examinations(id) ON DELETE CASCADE, student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','submitted','auto_submitted','graded','voided')),
 started_at TIMESTAMPTZ NOT NULL DEFAULT now(), submitted_at TIMESTAMPTZ, score NUMERIC(10,2), UNIQUE(exam_id,student_id)
);
CREATE TABLE attempt_answers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
 question_id UUID NOT NULL REFERENCES questions(id) ON DELETE RESTRICT, answer JSONB NOT NULL,
 saved_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(attempt_id,question_id)
);
CREATE TABLE audit_events (
 id BIGSERIAL PRIMARY KEY, institution_id UUID REFERENCES institutions(id) ON DELETE CASCADE,
 actor_id UUID REFERENCES users(id) ON DELETE SET NULL, event_type TEXT NOT NULL, target_type TEXT, target_id UUID,
 metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Production release must add tenant-aware authorization and PostgreSQL RLS policies.


-- ============================================================
-- SOURCE: database/migrations/002_tenant_row_level_security.sql
-- ============================================================
-- Apply after the initial schema. The application DB role must not own these tables
-- and must not have BYPASSRLS. Each tenant-scoped request must use withTenant().
CREATE OR REPLACE FUNCTION app_current_institution_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.institution_id', true), '')::uuid
$$;

ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects FORCE ROW LEVEL SECURITY;
CREATE POLICY subjects_tenant_isolation ON subjects
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_tenant_isolation ON users
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_banks FORCE ROW LEVEL SECURITY;
CREATE POLICY question_banks_tenant_isolation ON question_banks
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions FORCE ROW LEVEL SECURITY;
CREATE POLICY questions_tenant_isolation ON questions
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE examinations FORCE ROW LEVEL SECURITY;
CREATE POLICY examinations_tenant_isolation ON examinations
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_attempts_tenant_isolation ON exam_attempts
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_events_tenant_isolation ON audit_events
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());

ALTER TABLE exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_questions FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_questions_tenant_isolation ON exam_questions
  USING (EXISTS (
    SELECT 1 FROM examinations e
    WHERE e.id = exam_questions.exam_id
      AND e.institution_id = app_current_institution_id()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM examinations e
    WHERE e.id = exam_questions.exam_id
      AND e.institution_id = app_current_institution_id()
  ));

ALTER TABLE attempt_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE attempt_answers FORCE ROW LEVEL SECURITY;
CREATE POLICY attempt_answers_tenant_isolation ON attempt_answers
  USING (EXISTS (
    SELECT 1 FROM exam_attempts a
    WHERE a.id = attempt_answers.attempt_id
      AND a.institution_id = app_current_institution_id()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM exam_attempts a
    WHERE a.id = attempt_answers.attempt_id
      AND a.institution_id = app_current_institution_id()
  ));

-- Institutions are isolated by their own primary key.
ALTER TABLE institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE institutions FORCE ROW LEVEL SECURITY;
CREATE POLICY institutions_tenant_isolation ON institutions
  USING (id = app_current_institution_id())
  WITH CHECK (id = app_current_institution_id());

-- IMPORTANT: platform-wide administration requires a separately reviewed privileged
-- service/connection and explicit audit logging. Never set tenant IDs from client input.

-- Authentication needs a narrowly scoped cross-tenant email lookup. Run this migration
-- with a database administrator. The runtime login role receives EXECUTE only.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'examguard_auth_owner') THEN
    CREATE ROLE examguard_auth_owner NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'examguard_app') THEN
    CREATE ROLE examguard_app NOLOGIN;
  END IF;
END $$;
GRANT SELECT (id, email, full_name, role, institution_id, password_hash, is_active)
  ON users TO examguard_auth_owner;
CREATE OR REPLACE FUNCTION examguard_auth_user_by_email(input_email text)
RETURNS TABLE (
  id uuid, email text, full_name text, role user_role,
  institution_id uuid, password_hash text, is_active boolean
)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.password_hash, u.is_active
  FROM public.users u
  WHERE lower(u.email) = lower(input_email)
  LIMIT 1
$function$;
ALTER FUNCTION examguard_auth_user_by_email(text) OWNER TO examguard_auth_owner;
REVOKE ALL ON FUNCTION examguard_auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_auth_user_by_email(text) TO examguard_app;
-- Grant the login role membership in examguard_app, and use that login role in DATABASE_URL.


-- ============================================================
-- SOURCE: database/migrations/003_student_accounts.sql
-- ============================================================
-- Student accounts are created by an IT Teacher inside their own institution.
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'it_teacher';
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sdms_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS users_institution_sdms_code_unique
  ON users(institution_id, upper(sdms_code))
  WHERE sdms_code IS NOT NULL;

-- Replace the login lookup so students can sign in with their SDMS code.
DROP FUNCTION IF EXISTS examguard_auth_user_by_email(text);
CREATE FUNCTION examguard_auth_user_by_email(input_email text)
RETURNS TABLE (
  id uuid, email text, full_name text, role user_role,
  institution_id uuid, password_hash text, is_active boolean,
  must_change_password boolean
)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.password_hash,
         u.is_active, u.must_change_password
  FROM public.users u
  WHERE lower(u.email) = lower(input_email)
     OR upper(u.sdms_code) = upper(input_email)
  LIMIT 1
$function$;
ALTER FUNCTION examguard_auth_user_by_email(text) OWNER TO examguard_auth_owner;
GRANT SELECT (sdms_code, must_change_password) ON users TO examguard_auth_owner;
REVOKE ALL ON FUNCTION examguard_auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_auth_user_by_email(text) TO examguard_app;

-- Least-privilege grants for tenant-scoped application operations.
GRANT SELECT, INSERT, UPDATE ON users TO examguard_app;
GRANT SELECT, INSERT ON audit_events TO examguard_app;
GRANT USAGE, SELECT ON SEQUENCE audit_events_id_seq TO examguard_app;


-- ============================================================
-- SOURCE: database/migrations/004_unambiguous_student_login.sql
-- ============================================================
-- Avoid authenticating the wrong student when SDMS codes repeat across institutions.
-- Email addresses are globally unique; SDMS codes are only institution-unique.
CREATE OR REPLACE FUNCTION examguard_auth_user_by_email(input_email text)
RETURNS TABLE (
  id uuid, email text, full_name text, role user_role,
  institution_id uuid, password_hash text, is_active boolean,
  must_change_password boolean
)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.password_hash,
         u.is_active, u.must_change_password
  FROM public.users u
  WHERE lower(u.email) = lower(input_email)
     OR (
       upper(u.sdms_code) = upper(input_email)
       AND (
         SELECT count(*) FROM public.users s
         WHERE upper(s.sdms_code) = upper(input_email)
       ) = 1
     )
  LIMIT 1
$function$;
ALTER FUNCTION examguard_auth_user_by_email(text) OWNER TO examguard_auth_owner;
REVOKE ALL ON FUNCTION examguard_auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_auth_user_by_email(text) TO examguard_app;


-- ============================================================
-- SOURCE: database/migrations/005_exam_timing_integrity_lockout.sql
-- ============================================================
-- Exam timing, integrity events and one-hour account lockout.
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_until TIMESTAMPTZ;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS violation_count INTEGER NOT NULL DEFAULT 0 CHECK (violation_count >= 0);
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS last_violation_at TIMESTAMPTZ;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS ended_reason TEXT;
CREATE INDEX IF NOT EXISTS users_blocked_until_idx ON users(blocked_until) WHERE blocked_until IS NOT NULL;

-- Login lookup exposes lock status without allowing the app role to bypass tenant RLS.
DROP FUNCTION IF EXISTS examguard_auth_user_by_email(text);
CREATE FUNCTION examguard_auth_user_by_email(input_email text)
RETURNS TABLE (
  id uuid, email text, full_name text, role user_role,
  institution_id uuid, password_hash text, is_active boolean,
  must_change_password boolean, blocked_until timestamptz
)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.password_hash,
         u.is_active, u.must_change_password, u.blocked_until
  FROM public.users u
  WHERE lower(u.email) = lower(input_email)
     OR (
       upper(u.sdms_code) = upper(input_email)
       AND (SELECT count(*) FROM public.users s WHERE upper(s.sdms_code) = upper(input_email)) = 1
     )
  LIMIT 1
$function$;
ALTER FUNCTION examguard_auth_user_by_email(text) OWNER TO examguard_auth_owner;
GRANT SELECT (blocked_until) ON users TO examguard_auth_owner;
REVOKE ALL ON FUNCTION examguard_auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_auth_user_by_email(text) TO examguard_app;
GRANT SELECT, UPDATE ON exam_attempts TO examguard_app;
GRANT SELECT ON examinations TO examguard_app;
GRANT SELECT, UPDATE ON users TO examguard_app;
GRANT SELECT, INSERT ON audit_events TO examguard_app;


-- ============================================================
-- SOURCE: database/migrations/006_remove_legacy_seb_fields.sql
-- ============================================================
-- Remove legacy SEB fields. ExamGuard uses its own browser-based protections.
ALTER TABLE examinations DROP COLUMN IF EXISTS seb_required;
ALTER TABLE examinations DROP COLUMN IF EXISTS seb_config_key;
ALTER TABLE exam_attempts DROP COLUMN IF EXISTS seb_verified;


-- ============================================================
-- SOURCE: database/migrations/007_student_exam_delivery_grants.sql
-- ============================================================
-- Least-privilege grants required by the student exam delivery endpoints.
-- RLS policies from migration 002 continue to enforce institution boundaries.
GRANT SELECT ON questions TO examguard_app;
GRANT SELECT ON exam_questions TO examguard_app;
GRANT SELECT, INSERT, UPDATE ON attempt_answers TO examguard_app;
GRANT SELECT, INSERT, UPDATE ON exam_attempts TO examguard_app;


-- ============================================================
-- SOURCE: database/migrations/008_student_identity_photos.sql
-- ============================================================
-- Encrypted student identity photos captured by the school's IT Teacher.
CREATE TABLE IF NOT EXISTS student_identity_photos (
  student_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  encrypted_photo BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  photo_sha256 TEXT NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consent_recorded_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE student_identity_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_identity_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY student_identity_photos_tenant_isolation ON student_identity_photos
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());
GRANT INSERT, SELECT ON student_identity_photos TO examguard_app;


-- ============================================================
-- SOURCE: database/migrations/009_identity_match_teacher_review.sql
-- ============================================================
-- Human-reviewed identity checks. Never store camera frames or face embeddings.
CREATE TABLE IF NOT EXISTS student_identity_match_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  match_result TEXT NOT NULL CHECK (match_result IN ('possible_match','uncertain','possible_mismatch','no_face','multiple_faces','model_error')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_rescan')),
  teacher_id UUID REFERENCES users(id) ON DELETE SET NULL,
  teacher_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE (attempt_id)
);
ALTER TABLE student_identity_match_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_identity_match_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY student_identity_match_reviews_tenant_isolation
  ON student_identity_match_reviews
  USING (institution_id = app_current_institution_id())
  WITH CHECK (institution_id = app_current_institution_id());
GRANT SELECT, INSERT, UPDATE ON student_identity_match_reviews TO examguard_app;
