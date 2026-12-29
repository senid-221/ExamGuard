import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Windows kiosk exit requires server-verified institution passcode', async () => {
  const agent = await readFile(new URL('../../../windows-kiosk/ExamGuard-Kiosk-Agent.ps1', import.meta.url), 'utf8');
  const api = await readFile(new URL('../src/kiosk.ts', import.meta.url), 'utf8');

  assert.match(agent, /Request-KioskExitAuthorization/);
  assert.match(agent, /\/agent\/verify-exit-passcode/);
  assert.match(agent, /platform_admin_exit_passcode/);
  assert.match(agent, /passcode -notmatch '\^\\d\{6\}\
  assert.match(agent, /keeping kiosk session active/);
  assert.match(api, /kiosk_exit_passcodes WHERE institution_id=\$1 AND revoked_at IS NULL/);
  assert.match(api, /kiosk_exit_passcode_rejected/);
  assert.match(api, /EXIT_PASSCODE_ATTEMPTS_EXCEEDED/);
  assert.match(api, /release_reason='platform_admin_exit_passcode'/);
});
/);
  assert.match(agent, /keeping kiosk session active/);
  assert.match(api, /kiosk_exit_passcodes WHERE institution_id=\$1 AND revoked_at IS NULL/);
  assert.match(api, /kiosk_exit_passcode_rejected/);
  assert.match(api, /EXIT_PASSCODE_ATTEMPTS_EXCEEDED/);
  assert.match(api, /release_reason='platform_admin_exit_passcode'/);
});
