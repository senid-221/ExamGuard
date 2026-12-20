import { useCallback, useEffect, useState } from 'react';

type Review = { id: string; student_name: string; sdms_code: string; exam_title: string; match_result: string; status: string; created_at: string; teacher_note: string | null };
type Props = { accessToken: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function IdentityReviewPanel({ accessToken }: Props) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API}/api/identity/match-reviews`, { headers: { Authorization: `Bearer ${accessToken}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load identity reviews.');
      setReviews(data.reviews || []); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load identity reviews.'); }
  }, [accessToken]);
  useEffect(() => { void load(); }, [load]);

  async function decide(reviewId: string, decision: 'approved' | 'rejected' | 'needs_rescan') {
    setBusyId(reviewId); setError('');
    try {
      const response = await fetch(`${API}/api/identity/match-reviews/${reviewId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save teacher decision.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save decision.'); }
    finally { setBusyId(''); }
  }

  return <section className="form-panel" style={{marginTop:24}}>
    <div className="panel-icon"><span>✓</span></div>
    <h2>Student identity review</h2>
    <p>Review AI-assisted identity results. Do not reject a student based only on an uncertain automated comparison; speak with the student and follow school procedures.</p>
    {error && <div className="error">{error}</div>}
    <button className="copy-button" onClick={() => void load()}>Refresh review queue</button>
    {reviews.length === 0 ? <p>No identity reviews yet.</p> : reviews.map(review => <article key={review.id} style={{borderTop:'1px solid #e5e7eb',padding:'14px 0',marginTop:12}}>
      <b>{review.student_name} · {review.sdms_code}</b>
      <p>{review.exam_title} — {review.match_result.replace(/_/g,' ')}</p>
      <small>Status: {review.status} · {new Date(review.created_at).toLocaleString()}</small>
      {['pending','rejected'].includes(review.status) && <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
      {review.status === 'pending' && <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
        <button className="primary" disabled={Boolean(busyId)} onClick={() => void decide(review.id,'approved')}>Confirm identity</button>
        <button className="copy-button" disabled={Boolean(busyId)} onClick={() => void decide(review.id,'needs_rescan')}>Request another scan</button>
        <button className="copy-button" disabled={Boolean(busyId)} onClick={() => void decide(review.id,'rejected')}>Cannot verify</button>
      </div>}
      {review.teacher_note && <small>Teacher note: {review.teacher_note}</small>}
    </article>)}
  </section>;
}
