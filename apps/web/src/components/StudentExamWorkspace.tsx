import { useCallback, useEffect, useState } from 'react';
import { BookOpenCheck, Clock3, LogOut, ShieldCheck } from 'lucide-react';
import { ExamGuardMonitor } from './ExamGuardMonitor';
import { LocalFaceMatch } from './LocalFaceMatch';
import { LocalProctorMonitor } from './LocalProctorMonitor';

type Exam = { id: string; title: string; instructions: string | null; duration_minutes: number; attempt_id: string | null; attempt_status: string | null; started_at: string | null };
type Question = { id: string; question_type: string; prompt: string; options: unknown; points: number; position: number; answer?: unknown };
type Attempt = { id: string; started_at: string; status: string };
type Props = { accessToken: string; fullName: string; onLogout: () => void };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function StudentExamWorkspace({ accessToken, fullName, onLogout }: Props) {
  const [exams, setExams] = useState<Exam[]>([]);
  const [active, setActive] = useState<{ exam: Exam; attempt: Attempt; questions: Question[] } | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState('');
  const [identityApproved, setIdentityApproved] = useState(false);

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

  async function openAttempt(exam: Exam) {
    setBusy(true); setError(''); setFinished(''); setIdentityApproved(false);
    try {
      if (exam.attempt_id && exam.attempt_status === 'in_progress') {
        const data = await request(`/exams/attempts/${exam.attempt_id}`);
        setActive({ exam, attempt: data.attempt, questions: data.questions });
        const initial: Record<string, unknown> = {};
        for (const q of data.questions as Question[]) if (q.answer !== null && q.answer !== undefined) initial[q.id] = q.answer;
        setAnswers(initial);
      } else {
        const data = await request(`/exams/${exam.id}/start`, 'POST', {});
        setActive({ exam: data.exam, attempt: data.attempt, questions: data.questions });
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
      setActive(null); await loadExams();
    } catch (e) { setError(e instanceof Error ? e.message : 'Submission failed. Keep this page open and retry.'); }
    finally { setBusy(false); }
  }

  if (active) return <div className="student-exam-shell">
    <LocalFaceMatch accessToken={accessToken} attemptId={active.attempt.id} onReviewPending={() => setIdentityApproved(false)} onApproved={(startedAt) => {
      void request(`/exams/attempts/${active.attempt.id}`).then(data => {
        if (data.identityApprovalRequired) throw new Error('Teacher approval is not yet available.');
        const initial: Record<string, unknown> = {};
        for (const q of data.questions as Question[]) if (q.answer !== null && q.answer !== undefined) initial[q.id] = q.answer;
        setAnswers(initial);
        setActive(current => current ? { ...current, attempt: { ...data.attempt, started_at: startedAt }, questions: data.questions } : current);
        setIdentityApproved(true);
      }).catch(e => setError(e instanceof Error ? e.message : 'Could not load approved exam questions.'));
    }} />
    {identityApproved && <LocalProctorMonitor attemptId={active.attempt.id} accessToken={accessToken} />}
    {identityApproved && <ExamGuardMonitor attemptId={active.attempt.id} accessToken={accessToken} startedAt={active.attempt.started_at} durationMinutes={active.exam.duration_minutes} apiBaseUrl={API} onFinished={status => { setFinished(status === 'voided' ? 'Your attempt was ended after a second integrity incident.' : 'Your examination has been submitted.'); setActive(null); void loadExams(); }} />}
    <main className="student-exam-content"><div className="student-exam-heading"><div><span className="eyebrow">SECURE EXAMINATION</span><h1>{active.exam.title}</h1><p>{active.exam.instructions || 'Read each question carefully and submit before the timer ends.'}</p></div><button className="primary" onClick={submit} disabled={busy || !identityApproved}>Submit exam</button></div>
      {error && <div className="error">{error}</div>}
      {!identityApproved ? <div className="notice">Your exam questions are locked until your teacher confirms the SDMS identity check. Keep the camera page open or contact your supervisor.</div> : <>{active.questions.map((q, index) => <section className="student-question" key={q.id}><div className="student-question-meta"><b>Question {index + 1}</b><span>{q.points} points</span></div><h2>{q.prompt}</h2>
        {Array.isArray(q.options) && q.options.length > 0 ? <div className="student-options">{q.options.map((option: any, i) => { const value = typeof option === 'string' ? option : String(option.value ?? option.id ?? option.label ?? i); const label = typeof option === 'string' ? option : String(option.label ?? option.text ?? value); return <label key={value}><input type={q.question_type === 'multiple_choice' ? 'checkbox' : 'radio'} name={q.id} checked={q.question_type === 'multiple_choice' ? Array.isArray(answers[q.id]) && (answers[q.id] as unknown[]).includes(value) : answers[q.id] === value} onChange={e => { if (q.question_type === 'multiple_choice') { const prev = Array.isArray(answers[q.id]) ? answers[q.id] as string[] : []; void saveAnswer(q.id, e.target.checked ? [...prev, value] : prev.filter(x => x !== value)); } else void saveAnswer(q.id, value); }} /><span>{label}</span></label>; })}</div> : <textarea value={String(answers[q.id] ?? '')} onChange={e => { setAnswers(current => ({ ...current, [q.id]: e.target.value })); }}  placeholder="Type your answer here…" rows={4} />}
      </section>)}
      <button className="primary full" onClick={submit} disabled={busy || !identityApproved}>Submit examination</button></>}
    </main>
  </div>;

  return <div className="student-workspace"><header className="student-workspace-header"><div className="auth-brand"><span><ShieldCheck/></span><div><b>ExamGuard</b><small>STUDENT WORKSPACE</small></div></div><div className="student-user"><span>{fullName}</span><button className="logout" onClick={onLogout}><LogOut size={16}/> Sign out</button></div></header><main className="student-workspace-content"><span className="eyebrow">YOUR EXAMINATIONS</span><h1>Available exams</h1><p>Choose an examination when your teacher makes it available.</p>{error && <div className="error">{error}</div>}{finished && <div className="notice">{finished}</div>}
    {loading ? <p>Loading examinations…</p> : exams.length === 0 ? <div className="student-empty"><BookOpenCheck size={28}/><b>No examinations available</b><span>Your school has not published an exam for you yet.</span></div> : <div className="student-exam-list">{exams.map(exam => <article className="student-exam-card" key={exam.id}><div className="student-exam-card-icon"><BookOpenCheck/></div><div className="student-exam-card-body"><h2>{exam.title}</h2><p>{exam.instructions || 'Online examination'}</p><span><Clock3 size={14}/> {exam.duration_minutes} minutes</span></div><button className="primary" onClick={() => void openAttempt(exam)} disabled={busy || Boolean(exam.attempt_status && exam.attempt_status !== 'in_progress')}>{exam.attempt_status === 'in_progress' ? 'Resume exam' : exam.attempt_status ? 'Completed' : 'Start exam'}</button></article>)}</div>}
  </main></div>;
}
