import { useEffect, useState } from 'react';
import { ClipboardList, Plus, Trash2, Save, Send, RefreshCw } from 'lucide-react';

type Subject = { id: string; name: string };
type SchoolClass = { id: string; name: string; parentId: string | null; grade: number };
type Student = { id: string; fullName: string; sdmsCode: string | null };
type Question = { type: 'single_choice'|'multiple_choice'|'true_false'|'short_answer'|'essay'; prompt: string; options: string[]; answerKey: unknown; points: number };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const blankQuestion = (): Question => ({ type: 'single_choice', prompt: '', options: ['', '', '', ''], answerKey: '', points: 1 });

export function TeacherExamBuilder({ accessToken }: { accessToken: string }) {
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [classIds, setClassIds] = useState<string[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [questions, setQuestions] = useState<Question[]>([blankQuestion()]);
  const [aiJson, setAiJson] = useState('');
  const [exams, setExams] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState<'create' | 'mine' | 'published'>('create');

  async function loadExams() {
    const r = await fetch(API + '/api/teacher-exams', { headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || d.error || 'Could not load exams.');
    setExams(d.exams ?? []);
  }
  useEffect(() => {
    Promise.all([
      fetch(API + '/api/teacher-workspace/options', { headers }).then(async r => {
        const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || d.error || 'Could not load classes.');
        setSubjects(d.subjects ?? []); setClasses(d.classes ?? []); setSubjectId(d.subjects?.[0]?.id ?? '');
      }),
      loadExams()
    ]).catch(e => setError(e instanceof Error ? e.message : 'Could not load exam builder.'));
  }, [accessToken]);

  async function loadStudents() {
    setBusy(true); setError('');
    try {
      const r = await fetch(API + '/api/teacher-workspace/students', { method: 'POST', headers, body: JSON.stringify({ classIds }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || d.error || 'Could not load students.');
      setStudents(d.students ?? []); setStudentIds((d.students ?? []).map((s: Student) => s.id));
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not load students.'); }
    finally { setBusy(false); }
  }
  function updateQuestion(index: number, patch: Partial<Question>) {
    setQuestions(old => old.map((q, i) => i === index ? { ...q, ...patch } : q));
  }
  function importAiDraft() {
    try {
      const parsed = JSON.parse(aiJson);
      const raw = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(raw) || !raw.length) throw new Error('Nta bibazo bibonetse muri AI draft.');
      const imported: Question[] = raw.map((q: any) => {
        const type = q.type === 'multiple_choice' ? 'single_choice' : ['single_choice','true_false','short_answer','essay'].includes(q.type) ? q.type : 'short_answer';
        return { type, prompt: String(q.question ?? q.prompt ?? ''), options: Array.isArray(q.options) ? q.options.map(String) : [],
          answerKey: q.correctAnswer ?? q.modelAnswer ?? '', points: Math.max(0.25, Number(q.points) || 1) };
      });
      if (imported.some(q => q.prompt.trim().length < 3)) throw new Error('Hari ikibazo kituzuye muri AI draft.');
      setQuestions(imported); setNotice('Ibibazo bya AI byinjijwe. Banza ubisuzume mbere yo kubika.');
    } catch(e) { setError(e instanceof Error ? e.message : 'AI draft format is invalid.'); }
  }
  async function save(publish: boolean) {
    setBusy(true); setError(''); setNotice('');
    try {
      if (!title.trim() || !subjectId || !studentIds.length || !questions.length) throw new Error('Uzuza umutwe, isomo, abanyeshuri n’ibibazo.');
      if (questions.some(q => !q.prompt.trim())) throw new Error('Buri kibazo kigomba kugira inyandiko.');
      if (questions.some(q => q.type === 'single_choice' && (q.options.filter(Boolean).length < 2 || !String(q.answerKey).trim()))) throw new Error('Multiple choice igomba kugira amahitamo nibura abiri n’igisubizo nyacyo.');
      const body = { subjectId, title, instructions, durationMinutes, startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null, studentIds,
        questions: questions.map(q => ({ ...q, options: q.options.filter(Boolean) })), publish };
      const r = await fetch(API + '/api/teacher-exams', { method: 'POST', headers, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || d.error || d.error || 'Could not save exam.');
      setNotice(publish ? 'Ikizamini cyatangajwe kandi gihabwa abanyeshuri wahisemo.' : 'Ikizamini cyabitswe nka draft.');
      setTitle(''); setInstructions(''); setQuestions([blankQuestion()]); setStudentIds([]); setStudents([]);
      await loadExams();
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not save exam.'); }
    finally { setBusy(false); }
  }

  const roots = classes.filter(c => !c.parentId);
  return <section className="dashboard-module teacher-exam-builder">
    <div className="module-heading"><span className="module-icon"><ClipboardList size={19}/></span><div className="module-heading-copy"><h2>Exam Builder — Manual & AI</h2><p>Tegura ikizamini intoki cyangwa winjize ibibazo byateguwe na AI, ubisuzume, ubike cyangwa utangaze.</p></div></div>
    {error && <div className="error">{error}</div>}{notice && <div className="notice">{notice}</div>}
    <div className="exam-builder-tabs" role="tablist" aria-label="Exam Builder sections">
      <button type="button" role="tab" aria-selected={activeTab === 'create'} className={activeTab === 'create' ? 'active' : ''} onClick={() => setActiveTab('create')}><Plus size={16}/> Create Exam</button>
      <button type="button" role="tab" aria-selected={activeTab === 'mine'} className={activeTab === 'mine' ? 'active' : ''} onClick={() => setActiveTab('mine')}>My Exams <span>{exams.length}</span></button>
      <button type="button" role="tab" aria-selected={activeTab === 'published'} className={activeTab === 'published' ? 'active' : ''} onClick={() => setActiveTab('published')}>Published Exams <span>{exams.filter(ex => ex.status === 'published').length}</span></button>
    </div>
    {activeTab === 'create' && <div className="exam-builder-panel">
    <div className="teacher-prep-settings">
      <label><b>Umutwe w’ikizamini</b><input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Urugero: Mathematics — Term 1"/></label>
      <label><b>Isomo</b><select value={subjectId} onChange={e=>setSubjectId(e.target.value)}>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label><b>Igihe (iminota)</b><input type="number" min={1} max={600} value={durationMinutes} onChange={e=>setDurationMinutes(Math.max(1,Math.min(600,Number(e.target.value))))}/></label>
    </div>
    <label><b>Amabwiriza ku banyeshuri</b><textarea rows={2} value={instructions} onChange={e=>setInstructions(e.target.value)} placeholder="Andika amabwiriza y’ikizamini…"/></label>
    <div className="teacher-prep-settings"><label><b>Itariki/igihe cyo gutangira (bidash wajib)</b><input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></label><label><b>Itariki/igihe cyo kurangira</b><input type="datetime-local" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></label></div>
    <div className="teacher-class-picker"><h3>Hitamo classes zizakora ikizamini</h3><div className="teacher-class-grid">{roots.map(root=><label className="teacher-class-option" key={root.id}><input type="checkbox" checked={classIds.includes(root.id)} onChange={e=>setClassIds(old=>e.target.checked?[...old,root.id]:old.filter(x=>x!==root.id))}/><span className="teacher-class-copy"><b>{root.name}</b></span></label>)}</div>
      <button type="button" className="primary" disabled={busy || !classIds.length} onClick={()=>void loadStudents()}>{busy?<RefreshCw size={16}/> : <ClipboardList size={16}/>} Reba abanyeshuri</button>
      {students.map(s=><label className="teacher-student-option" key={s.id}><input type="checkbox" checked={studentIds.includes(s.id)} onChange={e=>setStudentIds(old=>e.target.checked?[...old,s.id]:old.filter(x=>x!==s.id))}/><span><b>{s.fullName}</b><small>{s.sdmsCode || ''}</small></span></label>)}
    </div>
    <div className="teacher-class-picker"><div className="module-heading"><h3>Ibibazo by’ikizamini</h3><button type="button" className="text-button" onClick={()=>setQuestions(old=>[...old,blankQuestion()])}><Plus size={16}/> Ongeraho ikibazo</button></div>
      {questions.map((q,i)=><div className="teacher-book-row" key={i}><div style={{flex:1}}><b>Ikibazo {i+1}</b><select value={q.type} onChange={e=>updateQuestion(i,{type:e.target.value as Question['type'],options:e.target.value==='single_choice'?['','','','']:[],answerKey:''})}><option value="single_choice">Multiple choice</option><option value="true_false">True / False</option><option value="short_answer">Short answer</option><option value="essay">Essay</option></select><textarea rows={2} value={q.prompt} onChange={e=>updateQuestion(i,{prompt:e.target.value})} placeholder="Andika ikibazo…"/>{q.type==='single_choice'&&<><input value={q.options.join('\n')} onChange={e=>updateQuestion(i,{options:e.target.value.split('\n')})} placeholder="Amahitamo: shyira buri hitamo ku murongo waryo"/><input value={String(q.answerKey ?? '')} onChange={e=>updateQuestion(i,{answerKey:e.target.value})} placeholder="Igisubizo nyacyo"/></>}<div className="teacher-prep-settings"><label><b>Amanota</b><input type="number" min={0.25} step={0.25} value={q.points} onChange={e=>updateQuestion(i,{points:Number(e.target.value)})}/></label>{q.type!=='single_choice'&&<label><b>Igisubizo/Answer key</b><input value={String(q.answerKey ?? '')} onChange={e=>updateQuestion(i,{answerKey:e.target.value})}/></label>}</div></div><button type="button" className="text-button" onClick={()=>setQuestions(old=>old.filter((_,j)=>j!==i))} disabled={questions.length===1}><Trash2 size={16}/></button></div>)}
    </div>
    <div className="teacher-class-picker"><h3>Shyiramo ibibazo AI yateguye</h3><p className="muted">Koresha AI draft yo muri Textbook Library, ukoporore JSON uyishyire hano. Banza usuzume ibibazo n’ibisubizo.</p><textarea rows={6} value={aiJson} onChange={e=>setAiJson(e.target.value)} placeholder='Paste AI JSON draft here…'/><button type="button" className="text-button" onClick={importAiDraft} disabled={!aiJson.trim()}>Injiza ibibazo bya AI</button></div>
    <div className="teacher-prep-settings"><button type="button" className="primary" disabled={busy} onClick={()=>void save(false)}><Save size={16}/> Bika nka Draft</button><button type="button" className="primary" disabled={busy} onClick={()=>void save(true)}><Send size={16}/> Tangaza ikizamini</button></div>
    </div>}
    {activeTab !== 'create' && <div className="teacher-class-picker"><h3>{activeTab === 'published' ? 'Published Exams' : 'My Exams'}</h3>{exams.filter(ex => activeTab === 'published' ? ex.status === 'published' : true).map(ex=><div className="teacher-book-row" key={ex.id}><div><b>{ex.title}</b><small>{ex.status === 'published' ? 'Published' : 'Draft'} · {ex.questionCount} questions · {ex.assignedStudents} students</small></div><span>{ex.durationMinutes} min</span></div>)}{!exams.filter(ex => activeTab === 'published' ? ex.status === 'published' : true).length&&<p className="muted">{activeTab === 'published' ? 'No published exams yet.' : 'Nta kizamini urategura.'}</p>}</div>}
  </section>;
}
