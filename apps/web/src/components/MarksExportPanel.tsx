import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';

type ExamOption = { id: string; title: string; status: string };
type Props = { accessToken: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function MarksExportPanel({ accessToken }: Props) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/api/results/exams`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load examinations.');
        if (!cancelled) { setExams(data.exams || []); setExamId(data.exams?.[0]?.id || ''); }
      })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load examinations.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accessToken]);

  async function download() {
    setDownloading(true); setError(''); setNotice('');
    try {
      const query = examId ? `?examId=${encodeURIComponent(examId)}` : '';
      const response = await fetch(`${API}/api/results/export.xlsx${query}`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || data.error || 'Excel export failed.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'ExamGuard-Student-Marks.xlsx';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice('Excel marks sheet downloaded successfully.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not export marks.'); }
    finally { setDownloading(false); }
  }

  return <section className="form-panel" style={{marginTop:24}}>
    <div className="panel-icon"><FileSpreadsheet/></div>
    <h2>Export student marks</h2>
    <p>Download one Excel worksheet containing each student's SDMS code, name, examination, marks, total marks, percentage, submission status and submission date.</p>
    {error && <div className="error">{error}</div>}
    {notice && <div className="notice">{notice}</div>}
    <label>Examination
      <select value={examId} onChange={e => setExamId(e.target.value)} disabled={loading || exams.length === 0}>
        {exams.length === 0 && <option value="">No examinations available</option>}
        {exams.map(exam => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
      </select>
    </label>
    <button className="primary full" onClick={() => void download()} disabled={loading || downloading || exams.length === 0}>
      <Download size={17}/>{downloading ? 'Preparing Excel…' : 'Export marks to Excel'}
    </button>
    <small>Students who have not attempted the selected exam are included with a “not_started” status. Marks remain blank until grading is completed.</small>
  </section>;
}
