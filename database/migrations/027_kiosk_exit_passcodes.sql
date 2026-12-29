-- Institution-scoped kiosk exit passcode managed only by Platform Admin.
-- Plaintext is never stored; passcodes are derived with scrypt and per-record salts.
BEGIN;
CREATE TABLE IF NOT EXISTS public.kiosk_exit_passcodes (
  institution_id uuid PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  salt bytea NOT NULL CHECK (octet_length(salt)=32),
  passcode_hash bytea NOT NULL CHECK (octet_length(passcode_hash)=64),
  updated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
ALTER TABLE public.kiosk_exit_passcodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kiosk_exit_passcodes_institution_policy ON public.kiosk_exit_passcodes;
CREATE POLICY kiosk_exit_passcodes_institution_policy ON public.kiosk_exit_passcodes
  USING (institution_id=public.app_current_institution_id())
  WITH CHECK (institution_id=public.app_current_institution_id());
COMMIT;
