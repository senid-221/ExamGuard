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
  IF EXISTS (
    SELECT 1 FROM public.users u JOIN public.institutions i
      ON lower(btrim(u.email)) = lower(btrim(i.contact_email))
    WHERE u.email IS NOT NULL AND i.contact_email IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'An email is already used by both a user account and an institution registration. Resolve it before applying migration 018.';
  END IF;
END;
$;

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

-- Enforce email uniqueness across BOTH tables, not just within each table.
-- Advisory locking makes the cross-table check safe for concurrent registrations.
CREATE OR REPLACE FUNCTION public.examguard_enforce_global_registration_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  normalized_email text;
  duplicate_found boolean;
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    normalized_email := lower(btrim(NEW.email));
  ELSE
    normalized_email := lower(btrim(NEW.contact_email));
  END IF;

  IF normalized_email IS NULL OR normalized_email = '' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(normalized_email, 0));

  IF TG_TABLE_NAME = 'users' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.institutions i
      WHERE lower(btrim(i.contact_email)) = normalized_email
    ) INTO duplicate_found;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.users u
      WHERE lower(btrim(u.email)) = normalized_email
    ) INTO duplicate_found;
  END IF;

  IF duplicate_found THEN
    RAISE EXCEPTION 'This email address is already registered.'
      USING ERRCODE = '23505', CONSTRAINT = 'global_registration_email_unique';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.examguard_enforce_global_registration_email()
  OWNER TO examguard_platform_owner;
REVOKE ALL ON FUNCTION public.examguard_enforce_global_registration_email() FROM PUBLIC;

DROP TRIGGER IF EXISTS users_global_registration_email_guard ON public.users;
CREATE TRIGGER users_global_registration_email_guard
  BEFORE INSERT OR UPDATE OF email ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.examguard_enforce_global_registration_email();

DROP TRIGGER IF EXISTS institutions_global_registration_email_guard ON public.institutions;
CREATE TRIGGER institutions_global_registration_email_guard
  BEFORE INSERT OR UPDATE OF contact_email ON public.institutions
  FOR EACH ROW EXECUTE FUNCTION public.examguard_enforce_global_registration_email();
