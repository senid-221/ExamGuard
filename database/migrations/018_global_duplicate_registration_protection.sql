-- Enforce global uniqueness for institutional and user identities.
-- Abort instead of deleting or silently merging existing records if duplicates already exist.
DO $$
BEGIN
  IF EXISTS (
    SELECT lower(btrim(email)) FROM public.users
    WHERE email IS NOT NULL AND btrim(email) <> ''
    GROUP BY lower(btrim(email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate user emails already exist. Resolve them before applying migration 018.';
  END IF;
  IF EXISTS (
    SELECT upper(btrim(sdms_code)) FROM public.users
    WHERE role::text = 'student' AND sdms_code IS NOT NULL AND btrim(sdms_code) <> ''
    GROUP BY upper(btrim(sdms_code)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate student SDMS codes already exist. Resolve them before applying migration 018.';
  END IF;
  IF EXISTS (
    SELECT lower(btrim(name)) FROM public.institutions
    GROUP BY lower(btrim(name)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate institution names already exist. Resolve them before applying migration 018.';
  END IF;
  IF EXISTS (
    SELECT lower(btrim(contact_email)) FROM public.institutions
    WHERE contact_email IS NOT NULL AND btrim(contact_email) <> ''
    GROUP BY lower(btrim(contact_email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate institution contact emails already exist. Resolve them before applying migration 018.';
  END IF;
END $$;

-- One email may belong to only one account across every role and institution.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_normalized_unique
  ON public.users (lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';

-- SDMS identifiers are globally unique; a transferred student must keep the
-- existing account rather than being registered a second time at another school.
CREATE UNIQUE INDEX IF NOT EXISTS students_sdms_code_global_unique
  ON public.users (upper(btrim(sdms_code)))
  WHERE role::text = 'student' AND sdms_code IS NOT NULL AND btrim(sdms_code) <> '';

-- Prevent registering the same school again with a spacing/case variation.
CREATE UNIQUE INDEX IF NOT EXISTS institutions_name_normalized_unique
  ON public.institutions (lower(btrim(name)));

-- The same institutional contact email cannot register another institution.
CREATE UNIQUE INDEX IF NOT EXISTS institutions_contact_email_normalized_unique
  ON public.institutions (lower(btrim(contact_email)))
  WHERE contact_email IS NOT NULL AND btrim(contact_email) <> '';

-- The bulk import inserts the class_id on each new student record.
GRANT INSERT (class_id) ON TABLE public.users TO examguard_app;

-- IT Teachers can replace the encrypted reference photo; no plaintext photo is stored.
GRANT UPDATE (encrypted_photo, iv, auth_tag, mime_type, photo_sha256, consent_recorded_at, captured_at)
  ON TABLE public.student_identity_photos TO examguard_app;
