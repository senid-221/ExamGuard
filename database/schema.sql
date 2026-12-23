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


-- SOURCE: database/migrations/026_kiosk_api_schema_alignment.sql
-- Normalize legacy kiosk tables to the tenant-scoped API contract.
-- Safe to run after migrations 013/021-025 and safe to re-run.

BEGIN;

ALTER TABLE public.kiosk_sessions
  ADD COLUMN IF NOT EXISTS institution_id uuid,
  ADD COLUMN IF NOT EXISTS student_id uuid,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS release_reason text,
  ADD COLUMN IF NOT EXISTS released_by uuid,
  ADD COLUMN IF NOT EXISTS emergency_release boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill tenant and student identity from the authoritative exam attempt.
DO $backfill$
DECLARE
  has_lease_expiry boolean;
  has_released_at boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='kiosk_sessions'
      AND column_name='lease_expires_at'
  ) INTO has_lease_expiry;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='kiosk_sessions'
      AND column_name='released_at'
  ) INTO has_released_at;

  IF has_lease_expiry AND has_released_at THEN
    EXECUTE $sql$
      UPDATE public.kiosk_sessions s
      SET institution_id=COALESCE(s.institution_id,a.institution_id,d.institution_id),
          student_id=COALESCE(s.student_id,a.student_id),
          started_at=COALESCE(s.started_at,s.created_at,now()),
          expires_at=COALESCE(s.expires_at,s.lease_expires_at),
          ended_at=COALESCE(s.ended_at,s.released_at)
      FROM public.exam_attempts a
       , public.kiosk_devices d
      WHERE a.id=s.attempt_id AND d.id=s.device_id
    $sql$;
  ELSIF has_lease_expiry THEN
    EXECUTE $sql$
      UPDATE public.kiosk_sessions s
      SET institution_id=COALESCE(s.institution_id,a.institution_id,d.institution_id),
          student_id=COALESCE(s.student_id,a.student_id),
          started_at=COALESCE(s.started_at,s.created_at,now()),
          expires_at=COALESCE(s.expires_at,s.lease_expires_at)
      FROM public.exam_attempts a
       , public.kiosk_devices d
      WHERE a.id=s.attempt_id AND d.id=s.device_id
    $sql$;
  ELSIF has_released_at THEN
    EXECUTE $sql$
      UPDATE public.kiosk_sessions s
      SET institution_id=COALESCE(s.institution_id,a.institution_id,d.institution_id),
          student_id=COALESCE(s.student_id,a.student_id),
          started_at=COALESCE(s.started_at,s.created_at,now()),
          expires_at=COALESCE(s.expires_at,COALESCE(s.created_at,now()) + interval '1 hour'),
          ended_at=COALESCE(s.ended_at,s.released_at)
      FROM public.exam_attempts a
       , public.kiosk_devices d
      WHERE a.id=s.attempt_id AND d.id=s.device_id
    $sql$;
  ELSE
    UPDATE public.kiosk_sessions s
    SET institution_id=COALESCE(s.institution_id,a.institution_id,d.institution_id),
        student_id=COALESCE(s.student_id,a.student_id),
        started_at=COALESCE(s.started_at,s.created_at,now()),
        expires_at=COALESCE(s.expires_at,COALESCE(s.created_at,now()) + interval '1 hour')
    FROM public.exam_attempts a, public.kiosk_devices d
    WHERE a.id=s.attempt_id AND d.id=s.device_id;
  END IF;
END
$backfill$;

DO $validate$
DECLARE
  missing_count bigint;
BEGIN
  SELECT count(*) INTO missing_count
  FROM public.kiosk_sessions
  WHERE institution_id IS NULL OR student_id IS NULL
     OR started_at IS NULL OR expires_at IS NULL;

  IF missing_count > 0 THEN
    RAISE EXCEPTION
      'KIOSK_SESSION_BACKFILL_REQUIRED: % sessions have no valid institution, student, start, or expiry mapping',
      missing_count;
  END IF;
END
$validate$;

-- Convert the legacy session states to the single lifecycle used by the API.
DO $status$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid='public.kiosk_sessions'::regclass
      AND contype='c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.kiosk_sessions DROP CONSTRAINT %I',constraint_name);
  END LOOP;
END
$status$;

UPDATE public.kiosk_sessions
SET status=CASE lower(status::text)
  WHEN 'arming' THEN 'active'
  WHEN 'release_requested' THEN 'released'
  WHEN 'failed' THEN 'revoked'
  ELSE lower(status::text)
END;

ALTER TABLE public.kiosk_sessions
  ALTER COLUMN institution_id SET NOT NULL,
  ALTER COLUMN student_id SET NOT NULL,
  ALTER COLUMN started_at SET NOT NULL,
  ALTER COLUMN expires_at SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'active';

ALTER TABLE public.kiosk_sessions
  ADD CONSTRAINT kiosk_sessions_status_check
  CHECK (status IN ('active','completed','released','expired','revoked'));

CREATE INDEX IF NOT EXISTS kiosk_sessions_institution_status_idx
  ON public.kiosk_sessions(institution_id,status,created_at DESC);

-- Composite unique keys make tenant-bound foreign keys enforceable by PostgreSQL.
CREATE UNIQUE INDEX IF NOT EXISTS kiosk_devices_id_institution_id_uidx
  ON public.kiosk_devices(id,institution_id);
CREATE UNIQUE INDEX IF NOT EXISTS exam_attempts_id_institution_id_uidx
  ON public.exam_attempts(id,institution_id);
CREATE UNIQUE INDEX IF NOT EXISTS users_id_institution_id_uidx
  ON public.users(id,institution_id);
CREATE UNIQUE INDEX IF NOT EXISTS kiosk_sessions_id_institution_id_uidx
  ON public.kiosk_sessions(id,institution_id);

DO $foreign_keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_sessions'::regclass AND conname='kiosk_sessions_device_id_institution_id_fkey') THEN
    ALTER TABLE public.kiosk_sessions
      ADD CONSTRAINT kiosk_sessions_device_id_institution_id_fkey
      FOREIGN KEY (device_id,institution_id)
      REFERENCES public.kiosk_devices(id,institution_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_sessions'::regclass AND conname='kiosk_session_attempt_institution_fk') THEN
    ALTER TABLE public.kiosk_sessions
      ADD CONSTRAINT kiosk_session_attempt_institution_fk
      FOREIGN KEY (attempt_id,institution_id)
      REFERENCES public.exam_attempts(id,institution_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_sessions'::regclass AND conname='kiosk_session_student_institution_fk') THEN
    ALTER TABLE public.kiosk_sessions
      ADD CONSTRAINT kiosk_session_student_institution_fk
      FOREIGN KEY (student_id,institution_id)
      REFERENCES public.users(id,institution_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_sessions'::regclass AND conname='kiosk_sessions_released_by_fkey') THEN
    ALTER TABLE public.kiosk_sessions
      ADD CONSTRAINT kiosk_sessions_released_by_fkey
      FOREIGN KEY (released_by) REFERENCES public.users(id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_audit_events'::regclass AND conname='kiosk_audit_actor_institution_fk') THEN
    ALTER TABLE public.kiosk_audit_events
      ADD CONSTRAINT kiosk_audit_actor_institution_fk
      FOREIGN KEY (actor_user_id,institution_id)
      REFERENCES public.users(id,institution_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_audit_events'::regclass AND conname='kiosk_audit_device_institution_fk') THEN
    ALTER TABLE public.kiosk_audit_events
      ADD CONSTRAINT kiosk_audit_device_institution_fk
      FOREIGN KEY (device_id,institution_id)
      REFERENCES public.kiosk_devices(id,institution_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.kiosk_audit_events'::regclass AND conname='kiosk_audit_session_institution_fk') THEN
    ALTER TABLE public.kiosk_audit_events
      ADD CONSTRAINT kiosk_audit_session_institution_fk
      FOREIGN KEY (session_id,institution_id)
      REFERENCES public.kiosk_sessions(id,institution_id) ON DELETE RESTRICT;
  END IF;
END
$foreign_keys$;

-- Tenant RLS is enabled but deliberately not FORCEd: privileged audited
-- SECURITY DEFINER functions have a separate, reviewed owner role.
DO $rls$
DECLARE
  v_table_name text;
  v_policy_name text;
BEGIN
  FOREACH v_table_name IN ARRAY ARRAY[
    'kiosk_devices','kiosk_enrollment_tokens','kiosk_sessions','kiosk_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',v_table_name);
    v_policy_name := v_table_name || '_institution_policy';
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname='public' AND tablename=v_table_name AND policyname=v_policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I USING (institution_id=public.app_current_institution_id()) WITH CHECK (institution_id=public.app_current_institution_id())',
        v_policy_name,v_table_name
      );
    END IF;
  END LOOP;
END
$rls$;

COMMIT;
