import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Sparkles, XCircle } from 'lucide-react';

type Attempt = {
  attempt_id: string; student_name: string; sdms_code: string; exam_title: string;
  status: string; submitted_at: string | null; review_id?: string | null;
  ai_review_status?: string | null; suggested_score?: string | number | null;
  max_score?: string | number | null;
};
type GradeItem = { questionId: string; points: number; awarded: number; feedback: string; confidence: number };
type Review = { id: string; status: string; suggested_score: number | string; max_score: number | string; question_results: GradeItem[]; model: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function AIAutoMarkingPanel({ accessToken }: { accessToken: string }) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [selected, setSelected] = useState<Attempt | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${API}/api/ai${path}`, {
      method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || 'AI grading request failed.');
    return data;
  }, [accessToken]);

  const load = useCallback(async () => {
    setError('');
    try { const data = await request('/grading/attempts'); setAttempts(data.attempts || []); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load submitted attempts.'); }
  }, [request]);

  useEffect(() => { void load(); }, [load]);

  async function suggest(attempt: Attempt) {
    setBusy(true); setError(''); setNotice(''); setSelected(attempt); setReview(null);
    try { const data = await request(`/grading/attempts/${attempt.attempt_id}/suggest`, 'POST', {}); setReview(data.review); setNotice('AI marking suggestion is ready. Review every question before approving.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'AI marking could not be completed.'); }
    finally { setBusy(false); }
  }

  async function decide(decision: 'approved' | 'rejected') {
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`/grading/attempts/${selected.attempt_id}/decision`, 'PATCH', { decision });
      setNotice(decision === 'approved' ? 'Marks approved and saved to the examination result.' : 'AI suggestion rejected. No marks were changed.');
      setReview(null); setSelected(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save teacher decision.'); }
    finally { setBusy(false); }
  }

  return <section className="form-panel" style={{ marginTop: 24 }}>
    <div className="panel-icon"><Sparkles /></div>
    <h2>AI automatic marking</h2>
    <p>AI suggests marks for submitted exams. Objective questions are checked against the answer key; written answers are assessed against the teacher's reference answer. Nothing is finalized until a teacher approves it.</p>
    {error && <div className="error">{error}</div>}
    {notice && <div className="notice">{notice}</div>}
    <button className="copy-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> Refresh submissions</button>
    {attempts.length === 0 ? <p>No submitted examinations are waiting for marking.</p> : <div className="stack" style={{ marginTop: 14 }}>
      {attempts.map(attempt => <div key={attempt.attempt_id} className="credential-box">
        <b>{attempt.student_name} · {attempt.sdms_code}</b>
        <p>{attempt.exam_title} · {attempt.status}</p>
        {attempt.ai_review_status === 'pending' && <small>AI suggestion waiting for teacher review.</small>}
        {attempt.ai_review_status === 'approved' && <small>AI suggestion approved · {attempt.suggested_score}/{attempt.max_score}</small>}
        <button className="primary full" disabled={busy || attempt.ai_review_status === 'approved'} onClick={() => void suggest(attempt)}>
          <Sparkles size={16}/>{attempt.ai_review_status === 'pending' ? 'Regenerate AI suggestion' : 'Generate AI marks'}
        </button>
      </div>)}
    </div>}
    {review && <div className="credential-box" style={{ marginTop: 16 }}>
      <b>Suggested total: {review.suggested_score} / {review.max_score}</b>
      <small>Model: {review.model}. AI output is advisory and may be wrong.</small>
      {review.question_results.map((item, index) => <div key={item.questionId} className="credential-row" style={{ display: 'block', marginTop: 10 }}>
        <b>Question {index + 1}: {item.awarded} / {item.points}</b>
        <p>{item.feedback}</p>
        <small>Confidence: {Math.round(item.confidence * 100)}%</small>
      </div>)}
      <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button className="primary" disabled={busy} onClick={() => void decide('approved')}><CheckCircle2 size={16}/> Approve marks</button>
        <button className="copy-button" disabled={busy} onClick={() => void decide('rejected')}><XCircle size={16}/> Reject</button>
      </div>
    </div>}
  </section>;
}
