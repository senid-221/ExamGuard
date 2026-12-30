import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Windows kiosk exit requires server-verified institution passcode', async () => {
  const agent = await readFile(new URL('../../../windows-kiosk/ExamGuard-Kiosk-Agent.ps1', import.meta.url), 'utf8');
  const api = await readFile(new URL('../src/kiosk.ts', import.meta.url), 'utf8');
  const workspace = await readFile(new URL('../../web/src/components/StudentExamWorkspace.tsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../../web/src/styles.css', import.meta.url), 'utf8');

  assert.match(agent, /Request-KioskExitAuthorization/);
  assert.match(agent, /AbsolutePath -eq '\/exit-request'/);
  assert.match(agent, /KIOSK_SESSION_MISMATCH/);
  assert.match(workspace, /127\.0\.0\.1:17831\/exit-request/);
  assert.match(workspace, /Request permission to exit the exam/);
  assert.match(styles, /\.eg-kiosk-exit-control/);
  assert.match(agent, /\$form\.ControlBox = \$false/);
  assert.match(agent, /Alt\+F4 must not dismiss the passcode gate/);
  assert.match(agent, /\$eventArgs\.Cancel = \$true/);
  assert.match(agent, /\$sender\.Tag -cne 'allow-close'/);
  assert.match(agent, /\/agent\/verify-exit-passcode/);
  assert.match(agent, /platform_admin_exit_passcode/);
  assert.match(agent, /passcode -notmatch '\^\\d\{6\}\$'/);
  assert.match(agent, /keeping kiosk session active/);
  assert.match(api, /kiosk_exit_passcodes WHERE institution_id=\$1 AND revoked_at IS NULL/);
  assert.match(api, /kiosk_exit_passcode_rejected/);
  assert.match(api, /EXIT_PASSCODE_ATTEMPTS_EXCEEDED/);
  assert.match(api, /release_reason='platform_admin_exit_passcode'/);

  // Keep the browser -> loopback Agent -> authenticated API contract aligned.
  assert.match(workspace, /method: 'POST'/);
  assert.match(workspace, /mode: 'cors'/);
  assert.match(workspace, /body: JSON\.stringify\(\{ sessionId \}\)/);
  assert.match(agent, /\$origin -ne \$script:AllowedOrigin/);
  assert.match(agent, /MANAGED_EXAM_WINDOW_NOT_RUNNING/);
  assert.match(agent, /sessionId=\$script:ActiveSessionId; passcode=\$passcode/);
  assert.match(agent, /if \(\$reply\.valid -eq \$true -and \$reply\.released -eq \$true\)/);
  assert.match(agent, /EXIT_AUTHORIZATION_UNAVAILABLE/);
  assert.match(api, /sessionId: z\.string\(\)\.uuid\(\)/);
  assert.match(api, /passcode: z\.string\(\)\.regex\(\/\^\\d\{6\}\$\/\)/);
  assert.match(api, /WHERE id=\$1 AND device_id=\$2 AND institution_id=\$3 AND status='active'/);
  assert.match(api, /Number\(attempts\.rows\[0\]\?\.count \?\? 0\) >= 5/);
});
