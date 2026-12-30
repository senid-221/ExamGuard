-- Restore the narrowly scoped database privileges required by the Platform Admin
-- kiosk enrollment and institution exit-passcode endpoints.
-- Tenant isolation remains enforced by transaction-local institution context + RLS.
BEGIN;

-- Platform Admin creates one-time enrollment tokens through the tenant-scoped API.
GRANT SELECT, INSERT ON public.kiosk_enrollment_tokens TO examguard_app;

-- Enrollment and passcode actions append audit events. The sequence grant is
-- required by BIGSERIAL-backed schemas when an INSERT omits the id column.
GRANT SELECT, INSERT ON public.kiosk_audit_events TO examguard_app, examguard_runtime;
DO $sequence_grants$
DECLARE
  v_sequence regclass := pg_get_serial_sequence('public.kiosk_audit_events', 'id');
BEGIN
  IF v_sequence IS NOT NULL THEN
    EXECUTE format(
      'GRANT USAGE, SELECT ON SEQUENCE %s TO examguard_app, examguard_runtime',
      v_sequence
    );
  END IF;
END
$sequence_grants$;

-- Platform Admin may create/read/update the institution's passcode record.
-- The agent/runtime may only read it to verify an exit request.
GRANT SELECT, INSERT, UPDATE ON public.kiosk_exit_passcodes TO examguard_app;
GRANT SELECT ON public.kiosk_exit_passcodes TO examguard_runtime;

ALTER TABLE public.kiosk_exit_passcodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kiosk_exit_passcodes_institution_policy
  ON public.kiosk_exit_passcodes;
CREATE POLICY kiosk_exit_passcodes_institution_policy
  ON public.kiosk_exit_passcodes
  FOR ALL
  TO examguard_app
  USING (institution_id = public.app_current_institution_id())
  WITH CHECK (institution_id = public.app_current_institution_id());
CREATE POLICY kiosk_exit_passcodes_runtime_read_policy
  ON public.kiosk_exit_passcodes
  FOR SELECT
  TO examguard_runtime
  USING (institution_id = public.app_current_institution_id());

COMMIT;
