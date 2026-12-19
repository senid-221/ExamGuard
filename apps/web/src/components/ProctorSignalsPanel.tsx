import { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw } from 'lucide-react';

type Signal = { id: string; event_type: string; confidence: number | string; detail: string | null; created_at: string; student_name: string; sdms_code: string; exam_title: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const labels: Record<string,string> = { no_face: 'Face not visible', multiple_faces: 'Multiple faces detected', gaze_away: 'Possible looking away', head_turned_away: 'Head turned away' };

export function ProctorSignalsPanel({ accessToken }: { accessToken: string }) {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setError('');
    try {
      const response = await fetch(`${API}/api/ai/proctoring/signals`, { headers: { Authorization: `Bearer ${accessToken}` } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load proctoring signals.');
      setSignals(data.signals || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load proctoring signals.'); }
    finally { setLoading(false); }
  }, [accessToken]);
  useEffect(() => { void load(); }, [load]);
  return <section className="form-panel" style={{ marginTop: 24 }}>
    <div className="panel-icon"><Eye /></div>
    <h2>AI-assisted exam integrity signals</h2>
    <p>Review camera-derived events. Looking-away and head-direction signals are approximate indicators, not proof of cheating. No automatic punishment is applied.</p>
    {error && <div className="error">{error}</div>}
    <button className="copy-button" onClick={() => void load()}><RefreshCw size={15}/> Refresh signals</button>
    {loading ? <p>Loading signals…</p> : signals.length === 0 ? <p>No camera signals have been recorded.</p> : <div className="stack" style={{ marginTop: 14 }}>
      {signals.map(signal => <div className="credential-box" key={signal.id}>
        <b>{signal.student_name} · {signal.sdms_code}</b>
        <p>{signal.exam_title}</p>
        <div className="credential-row"><strong>{labels[signal.event_type] || signal.event_type}</strong><span>{Math.round(Number(signal.confidence) * 100)}% signal confidence</span></div>
        {signal.detail && <small>{signal.detail}</small>}
        <small>{new Date(signal.created_at).toLocaleString()}</small>
      </div>)}
    </div>}
  </section>;
}
