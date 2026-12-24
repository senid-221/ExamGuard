import { useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';

type Document = {
  id: string; fileName: string; fileSizeBytes: number; createdAt: string;
  subjectName?: string; title?: string; gradeLevel?: string;
  publisher?: string; edition?: string; sourcePlatform?: string;
  sourceUrl?: string; curriculumVersion?: string; unitTopics?: string;
};
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function TeacherBookLibrary({ accessToken }: { accessToken: string }) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };

  async function refresh() {
    setBusy(true); setError('');
    try {
      const response = await fetch(API + '/api/teacher-library/documents', { headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load the shared textbook catalog.');
      setDocuments(data.documents ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load textbooks.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void refresh(); }, [accessToken]);

  return <section className="dashboard-module teacher-book-library">
    <div className="module-heading"><span className="module-icon"><BookOpen size={19}/></span><div className="module-heading-copy"><h2>Official Textbook Library</h2><p>Approved Rwanda curriculum resources are classified centrally. AI Exam Assistant automatically selects the relevant book for your subject, class, topic and unit.</p></div><button type="button" className="text-button" onClick={()=>void refresh()} disabled={busy} aria-label="Refresh textbook library"><RefreshCw size={16}/></button></div>
    {error && <div className="error">{error}</div>}
 feat/unified-blue-dashboard-design
    <label className="teacher-subject-field"><b>Subject</b><select value={subjectId} onChange={e=>setSubjectId(e.target.value)}>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <div className="teacher-book-upload"><label><b>Add a textbook (PDF, max 12 MB)</b><input type="file" accept="application/pdf,.pdf" disabled={busy || !subjectId} onChange={e=>{void upload(e.target.files?.[0]); e.currentTarget.value='';}}/></label><small>Books are stored in the institution library and are visible only to the teacher who uploaded them.</small></div>
    <div className="teacher-book-list">{currentDocs.map(doc=><div className="teacher-book-row" key={doc.id}><BookOpen size={17}/><span><b>{doc.fileName}</b><small>{(doc.fileSizeBytes/1024/1024).toFixed(1)} MB</small></span><button type="button" className="text-button" disabled={busy} onClick={()=>void remove(doc.id)} aria-label="Delete book"><Trash2 size={16}/></button></div>)}{!currentDocs.length&&<p className="muted">No textbooks have been added for this subject yet.</p>}</div>
    <div className="teacher-class-picker"><h3><BrainCircuit size={17}/> Generate questions with AI using textbooks</h3>
      <div className="teacher-prep-settings"><label><b>Topic</b><input value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Algebra"/></label><label><b>Unit</b><input value={unit} onChange={e=>setUnit(e.target.value)} placeholder="e.g. Linear equations"/></label></div>
      <div className="teacher-prep-settings"><label><b>Number of questions</b><input type="number" min={1} max={30} value={count} onChange={e=>setCount(Math.max(1,Math.min(30,Number(e.target.value))))}/></label><label><b>Difficulty</b><select value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label></div>
      <div className="teacher-shuffle-options"><b>Question types</b>{[['multiple_choice','Multiple choice'],['true_false','True / False'],['short_answer','Short answer'],['essay','Essay']].map(([value,label])=><label key={value}><input type="checkbox" checked={types.includes(value)} onChange={e=>setTypes(old=>e.target.checked?[...old,value]:old.filter(v=>v!==value))}/>{label}</label>)}</div>
      <button type="button" className="primary" disabled={busy || !topic.trim() || !unit.trim() || !currentDocs.length || !types.length} onClick={()=>void generate()}>{busy?<><RefreshCw size={16}/> Please wait…</>:<><BrainCircuit size={16}/> Generate textbook-based questions with AI</>}</button>
    </div>
    {draft && <div className="teacher-ai-draft"><h3>AI draft — review before use</h3><p className="muted">Sources used: {sources.join(', ')}. This is a draft and will not be sent to students.</p><textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={18} spellCheck={false}/><button type="button" className="text-button" onClick={()=>navigator.clipboard?.writeText(draft)}>Copy draft</button></div>}
=======
    {busy ? <p className="muted">Loading approved textbook catalog…</p> : documents.length ? <div className="teacher-book-list">{documents.map(doc=><div className="teacher-book-row" key={doc.id}><BookOpen size={17}/><span><b>{doc.title || doc.fileName}</b><small>{doc.subjectName || 'Subject not classified'}{doc.gradeLevel ? ' · ' + doc.gradeLevel : ''} · {doc.sourcePlatform || 'Approved source'} · {(doc.fileSizeBytes/1024/1024).toFixed(1)} MB</small>{doc.unitTopics && <small>Units/topics: {doc.unitTopics}</small>}{doc.sourceUrl && <small><a href={doc.sourceUrl} target="_blank" rel="noreferrer">View official source</a></small>}</span></div>)}</div> : <p className="muted">No approved textbooks have been classified for your institution yet. The Platform Admin is responsible for adding official resources.</p>}
    <p className="muted">You do not need to select or upload a textbook here. Start a conversation in AI Exam Assistant and it will find the matching resource automatically.</p>
 main
  </section>;
}
