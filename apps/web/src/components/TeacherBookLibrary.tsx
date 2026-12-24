import { useEffect, useState } from 'react';
import { BookOpen, BrainCircuit, RefreshCw } from 'lucide-react';

type Subject = { id: string; name: string };
type Document = {
  id: string; subjectId: string; fileName: string; fileSizeBytes: number;
  createdAt: string; subjectName?: string; title?: string; gradeLevel?: string;
  publisher?: string; edition?: string;
};
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function TeacherBookLibrary({ accessToken }: { accessToken: string }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [documents, setDocuments] = useState<Document[]>([]);
  const [topic, setTopic] = useState('');
  const [unit, setUnit] = useState('');
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState('medium');
  const [types, setTypes] = useState<string[]>(['multiple_choice','short_answer']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };

  async function refresh() {
    const response = await fetch(API + '/api/teacher-library/documents', { headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || 'Could not load the shared textbook catalog.');
    setDocuments(data.documents ?? []);
  }

  useEffect(() => {
    void Promise.all([
      refresh(),
      fetch(API + '/api/teacher-workspace/options', { headers }).then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load subjects.');
        setSubjects(data.subjects ?? []);
        if (data.subjects?.[0]?.id) setSubjectId(data.subjects[0].id);
      })
    ]).catch(e => setError(e instanceof Error ? e.message : 'Could not load teacher resources.'));
  }, [accessToken]);

  async function generate() {
    setBusy(true); setError(''); setDraft('');
    try {
      const selected = documents.filter(d => d.subjectId === subjectId).slice(0, 5);
      if (!selected.length) throw new Error('No approved textbooks are available for this subject yet. Contact your Platform Admin.');
      const response = await fetch(API + '/api/teacher-library/generate-questions', {
        method: 'POST', headers,
        body: JSON.stringify({ subjectId, topic, unit, documentIds: selected.map(d => d.id), questionCount: count, questionTypes: types, difficulty })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || data.status || 'AI could not generate questions.');
      setDraft(JSON.stringify(data.draft, null, 2));
      setSources(data.groundedIn ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'AI generation failed.'); }
    finally { setBusy(false); }
  }

  const currentDocs = documents.filter(d => d.subjectId === subjectId);
  return <section className="dashboard-module teacher-book-library">
    <div className="module-heading"><span className="module-icon"><BookOpen size={19}/></span><div className="module-heading-copy"><h2>Shared Textbook Library</h2><p>Browse approved textbooks stored centrally in ExamGuard. AI can access these books when preparing examination drafts.</p></div></div>
    {error && <div className="error">{error}</div>}
    <label className="teacher-subject-field"><b>Subject</b><select value={subjectId} onChange={e=>setSubjectId(e.target.value)}>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <div className="teacher-book-list">{currentDocs.map(doc=><div className="teacher-book-row" key={doc.id}><BookOpen size={17}/><span><b>{doc.title || doc.fileName}</b><small>{doc.gradeLevel ? doc.gradeLevel + ' · ' : ''}{doc.subjectName || ''} · {(doc.fileSizeBytes/1024/1024).toFixed(1)} MB</small></span></div>)}{!currentDocs.length&&<p className="muted">No approved textbooks are available for this subject yet. Contact your Platform Admin.</p>}</div>
    <p className="muted">AI generation can use up to five textbooks at a time.</p>
    <div className="teacher-class-picker"><h3><BrainCircuit size={17}/> Generate questions with AI using shared textbooks</h3>
      <div className="teacher-prep-settings"><label><b>Topic</b><input value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Algebra"/></label><label><b>Unit</b><input value={unit} onChange={e=>setUnit(e.target.value)} placeholder="e.g. Linear equations"/></label></div>
      <div className="teacher-prep-settings"><label><b>Number of questions</b><input type="number" min={1} max={30} value={count} onChange={e=>setCount(Math.max(1,Math.min(30,Number(e.target.value))))}/></label><label><b>Difficulty</b><select value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label></div>
      <div className="teacher-shuffle-options"><b>Question types</b>{[['multiple_choice','Multiple choice'],['true_false','True / False'],['short_answer','Short answer'],['essay','Essay']].map(([value,label])=><label key={value}><input type="checkbox" checked={types.includes(value)} onChange={e=>setTypes(old=>e.target.checked?[...old,value]:old.filter(v=>v!==value))}/>{label}</label>)}</div>
      <button type="button" className="primary" disabled={busy || !topic.trim() || !unit.trim() || !currentDocs.length || !types.length} onClick={()=>void generate()}>{busy?<><RefreshCw size={16}/> Please wait…</>:<><BrainCircuit size={16}/> Generate textbook-based questions with AI</>}</button>
    </div>
    {draft && <div className="teacher-ai-draft"><h3>AI draft — review before use</h3><p className="muted">Sources used: {sources.join(', ')}. This is a draft and will not be sent to students.</p><textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={18} spellCheck={false}/><button type="button" className="text-button" onClick={()=>navigator.clipboard?.writeText(draft)}>Copy draft</button></div>}
  </section>;
}
