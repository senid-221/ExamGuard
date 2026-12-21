import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Clock3, LogOut } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ExamGuardMonitor } from './ExamGuardMonitor';
import { LocalFaceMatch } from './LocalFaceMatch';
import { LocalProctorMonitor } from './LocalProctorMonitor';

type Exam = { id: string; title: string; instructions: string | null; duration_minutes: number; attempt_id: string | null; attempt_status: string | null; started_at: string | null };
type Question = { id: string; question_type: string; prompt: string; options: unknown; points: number; position: number; answer?: unknown };
type Attempt = { id: string; started_at: string; status: string };
type Props = { accessToken: string; fullName: string; pathname: string; onNavigate: (path: string) => void; onLogout: () => void };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function StudentExamWorkspace({ accessToken, fullName, pathname, onNavigate, onLogout }: Props) {
  const [exams, setExams] = useState<Exam[]>([]);
  const [active, setActive] = useState<{ exam: Exam; attempt: Attempt; questions: Question[] } | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState('');
  const [teacherWarning, setTeacherWarning] = useState('');
  const seenTeacherActions = useRef<Set<string>>(new Set());
  const [identityApproved, setIdentityApproved] = useState(false);
  const [cameraHealthy, setCameraHealthy] = useState(false);
  const handleCameraState = useCallback((ready: boolean) => setCameraHealthy(ready), []);
  const [routeOpeningId, setRouteOpeningId] = useState('');
  const kioskSessionFromUrl = new URLSearchParams(window.location.search).get('egKioskSession');
  const [securePreflightPassed, setSecurePreflightPassed] = useState(Boolean(kioskSessionFromUrl));
  const [kioskSessionVerified, setKioskSessionVerified] = useState(Boolean(kioskSessionFromUrl));

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${API}/api${path}`, {
      method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || 'Request failed.');
    return data;
  }, [accessToken]);

  const loadExams = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const data = await request('/exams/available');
      setExams(data.exams || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load exams.'); }
    finally { setLoading(false); }
  }, [request]);

  useEffect(() => { void loadExams(); }, [loadExams]);
  const handleTeacherWarning = useCallback((note: string) => setTeacherWarning(note), []);
  const handleTeacherEnded = useCallback((status: string) => {
    setFinished(status === 'voided' ? 'Your teacher ended this examination. Contact your teacher for details.' : 'Your examination has ended.');
    setActive(null);
    onNavigate('/student/dashboard');
    void loadExams();
  }, [loadExams, onNavigate]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const pollTeacherActions = async () => {
      try {
        const response = await fetch(`${API}/api/ai/proctoring/attempts/${active.attempt.id}/student-actions`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (!response.ok) return;
        const data = await response.json();
        if (stopped) return;
        if (data.status !== 'in_progress') {
          handleTeacherEnded(data.status);
          return;
        }
        for (const action of data.actions || []) {
          if (action.action_type === 'warning' && !seenTeacherActions.current.has(action.id)) {
            seenTeacherActions.current.add(action.id);
            handleTeacherWarning(action.note || 'Your teacher has sent you a warning. Please follow the examination rules.');
          }
        }
      } catch { /* Retry on the next poll; never unlock or alter the exam on network errors. */ }
    };
    void pollTeacherActions();
    const timer = window.setInterval(() => void pollTeacherActions(), 4000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [active?.attempt.id, accessToken, handleTeacherEnded, handleTeacherWarning]);


  const routeMatch = pathname.match(/^\/student\/exams\/([^/]+)\/(instructions|take)$/);
  const routeExamId = routeMatch?.[1];
  const routeStep = routeMatch?.[2];

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get('egKioskSession');
    if (!sessionId) { setKioskSessionVerified(true); return; }
    let cancelled = false;
    fetch('http://127.0.0.1:17831/status', { mode: 'cors', cache: 'no-store' })
      .then(response => { if (!response.ok) throw new Error('Windows Kiosk Agent is unavailable.'); return response.json(); })
      .then(data => {
        if (cancelled) return;
        if (data.activeSessionId !== sessionId) throw new Error('This exam window is not attached to the active Windows kiosk session.');
        setKioskSessionVerified(true);
        setSecurePreflightPassed(true);
      })
      .catch(error => { if (!cancelled) setError(error instanceof Error ? error.message : 'Could not verify the Windows kiosk session.'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const kioskSessionId = new URLSearchParams(window.location.search).get('egKioskSession');
    if (routeStep !== 'take' || !routeExamId || loading || active || busy || routeOpeningId === routeExamId) return;
    if (kioskSessionId && !kioskSessionVerified) return;
    if (!securePreflightPassed || (kioskSessionId ? !kioskSessionVerified : !document.fullscreenElement)) {
      setError('Secure Exam Mode is required. Return to the exam instructions and complete the device check before starting.');
      return;
    }
    const exam = exams.find(item => item.id === routeExamId);
    if (exam) { setRouteOpeningId(routeExamId); void openAttempt(exam); }
  }, [routeStep, routeExamId, loading, active, busy, exams, routeOpeningId, securePreflightPassed, kioskSessionVerified]);

  // Debounced autosave protects focused free-text answers if the timer expires.
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        for (const [questionId, answer] of Object.entries(answers)) {
          try {
            await request(`/exams/attempts/${active.attempt.id}/answers/${questionId}`, 'PUT', { answer });
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Answer could not be saved.');
          }
        }
      })();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [answers, active?.attempt.id, request]);

  async function prepareSecureExam(exam: Exam) {
    setBusy(true); setError('');
    try {
      if (!document.documentElement.requestFullscreen) throw new Error('This browser does not support required fullscreen exam mode. Use a supported, up-to-date browser on a school-approved device.');
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!document.fullscreenElement) throw new Error('Fullscreen could not be activated. Allow fullscreen and try again.');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not supported by this browser.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
      stream.getTracks().forEach(track => track.stop());
      setSecurePreflightPassed(true);
      onNavigate('/student/exams/' + exam.id + '/take');
    } catch (e) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setError(e instanceof Error ? e.message : 'Secure device check failed. Ask your teacher for help.');
    } finally { setBusy(false); }
  }

  async function openAttempt(exam: Exam) {
    setBusy(true); setError(''); setFinished(''); setTeacherWarning(''); seenTeacherActions.current.clear(); setIdentityApproved(false);
    try {
      if (exam.attempt_id && exam.attempt_status === 'in_progress') {
        const data = await request(`/exams/attempts/${exam.attempt_id}`);
        setActive({ exam, attempt: data.attempt, questions: data.questions });
      onNavigate('/student/exams/' + exam.id + '/take');
        const initial: Record<string, unknown> = {};
        for (const q of data.questions as Question[]) if (q.answer !== null && q.answer !== undefined) initial[q.id] = q.answer;
        setAnswers(initial);
      } else {
        const data = await request(`/exams/${exam.id}/start`, 'POST', {});
        setActive({ exam: data.exam, attempt: data.attempt, questions: data.questions });
      onNavigate('/student/exams/' + exam.id + '/take');
        const initial: Record<string, unknown> = {};
        for (const q of data.questions as Question[]) if (q.answer !== null && q.answer !== undefined) initial[q.id] = q.answer;
        setAnswers(initial);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start exam.'); }
    finally { setBusy(false); }
  }

  function saveAnswer(questionId: string, answer: unknown) {
    setAnswers(current => ({ ...current, [questionId]: answer }));
  }

  async function submit() {
    if (!active || busy) return;
    setBusy(true); setError('');
    try {
      for (const [questionId, answer] of Object.entries(answers)) {
        await request(`/exams/attempts/${active.attempt.id}/answers/${questionId}`, 'PUT', { answer });
      }
      const data = await request(`/exam-security/attempts/${active.attempt.id}/submit`, 'POST', {});
      setFinished(data.status === 'auto_submitted' ? 'Time expired. Your exam was submitted automatically.' : 'Your exam has been submitted.');
      setActive(null); onNavigate('/student/dashboard'); await loadExams();
    } catch (e) { setError(e instanceof Error ? e.message : 'Submission failed. Keep this page open and retry.'); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!active || !identityApproved) return;
    const stopContextMenu = (event: MouseEvent) => event.preventDefault();
    const stopClipboard = (event: ClipboardEvent) => event.preventDefault();
    const stopShortcuts = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ['c','x','v','p','s','u'].includes(key)) event.preventDefault();
    };
    document.addEventListener('contextmenu', stopContextMenu);
    document.addEventListener('copy', stopClipboard);
    document.addEventListener('cut', stopClipboard);
    document.addEventListener('paste', stopClipboard);
    document.addEventListener('keydown', stopShortcuts);
    return () => {
      document.removeEventListener('contextmenu', stopContextMenu);
      document.removeEventListener('copy', stopClipboard);
      document.removeEventListener('cut', stopClipboard);
      document.removeEventListener('paste', stopClipboard);
      document.removeEventListener('keydown', stopShortcuts);
    };
  }, [active, identityApproved]);

  if (active) return <div className="student-exam-shell">
    <LocalFaceMatch accessToken={accessToken} attemptId={active.attempt.id} onReviewPending={() => setIdentityApproved(false)} onApproved={(startedAt) => {
      void (async () => {
        // Require the managed Microsoft Edge profile; the local Agent will relaunch this exact profile in kiosk mode.
        if (!navigator.userAgent.includes('Edg/')) throw new Error('Open ExamGuard using the ExamGuard desktop shortcut in Microsoft Edge.');
        // Device identity comes from the loopback-only Windows Agent, never from a user-entered device ID.
        const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
        const challenge = Array.from(challengeBytes, value => value.toString(16).padStart(2, '0')).join('');
        const localResponse = await fetch(`http://127.0.0.1:17831/status?challenge=${challenge}`, { mode: 'cors', cache: 'no-store' });
        if (!localResponse.ok) throw new Error('ExamGuard Windows Kiosk Agent is not responding. Contact the school IT Teacher.');
        const localAgent = await localResponse.json();
        if (!localAgent.deviceId) throw new Error('This Windows PC is not enrolled in ExamGuard Kiosk Management.');
        if (!localAgent.challengeSignature) throw new Error('The local Agent could not prove this school device identity.');
        const kiosk = await request('/kiosk/sessions/start', 'POST', { attemptId: active.attempt.id, deviceId: localAgent.deviceId, challenge, challengeSignature: localAgent.challengeSignature });
        const sessionId = kiosk.session?.id;
        if (!sessionId) throw new Error('The server did not create a kiosk session.');
        // Wait for the local Agent to receive the signed lease and enter kiosk mode.
        let kioskReady = false;
        for (let i = 0; i < 60; i++) {
          const statusResponse = await fetch('http://127.0.0.1:17831/status', { mode: 'cors', cache: 'no-store' });
          if (statusResponse.ok) {
            const status = await statusResponse.json();
            if (status.activeSessionId === sessionId) { kioskReady = true; break; }
          }
          await new Promise(resolve => window.setTimeout(resolve, 500));
        }
        if (!kioskReady) throw new Error('Windows Kiosk did not confirm the exam session. Do not continue; ask the IT Teacher to check the enrolled PC.');
        const data = await request(`/exams/attempts/${active.attempt.id}`);
        if (data.identityApprovalRequired) throw new Error('Teacher approval is not yet available.');
        const initial: Record<string, unknown> = {};
        for (const q of data.questions as Question[]) if (q.answer !== null && q.answer !== undefined) initial[q.id] = q.answer;
        setAnswers(initial);
        setActive(current => current ? { ...current, attempt: { ...data.attempt, started_at: startedAt }, questions: data.questions } : current);
        setIdentityApproved(true);
      })().catch(e => setError(e instanceof Error ? e.message : 'Could not activate the approved exam and Windows kiosk.'));
    }} />
    {identityApproved && <LocalProctorMonitor attemptId={active.attempt.id} accessToken={accessToken} onCameraState={handleCameraState} />}
    {identityApproved && <ExamGuardMonitor attemptId={active.attempt.id} accessToken={accessToken} startedAt={active.attempt.started_at} durationMinutes={active.exam.duration_minutes} apiBaseUrl={API} onFinished={status => { setFinished(status === 'voided' ? 'Your attempt was ended after a second integrity incident.' : 'Your examination has been submitted.'); setActive(null); onNavigate('/student/dashboard'); void loadExams(); }} />}
    <main className="student-exam-content"><div className="student-exam-heading"><div><span className="eyebrow">SECURE EXAMINATION</span><h1>{active.exam.title}</h1><p>{active.exam.instructions || 'Read each question carefully and submit before the timer ends.'}</p></div><button className="primary" onClick={submit} disabled={busy || !identityApproved || !cameraHealthy}>Submit exam</button></div>
      {error && <div className="error">{error}</div>}
      {teacherWarning && <div className="notice" role="alert"><b>Teacher warning</b><p>{teacherWarning}</p></div>}
      {!identityApproved ? <div className="notice">Your exam questions are locked until your teacher confirms the SDMS identity check. Keep the camera page open or contact your supervisor.</div> : !cameraHealthy ? <div className="notice">Camera connection lost. Your exam questions are locked until your teacher requests a reconnect and you confirm camera access. The exam timer continues.</div> : <>{active.questions.map((q, index) => <section className="student-question" key={q.id}><div className="student-question-meta"><b>Question {index + 1}</b><span>{q.points} points</span></div><h2>{q.prompt}</h2>
        {Array.isArray(q.options) && q.options.length > 0 ? <div className="student-options">{q.options.map((option: any, i) => { const value = typeof option === 'string' ? option : String(option.value ?? option.id ?? option.label ?? i); const label = typeof option === 'string' ? option : String(option.label ?? option.text ?? value); return <label key={value}><input type={q.question_type === 'multiple_choice' ? 'checkbox' : 'radio'} name={q.id} checked={q.question_type === 'multiple_choice' ? Array.isArray(answers[q.id]) && (answers[q.id] as unknown[]).includes(value) : answers[q.id] === value} onChange={e => { if (q.question_type === 'multiple_choice') { const prev = Array.isArray(answers[q.id]) ? answers[q.id] as string[] : []; void saveAnswer(q.id, e.target.checked ? [...prev, value] : prev.filter(x => x !== value)); } else void saveAnswer(q.id, value); }} /><span>{label}</span></label>; })}</div> : <textarea value={String(answers[q.id] ?? '')} onChange={e => { setAnswers(current => ({ ...current, [q.id]: e.target.value })); }}  placeholder="Type your answer here…" rows={4} />}
      </section>)}
      <button className="primary full" onClick={submit} disabled={busy || !identityApproved || !cameraHealthy}>Submit examination</button></>}
    </main>
  </div>;

  const selectedExam = routeExamId ? exams.find(exam => exam.id === routeExamId) : undefined;
  const showInstructions = routeStep === 'instructions';

  return <div className="student-workspace">
    <header className="student-workspace-header">
      <BrandLogo size="sm" />
      <nav className="student-route-nav">
        <button className={pathname === '/student/dashboard' ? 'active' : ''} onClick={() => onNavigate('/student/dashboard')}>Dashboard</button>
        <button className={pathname === '/student/exams' || showInstructions ? 'active' : ''} onClick={() => onNavigate('/student/exams')}>My exams</button>
      </nav>
      <div className="student-user"><span>{fullName}</span><button className="logout" onClick={onLogout}><LogOut size={16}/> Sign out</button></div>
    </header>
    <main className="student-workspace-content">
      {showInstructions ? <>
        <span className="eyebrow">EXAMINATION INSTRUCTIONS</span><h1>{selectedExam?.title || 'Examination details'}</h1>
        <p>Review these details before entering the secure examination.</p>
        {error && <div className="error">{error}</div>}
        {loading ? <p>Loading examination…</p> : selectedExam ? <section className="student-instructions-card">
          <div className="student-instructions-row"><Clock3/><div><b>Duration</b><span>{selectedExam.duration_minutes} minutes</span></div></div>
          <div className="student-instructions-copy"><b>Instructions from your teacher</b><p>{selectedExam.instructions || 'Read each question carefully. Your answers are saved as you work. Submit your examination before the timer ends.'}</p></div>
          <div className="student-instructions-copy"><b>Before you begin</b><ul><li>Use a stable internet connection and keep this page open.</li><li>Allow camera access for identity verification.</li><li>Complete the examination independently.</li><li>Your answers will be submitted when the timer expires.</li></ul></div>
          <div className="secure-preflight-notice"><b>Secure Exam Mode is required</b><p>Before continuing, ExamGuard checks camera access and enters fullscreen. Keep this page open throughout the examination. Your browser cannot block every other app or device.</p></div><button className="primary" onClick={() => void prepareSecureExam(selectedExam)} disabled={busy || Boolean(selectedExam.attempt_status && selectedExam.attempt_status !== 'in_progress')}>{busy ? 'Checking device…' : selectedExam.attempt_status === 'in_progress' ? 'Resume in Secure Exam Mode' : selectedExam.attempt_status ? 'Already completed' : 'Run device check and begin'}</button>
        </section> : <div className="student-empty">This examination is not available.</div>}
      </> : <>
        <span className="eyebrow">{pathname === '/student/exams' ? 'YOUR EXAMINATIONS' : 'STUDENT OVERVIEW'}</span>
        <h1>{pathname === '/student/exams' ? 'My examinations' : 'Welcome, ' + fullName}</h1>
        <p>{pathname === '/student/exams' ? 'Review available examinations and their instructions.' : 'Your examination workspace. Select an exam when your teacher makes it available.'}</p>
        {error && <div className="error">{error}</div>}{finished && <div className="notice">{finished}</div>}
        {loading ? <p>Loading examinations…</p> : exams.length === 0 ? <div className="student-empty"><BookOpenCheck size={28}/><b>No examinations available</b><span>Your school has not published an exam for you yet.</span></div> : <div className="student-exam-list">{exams.map(exam => <article className="student-exam-card" key={exam.id}><div className="student-exam-card-icon"><BookOpenCheck/></div><div className="student-exam-card-body"><h2>{exam.title}</h2><p>{exam.instructions || 'Online examination'}</p><span><Clock3 size={14}/> {exam.duration_minutes} minutes</span></div><button className="primary" onClick={() => onNavigate('/student/exams/' + exam.id + '/instructions')} disabled={busy || Boolean(exam.attempt_status && exam.attempt_status !== 'in_progress')}>{exam.attempt_status === 'in_progress' ? 'Resume exam' : exam.attempt_status ? 'Completed' : 'View instructions'}</button></article>)}</div>}
      </>}
    </main>
  </div>;
}
