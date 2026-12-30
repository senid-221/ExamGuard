import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('teacher publish creates a published exam and assignments in one tenant transaction', async () => {
  const teacher = await read('../src/teacher-exams.ts');
  assert.match(teacher, /publish: z\.boolean\(\)\.default\(false\)/);
  assert.match(teacher, /const status = input\.publish \? 'published' : 'draft'/);
  assert.match(teacher, /INSERT INTO examinations[\s\S]*?status[\s\S]*?VALUES/);
  assert.match(teacher, /INSERT INTO exam_assignments[\s\S]*?\[institutionId, examId, studentId, req\.user!\.id\]/);
  assert.match(teacher, /teacherExamsRouter\.post\('\/:examId\/publish'/);
  assert.match(teacher, /UPDATE examinations SET status='published'/);
  assert.match(teacher, /if \(!assignedStudents \|\| !questionCount\)/);
});

test('student available exams are teacher-started, assigned, and not cacheable', async () => {
  const exams = await read('../src/exams.ts');
  const available = exams.slice(exams.indexOf("examsRouter.get('/available'"), exams.indexOf("examsRouter.get('/history'"));
  assert.match(available, /e\.status='in_progress'/);
  assert.match(available, /EXISTS \(SELECT 1 FROM exam_assignments ea WHERE ea\.exam_id=e\.id AND ea\.student_id=\$1 AND ea\.institution_id=\$2\)/);
  assert.match(available, /true AS can_start/);
  assert.doesNotMatch(available, /starts_at|ends_at/);
  assert.match(available, /Cache-Control', 'no-store/);
  assert.match(available, /Pragma', 'no-cache/);

  const start = exams.slice(exams.indexOf("examsRouter.post('/:examId/start'"), exams.indexOf("examsRouter.get('/attempts/:attemptId'"));
  assert.match(start, /status='in_progress'/);
  assert.doesNotMatch(start, /starts_at|ends_at/);
  assert.match(start, /EXISTS \(SELECT 1 FROM exam_assignments ea WHERE ea\.exam_id=examinations\.id AND ea\.student_id=\$3 AND ea\.institution_id=\$2\)/);
});



test('teacher controls exam availability and server records actual start and stop times', async () => {
  const teacher = await read('../src/teacher-exams.ts');
  assert.match(teacher, /teacherExamsRouter\.post\('\/:examId\/start'/);
  assert.match(teacher, /status='in_progress',actual_started_at=now\(\)/);
  assert.match(teacher, /teacherExamsRouter\.post\('\/:examId\/stop'/);
  assert.match(teacher, /status='completed',actual_stopped_at=now\(\)/);
  assert.match(teacher, /ended_reason='teacher_stopped'/);
  assert.match(teacher, /scheduledDate: z\.string\(\)\.regex/);
});

test('student exam start discovers an idle enrolled kiosk agent before requesting a lease', async () => {
  const workspace = await read('../../web/src/components/StudentExamWorkspace.tsx');
  assert.match(workspace, /fetch\('http:\/\/127\.0\.0\.1:17831\/status'/);
  assert.match(workspace, /Boolean\(device\.deviceId\)/);
  assert.match(workspace, /setKioskActivationRequired\(useWindowsKiosk\)/);
  assert.match(workspace, /openAttempt\(exam, useWindowsKiosk\)/);
  assert.match(workspace, /!identityApproved && \([\s\S]*?<LocalFaceMatch/);
  assert.match(workspace, /kioskActivationRequired && identityApproved && \([\s\S]*?<KioskExamActivation/);
  assert.match(workspace, /windowsKioskActive=\{kioskActivationRequired\}/);
});

test('kiosk lease activation waits for teacher-approved SDMS identity and protected baseline acknowledgement', async () => {
  const kiosk = await read('../src/kiosk.ts');
  const start = kiosk.slice(kiosk.indexOf("kioskRouter.post('/sessions/start'"), kiosk.indexOf("kioskRouter.post('/sessions/acknowledge'"));
  const acknowledge = kiosk.slice(kiosk.indexOf("kioskRouter.post('/sessions/acknowledge'"), kiosk.indexOf("kioskRouter.post('/agent/heartbeat'"));
  assert.match(start, /identityReview\.rows\[0\]\?\.status !== 'approved'/);
  assert.match(start, /PROTECTED_RECOVERY_SIGNING_NOT_CONFIGURED/);
  assert.match(start, /signRecoveryCommand/);
  assert.match(acknowledge, /verifyPrepareAcknowledgement/);
  assert.match(acknowledge, /INSERT INTO kiosk_sessions/);
  assert.ok(acknowledge.indexOf('verifyPrepareAcknowledgement') < acknowledge.indexOf('INSERT INTO kiosk_sessions'));
});

test('Windows Agent launches the exam route in managed Edge fullscreen kiosk mode', async () => {
  const agent = await read('../../../windows-kiosk/ExamGuard-Kiosk-Agent.ps1');
  assert.match(agent, /--kiosk/);
  assert.match(agent, /--edge-kiosk-type=fullscreen/);
  assert.match(agent, /\/student\/exams\/\$\(\$claims\.examId\)\/take\?egKioskSession=/);
  assert.match(agent, /Register-ManagedEdgeProcessBinding/);
  assert.match(agent, /Release-ActiveSession 'managed_edge_binding_or_launch_failed'/);
});


test('teacher-approved identity gates question delivery and answer saves, and starts the timer on approval', async () => {
  const exams = await read('../src/exams.ts');
  const attemptRead = exams.slice(
    exams.indexOf("examsRouter.get('/attempts/:attemptId'"),
    exams.indexOf("examsRouter.put('/attempts/:attemptId/answers/:questionId'")
  );
  assert.match(attemptRead, /student_identity_match_reviews/);
  assert.match(attemptRead, /status !== 'approved'/);
  assert.match(attemptRead, /IDENTITY_APPROVAL_REQUIRED/);

  const answerSave = exams.slice(exams.indexOf("examsRouter.put('/attempts/:attemptId/answers/:questionId'"));
  assert.match(answerSave, /student_identity_match_reviews/);
  assert.match(answerSave, /status='approved'/);

  const identity = await read('../src/identity.ts');
  assert.match(identity, /SET started_at=now\(\)/);
  assert.doesNotMatch(identity, /SET started_at=COALESCE\(started_at, now\(\)\)/);

  const workspace = await read('../../web/src/components/StudentExamWorkspace.tsx');
  assert.match(workspace, /const \[identityApproved, setIdentityApproved\] = useState\(false\)/);
  assert.match(workspace, /!identityApproved && \([\s\S]*?<LocalFaceMatch/);
  assert.match(workspace, /request\('\/exams\/attempts\/' \+ active\.attempt\.id\)/);
});

test('pre-approval integrity signals cannot trigger a violation or lockout', async () => {
  const security = await read('../src/exam-security.ts');
  const violations = security.slice(
    security.indexOf("examSecurityRouter.post('/attempts/:attemptId/violations'"),
    security.indexOf("examSecurityRouter.post('/attempts/:attemptId/submit'")
  );
  assert.match(violations, /student_identity_match_reviews/);
  assert.match(violations, /status!=='approved'/);
  assert.match(violations, /IDENTITY_APPROVAL_REQUIRED/);
  assert.ok(violations.indexOf('IDENTITY_APPROVAL_REQUIRED') < violations.indexOf('finalizeIfExpired'));
});


test('only the Agent-launched kiosk window may load questions or run exam controls', async () => {
  const activation = await read('../../web/src/components/KioskExamActivation.tsx');
  assert.match(activation, /new URLSearchParams\(window\.location\.search\)\.get\('egKioskSession'\)/);
  assert.match(activation, /if \(!launchedSessionId\)[\s\S]*?return;/);
  assert.match(activation, /launchedSessionId !== sessionId/);

  const workspace = await read('../../web/src/components/StudentExamWorkspace.tsx');
  assert.match(workspace, /const examInteractionReady =[\s\S]*?windowsKioskRequested && kioskSessionVerified && kioskQuestionsLoaded/);
  assert.match(workspace, /\{examInteractionReady && \([\s\S]*?<ExamGuardMonitor/);
  assert.match(workspace, /\{examInteractionReady && \([\s\S]*?<LocalProctorMonitor/);
  assert.match(workspace, /!examInteractionReady \? \([\s\S]*?launch tab cannot display or submit exam answers/);
});
