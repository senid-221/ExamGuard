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


-- SOURCE: database/migrations/010_teacher_marks_export_grants.sql
-- Read access needed by teacher marks exports. RLS continues to enforce tenant isolation.
GRANT SELECT ON examinations, users, exam_attempts, questions, exam_questions TO examguard_app;


-- SOURCE: database/migrations/011_ai_grading_reviews.sql
-- AI grading suggestions are stored separately until a teacher approves them.
CREATE TABLE IF NOT EXISTS ai_grading_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  suggested_score NUMERIC(10,2) NOT NULL CHECK (suggested_score >= 0),
  max_score NUMERIC(10,2) NOT NULL CHECK (max_score >= 0),
  question_results JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  model TEXT NOT NULL,
  teacher_id UUID REFERENCES users(id) ON DELETE SET NULL,
  teacher_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE(attempt_id)
);
CREATE INDEX IF NOT EXISTS ai_grading_reviews_institution_status_idx
  ON ai_grading_reviews(institution_id, status, created_at DESC);


-- SOURCE: database/migrations/012_exam_integrity_signals.sql
-- Camera-derived integrity signals contain metadata only, never camera frames.
CREATE TABLE IF NOT EXISTS exam_integrity_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('no_face','multiple_faces','gaze_away','head_turned_away')),
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exam_integrity_signals_tenant_time_idx
  ON exam_integrity_signals(institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS exam_integrity_signals_attempt_idx
  ON exam_integrity_signals(attempt_id, created_at DESC);


-- SOURCE: database/migrations/013_institution_registration_approval.sql
-- Institution self-registration and Platform Admin approval workflow.
-- Existing institutions remain active/pending as previously configured.
ALTER TYPE institution_status ADD VALUE IF NOT EXISTS 'rejected';

ALTER TABLE institutions
  ADD COLUMN IF NOT EXISTS contact_name TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS review_note TEXT;

CREATE INDEX IF NOT EXISTS institutions_status_created_idx
  ON institutions(status, created_at DESC);

-- Platform-wide operations are isolated behind SECURITY DEFINER functions.
-- The runtime app role receives EXECUTE, not direct cross-tenant table access.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'examguard_platform_app') THEN
    CREATE ROLE examguard_platform_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'examguard_platform_owner') THEN
    CREATE ROLE examguard_platform_owner NOLOGIN BYPASSRLS;
  ELSE
    ALTER ROLE examguard_platform_owner BYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO examguard_platform_owner, examguard_platform_app;
GRANT SELECT, INSERT, UPDATE ON institutions TO examguard_platform_owner;
GRANT SELECT, INSERT ON users TO examguard_platform_owner;
GRANT SELECT, INSERT ON audit_events TO examguard_platform_owner;
GRANT USAGE, SELECT ON SEQUENCE audit_events_id_seq TO examguard_platform_owner;

CREATE OR REPLACE FUNCTION examguard_register_institution(
  p_name text,
  p_slug text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text,
  p_address text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  created institutions%ROWTYPE;
BEGIN
  INSERT INTO public.institutions
    (name, slug, status, contact_email, contact_name, contact_phone, address)
  VALUES
    (trim(p_name), p_slug, 'pending', lower(trim(p_contact_email)),
     trim(p_contact_name), nullif(trim(p_contact_phone), ''), nullif(trim(p_address), ''))
  RETURNING * INTO created;

  RETURN jsonb_build_object(
    'id', created.id, 'name', created.name, 'slug', created.slug,
    'status', created.status, 'contactEmail', created.contact_email,
    'createdAt', created.created_at
  );
END
$function$;
ALTER FUNCTION examguard_register_institution(text,text,text,text,text,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_register_institution(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_register_institution(text,text,text,text,text,text) TO examguard_app;

CREATE OR REPLACE FUNCTION examguard_platform_list_institutions(
  p_actor_id uuid,
  p_status text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = p_actor_id AND role::text = 'platform_admin' AND is_active = true
  ) THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(items) ORDER BY items.created_at DESC), '[]'::jsonb)
  INTO result
  FROM (
    SELECT i.id, i.name, i.slug, i.status, i.contact_email AS "contactEmail",
           i.contact_name AS "contactName", i.contact_phone AS "contactPhone",
           i.address, i.review_note AS "reviewNote", i.created_at AS "createdAt",
           i.reviewed_at AS "reviewedAt",
           (SELECT count(*)::int FROM public.users u WHERE u.institution_id = i.id AND u.role::text = 'it_teacher') AS "itTeacherCount",
           (SELECT count(*)::int FROM public.users u WHERE u.institution_id = i.id AND u.role::text = 'teacher') AS "teacherCount",
           (SELECT count(*)::int FROM public.users u WHERE u.institution_id = i.id AND u.role::text = 'student') AS "studentCount"
    FROM public.institutions i
    WHERE p_status IS NULL OR i.status::text = p_status
  ) items;

  RETURN result;
END
$function$;
ALTER FUNCTION examguard_platform_list_institutions(uuid,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_platform_list_institutions(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_platform_list_institutions(uuid,text) TO examguard_platform_app;

CREATE OR REPLACE FUNCTION examguard_platform_approve_institution(
  p_actor_id uuid,
  p_institution_id uuid,
  p_admin_name text,
  p_admin_email text,
  p_password_hash text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  institution_row public.institutions%ROWTYPE;
  admin_row public.users%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = p_actor_id AND role::text = 'platform_admin' AND is_active = true
  ) THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO institution_row
  FROM public.institutions
  WHERE id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INSTITUTION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF institution_row.status::text <> 'pending' THEN
    RAISE EXCEPTION 'INSTITUTION_NOT_PENDING' USING ERRCODE = '22023';
  END IF;

  UPDATE public.institutions
  SET status = 'active', reviewed_at = now(), reviewed_by = p_actor_id, review_note = NULL
  WHERE id = p_institution_id;

  INSERT INTO public.users
    (institution_id, email, full_name, role, password_hash, is_active, must_change_password)
  VALUES
    (p_institution_id, lower(trim(p_admin_email)), trim(p_admin_name),
     'institution_admin', p_password_hash, true, true)
  RETURNING * INTO admin_row;

  INSERT INTO public.audit_events
    (institution_id, actor_id, event_type, target_type, target_id, metadata)
  VALUES
    (p_institution_id, p_actor_id, 'institution.approved', 'institution', p_institution_id,
     jsonb_build_object('institutionName', institution_row.name, 'adminUserId', admin_row.id, 'adminEmail', admin_row.email));

  RETURN jsonb_build_object(
    'institution', jsonb_build_object('id', institution_row.id, 'name', institution_row.name, 'status', 'active'),
    'admin', jsonb_build_object('id', admin_row.id, 'fullName', admin_row.full_name, 'email', admin_row.email)
  );
END
$function$;
ALTER FUNCTION examguard_platform_approve_institution(uuid,uuid,text,text,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_platform_approve_institution(uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_platform_approve_institution(uuid,uuid,text,text,text) TO examguard_platform_app;

CREATE OR REPLACE FUNCTION examguard_platform_reject_institution(
  p_actor_id uuid,
  p_institution_id uuid,
  p_review_note text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  institution_row public.institutions%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = p_actor_id AND role::text = 'platform_admin' AND is_active = true
  ) THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.institutions
  SET status = 'rejected', reviewed_at = now(), reviewed_by = p_actor_id,
      review_note = nullif(trim(p_review_note), '')
  WHERE id = p_institution_id AND status::text = 'pending'
  RETURNING * INTO institution_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INSTITUTION_NOT_FOUND_OR_NOT_PENDING' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_events
    (institution_id, actor_id, event_type, target_type, target_id, metadata)
  VALUES
    (p_institution_id, p_actor_id, 'institution.rejected', 'institution', p_institution_id,
     jsonb_build_object('institutionName', institution_row.name, 'reviewNote', institution_row.review_note));

  RETURN jsonb_build_object('id', institution_row.id, 'name', institution_row.name, 'status', institution_row.status);
END
$function$;
ALTER FUNCTION examguard_platform_reject_institution(uuid,uuid,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_platform_reject_institution(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_platform_reject_institution(uuid,uuid,text) TO examguard_platform_app;

-- The first Platform Admin must be provisioned out-of-band by the database owner.
-- Never expose a public endpoint that can create a platform_admin account.


-- SOURCE: database/migrations/014_platform_admin_env_bootstrap.sql
-- Bootstrap the first Platform Admin from deployment environment variables.
-- The dedicated platform runtime can execute this narrow function only.
GRANT UPDATE ON users TO examguard_platform_owner;

CREATE OR REPLACE FUNCTION examguard_platform_bootstrap_admin(
  p_email text,
  p_full_name text,
  p_password_hash text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  admin_row public.users%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE role::text = 'platform_admin') THEN
    RETURN jsonb_build_object('created', false, 'reason', 'platform_admin_already_exists');
  END IF;

  INSERT INTO public.users
    (institution_id, email, full_name, role, password_hash, is_active, must_change_password)
  VALUES
    (NULL, lower(trim(p_email)), trim(p_full_name), 'platform_admin', p_password_hash, true, true)
  RETURNING * INTO admin_row;

  RETURN jsonb_build_object('created', true, 'id', admin_row.id, 'email', admin_row.email);
END
$function$;
ALTER FUNCTION examguard_platform_bootstrap_admin(text,text,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_platform_bootstrap_admin(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_platform_bootstrap_admin(text,text,text) TO examguard_platform_app;

CREATE OR REPLACE FUNCTION examguard_platform_change_admin_password(
  p_actor_id uuid,
  p_password_hash text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  UPDATE public.users
  SET password_hash = p_password_hash, must_change_password = false
  WHERE id = p_actor_id AND role::text = 'platform_admin' AND is_active = true;
  RETURN FOUND;
END
$function$;
ALTER FUNCTION examguard_platform_change_admin_password(uuid,text)
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION examguard_platform_change_admin_password(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION examguard_platform_change_admin_password(uuid,text) TO examguard_platform_app;


-- SOURCE: database/migrations/015_classes_and_subclasses.sql
CREATE TABLE IF NOT EXISTS institution_classes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
 grade SMALLINT NOT NULL CHECK(grade BETWEEN 1 AND 6),
 section CHAR(1), name TEXT NOT NULL,
 parent_id UUID REFERENCES institution_classes(id) ON DELETE CASCADE,
 created_by UUID REFERENCES users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK((parent_id IS NULL AND section IS NULL AND name='S'||grade::text) OR (parent_id IS NOT NULL AND section BETWEEN 'A' AND 'Z' AND name='S'||grade::text||section)),
 UNIQUE(institution_id,name)
);
CREATE INDEX IF NOT EXISTS institution_classes_tenant_idx ON institution_classes(institution_id,grade);
ALTER TABLE users ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES institution_classes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS users_class_id_idx ON users(class_id) WHERE class_id IS NOT NULL;
ALTER TABLE institution_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE institution_classes FORCE ROW LEVEL SECURITY;
CREATE POLICY institution_classes_tenant_isolation ON institution_classes USING(institution_id=public.app_current_institution_id()) WITH CHECK(institution_id=public.app_current_institution_id());
GRANT SELECT,INSERT ON institution_classes TO examguard_app;
GRANT SELECT(class_id) ON users TO examguard_app;
GRANT UPDATE(class_id) ON users TO examguard_app;


-- SOURCE: database/migrations/016_teacher_proctor_signal_reviews.sql
-- Teacher decisions are stored separately from the automated signal.
ALTER TABLE public.exam_integrity_signals
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','confirmed','dismissed')),
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS exam_integrity_signals_review_queue_idx
  ON public.exam_integrity_signals(institution_id, review_status, created_at DESC);

GRANT UPDATE (review_status, review_note, reviewed_by, reviewed_at)
  ON TABLE public.exam_integrity_signals TO examguard_app;


-- SOURCE: database/migrations/017_student_identity_photo_update.sql
-- Allow IT Teachers to replace a student's encrypted reference photo.
GRANT UPDATE (encrypted_photo, iv, auth_tag, mime_type, photo_sha256, consent_recorded_at, captured_at)
  ON TABLE public.student_identity_photos TO examguard_app;
