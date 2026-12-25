import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('kiosk credential migration supports both legacy and tenant-scoped columns', async () => {
  const sql = await read('../../../database/migrations/025_kiosk_live_schema_device_credentials.sql');
  for (const contract of [
    'ADD COLUMN IF NOT EXISTS operating_system text',
    'ADD COLUMN IF NOT EXISTS device_status text',
    'ADD COLUMN IF NOT EXISTS used_at timestamptz',
    'ADD COLUMN IF NOT EXISTS revoked_at timestamptz',
    'consumed_at',
    'used_at=COALESCE(used_at,consumed_at)',
    'public.examguard_kiosk_enroll_device',
    'public.examguard_kiosk_device_by_token',
    'SET search_path = pg_catalog, public',
    'TO examguard_platform_owner',
    'TO examguard_app'
  ]) {
    assert.ok(sql.includes(contract), `credential migration is missing: ${contract}`);
  }
});

test('kiosk schema alignment enforces tenant-bound sessions and RLS', async () => {
  const sql = await read('../../../database/migrations/026_kiosk_api_schema_alignment.sql');
  for (const contract of [
    'student_id uuid',
    'windows_edition','windows_build','agent_version',
    'ALTER COLUMN lease_expires_at DROP NOT NULL',
    'institution_id uuid',
    'started_at timestamptz',
    'expires_at timestamptz',
    'kiosk_session_attempt_institution_fk',
    'kiosk_session_student_institution_fk',
    'kiosk_sessions_device_id_institution_id_fkey',
    'kiosk_audit_actor_institution_fk',
    'kiosk_audit_device_institution_fk',
    'kiosk_audit_session_institution_fk',
    'ENABLE ROW LEVEL SECURITY',
    'app_current_institution_id()',
    "'active','completed','released','expired','revoked'"
  ]) {
    assert.ok(sql.includes(contract), `schema alignment migration is missing: ${contract}`);
  }
  assert.ok(!sql.includes('FORCE ROW LEVEL SECURITY'),
    'Kiosk table ownership and audited SECURITY DEFINER roles must retain the reviewed non-FORCE RLS design.');
});

test('kiosk API and management panel use the normalized device schema', async () => {
  const api = await read('../../../apps/api/src/kiosk.ts');
  const panel = await read('../../../apps/web/src/components/KioskManagementPanel.tsx');
  assert.ok(api.includes('d.operating_system'));
  assert.ok(api.includes('d.device_status'));
  assert.ok(api.includes('s.expires_at AS lease_expires_at'));
  assert.ok(panel.includes('operating_system: string'));
  assert.ok(!panel.includes('windows_build: string'));
  assert.ok(!panel.includes('agent_version: string'));
});


test('kiosk session start fails closed until protected recovery preparation is verified', async () => {
  const api = await read('../../../apps/api/src/kiosk.ts');
  const startRoute = api.slice(api.indexOf("kioskRouter.post('/sessions/start'"));
  const gate = startRoute.indexOf("PROTECTED_RECOVERY_PREPARATION_REQUIRED");
  const sessionInsert = startRoute.indexOf("INSERT INTO kiosk_sessions");
  assert.ok(gate >= 0, 'session start must expose the protected recovery preparation gate');
  assert.ok(sessionInsert === -1 || sessionInsert > gate, 'no kiosk session may be created before protected recovery preparation');
  assert.ok(startRoute.includes('signed PrepareSession'), 'the gate must document the required signed preparation handshake');
});

test('Windows agent relays only bounded signed prepare envelopes to the restricted LocalSystem broker', async () => {
  const agent = await read('../../../windows-kiosk/ExamGuard-Kiosk-Agent.ps1');
  assert.ok(agent.includes("'ExamGuard.PrepareSession.v1'"), 'agent must target the dedicated prepare pipe');
  assert.ok(agent.includes("'/prepare-session'"), 'agent must expose the browser relay route');
  assert.ok(agent.includes('$request.ContentLength64 -gt 16384'), 'agent must bound incoming envelope size');
  assert.ok(agent.includes("$origin -ne $script:Config.WebOrigin"), 'agent must enforce the configured web origin');
  assert.ok(agent.includes('$pipe.Write($envelopeBytes,0,$envelopeBytes.Length)'), 'agent must forward the original signed envelope bytes');
  assert.ok(agent.includes("$parsedResponse.status -eq 'BaselineCaptured'"), 'agent must not treat an unexecuted broker response as successful preparation');
});
