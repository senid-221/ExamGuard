import { useEffect, useRef, useState } from 'react';
import { ClipboardList, Plus, Trash2, Save, Send, RefreshCw, Eye, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo.js';
import type { ExamDraft } from '../teacher/types';
import { TeacherAIStudioPage } from './teacher/TeacherAIStudioPage.js';
import { useTeacherFeedback } from './teacher/TeacherFeedbackContext.js';

type Subject = { id: string; name: string };
type SchoolClass = { id: string; name: string; parentId: string | null; grade: number };
type Student = { id: string; fullName: string; sdmsCode: string | null };
type Question = { type: 'single_choice'|'multiple_choice'|'true_false'|'short_answer'|'essay'|'fill_blank'|'matching'|'checkbox'; prompt: string; options: any[]; answerKey: unknown; points: number };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const blankQuestion = (): Question => ({ type: 'single_choice', prompt: '', options: ['', '', '', ''], answerKey: '', points: 1 });

export function TeacherExamBuilder({ accessToken, initialTab = 'create', initialDraft, onDraftImported }: { accessToken: string; initialTab?: 'create' | 'mine' | 'published'; initialDraft?: ExamDraft | null; onDraftImported?: () => void }) {
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
  const { confirm, notify } = useTeacherFeedback();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [classIds, setClassIds] = useState<string[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [scheduledDate, setScheduledDate] = useState('');
  const [questions, setQuestions] = useState<Question[]>([blankQuestion()]);
  const [showDocumentImporter, setShowDocumentImporter] = useState(false);
  const [importedDraft, setImportedDraft] = useState<ExamDraft | null>(null);
  const importedDraftApplied = useRef(false);
  const [exams, setExams] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState<'create' | 'mine' | 'published'>(initialTab);
  const [draftId, setDraftId] = useState(() => {
    const key = 'examguard-current-builder-draft';
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const created = window.crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  });
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [savedVersion, setSavedVersion] = useState(0);
  const [versions, setVersions] = useState<Array<{version:number; payload:Record<string, any>; createdAt:string}>>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [pendingSubjectName, setPendingSubjectName] = useState('');
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [examDetails, setExamDetails] = useState<any | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  useEffect(() => { setActiveTab(initialTab); }, [initialTab]);

  useEffect(() => {
    const draftToLoad = importedDraft || initialDraft;
    if (!draftToLoad) return;
    if (importedDraft) importedDraftApplied.current = true;
    setTitle(draftToLoad.title || '');
    setInstructions(draftToLoad.instructions || '');
    setDurationMinutes(draftToLoad.settings?.durationMinutes || 60);
    setSubjectId('');
    setPendingSubjectName(draftToLoad.subject || '');
    const nextDraftId = window.crypto.randomUUID();
    window.localStorage.setItem('examguard-current-builder-draft', nextDraftId);
    setDraftId(nextDraftId);
    setSavedVersion(0);
    setVersions([]);
    setShowVersions(false);
    setClassIds([]);
    setStudents([]);
    setStudentIds([]);
    setScheduledDate('');
    setQuestions(draftToLoad.questions.map(q => {
      const rawQuestion = q as typeof q & Record<string, unknown>;
      const promptCandidates = [
        rawQuestion.prompt, rawQuestion.question, rawQuestion.questionText,
        rawQuestion.text, rawQuestion.statement, rawQuestion.stem,
        rawQuestion.instruction, rawQuestion.task, rawQuestion.sourceText
      ];
      const prompt = promptCandidates.find(value => typeof value === 'string' && value.trim());
      return {
        type: q.type === 'mcq' ? 'single_choice' : q.type === 'checkbox' ? 'checkbox' : q.type === 'open' ? 'essay' : q.type,
        prompt: typeof prompt === 'string' ? prompt.trim() : '',
        options: Array.isArray(q.options) ? q.options : [],
        answerKey: q.type === 'matching' ? q.pairs : q.type === 'checkbox' ? q.correctAnswers : q.correctAnswer || '',
        points: Math.max(0.25, Number(q.points) || 1)
      };
    }));
    setActiveTab('create');
    setNotice('Assessment draft imported. Review the questions, select students and save it to the database.');
    setError('');
    onDraftImported?.();
    setImportedDraft(null);
    setShowDocumentImporter(false);
  }, [initialDraft, importedDraft, onDraftImported]);

  useEffect(() => {
    if (!pendingSubjectName || !subjects.length) return;
    const match = subjects.find(subject => subject.name.trim().toLowerCase() === pendingSubjectName.trim().toLowerCase());
    if (match) setSubjectId(match.id);
    setPendingSubjectName('');
  }, [pendingSubjectName, subjects]);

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
        setSubjects(d.subjects ?? []); setClasses(d.classes ?? []); setSubjectId(d.subjects?.[0]?.id ?? ''); setOptionsLoaded(true);
      }),
      loadExams()
    ]).catch(e => { const message = e instanceof Error ? e.message : 'Could not load exam builder.'; setError(message); notify(message, 'error'); });
  }, [accessToken]);

  useEffect(() => {
    if (!optionsLoaded || initialDraft || importedDraftApplied.current) return;
    let cancelled = false;
    fetch(API + '/api/teacher-exams/drafts', { headers })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not restore saved draft.');
        return data.drafts ?? [];
      })
      .then((drafts: Array<{ draftId: string; version: number; payload: Record<string, any> }>) => {
        if (cancelled) return;
        const saved = drafts.find(item => item.draftId === draftId);
        if (!saved?.payload) return;
        const payload = saved.payload;
        setTitle(String(payload.title ?? ''));
        setInstructions(String(payload.instructions ?? ''));
        setSubjectId(String(payload.subjectId ?? ''));
        setDurationMinutes(Number(payload.durationMinutes ?? 60));
        setScheduledDate(String(payload.scheduledDate ?? ''));
        setClassIds(Array.isArray(payload.classIds) ? payload.classIds : []);
        setStudentIds(Array.isArray(payload.studentIds) ? payload.studentIds : []);
        setQuestions(Array.isArray(payload.questions) && payload.questions.length ? payload.questions : [blankQuestion()]);
        setSavedVersion(Number(saved.version ?? 0));
        setSaveState('saved');
        setNotice('Your latest exam draft was restored from the database.');
      })
      .catch(error => {
        if (!cancelled) setError(error instanceof Error ? error.message : 'Could not restore saved draft.');
      });
    return () => { cancelled = true; };
  }, [accessToken, draftId, initialDraft, importedDraft, optionsLoaded]);

  async function loadVersions() {
    const r = await fetch(API + '/api/teacher-exams/drafts/' + draftId + '/versions', { headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || d.error || 'Could not load version history.');
    setVersions(d.versions ?? []);
    setShowVersions(true);
  }

  async function restoreVersion(payload: Record<string, any>) {
    const ok = await confirm({ title: 'Do you want to restore this earlier version?', message: 'Your current editor content will be replaced by the selected saved version.', confirmLabel: 'Yes, restore', cancelLabel: 'Cancel', tone: 'primary' });
    if (!ok) return;
    setTitle(String(payload.title ?? ''));
    setInstructions(String(payload.instructions ?? ''));
    setSubjectId(String(payload.subjectId ?? ''));
    setDurationMinutes(Number(payload.durationMinutes ?? 60));
    setScheduledDate(String(payload.scheduledDate ?? ''));
    setClassIds(Array.isArray(payload.classIds) ? payload.classIds : []);
    setStudentIds(Array.isArray(payload.studentIds) ? payload.studentIds : []);
    setQuestions(Array.isArray(payload.questions) && payload.questions.length ? payload.questions : [blankQuestion()]);
    setNotice('Previous version restored. Your next edits will be autosaved as a new version.');
    notify('Previous exam version restored', 'success');
    setShowVersions(false);
  }

  useEffect(() => {
    const meaningful = title.trim() || instructions.trim() || questions.some(q => q.prompt.trim());
    if (!meaningful) return;
    setSaveState('saving');
    const timer = window.setTimeout(async () => {
      try {
        const payload = { title, instructions, subjectId, durationMinutes, scheduledDate, classIds, studentIds, questions };
        const r = await fetch(API + '/api/teacher-exams/drafts', {
          method: 'POST', headers,
          body: JSON.stringify({ draftId, payload })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message || d.error || 'Autosave failed.');
        setSavedVersion(Number(d.version ?? 0));
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [accessToken, draftId, title, instructions, subjectId, durationMinutes, scheduledDate, classIds, studentIds, questions]);

  async function loadStudents() {
    setBusy(true); setError('');
    try {
      const r = await fetch(API + '/api/teacher-workspace/students', { method: 'POST', headers, body: JSON.stringify({ classIds }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || d.error || 'Could not load students.');
      setStudents(d.students ?? []); setStudentIds((d.students ?? []).map((s: Student) => s.id));
      notify(`${(d.students ?? []).length} students loaded`, 'success');
    } catch(e) { const message = e instanceof Error ? e.message : 'Could not load students.'; setError(message); notify(message, 'error'); }
    finally { setBusy(false); }
  }
  function updateQuestion(index: number, patch: Partial<Question>) {
    setQuestions(old => old.map((q, i) => i === index ? { ...q, ...patch } : q));
  }

  async function addQuestion() {
    const ok = await confirm({
      title: 'Do you want to add a new question?',
      message: 'A blank question will be added to the current examination.',
      confirmLabel: 'Yes, add question',
      cancelLabel: 'Cancel',
      tone: 'primary'
    });
    if (!ok) return;
    setQuestions(old => [...old, blankQuestion()]);
    notify('New question added', 'success');
  }
  async function removeAnswerOption(questionIndex: number, optionIndex: number) {
    const ok = await confirm({ title: 'Do you want to remove this answer option?', message: 'The change will be included in the exam draft.', confirmLabel: 'Yes, remove', cancelLabel: 'Cancel', tone: 'danger' });
    if (!ok) return;
    updateQuestion(questionIndex, { options: questions[questionIndex].options.filter((_, index) => index !== optionIndex) });
    notify('Answer option removed', 'success');
  }

  async function removeQuestion(questionIndex: number) {
    const ok = await confirm({ title: `Do you want to delete Question ${questionIndex + 1}?`, message: 'This question will be removed from the current exam draft.', confirmLabel: 'Yes, delete', cancelLabel: 'Cancel', tone: 'danger' });
    if (!ok) return;
    setQuestions(old => old.filter((_, index) => index !== questionIndex));
    notify(`Question ${questionIndex + 1} deleted`, 'success');
  }

  async function viewExamDetails(exam: any) {
    setDetailsLoading(true); setExamDetails({ exam, loading: true });
    try {
      const response = await fetch(API + '/api/teacher-exams/' + exam.id, { headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load exam details.');
      setExamDetails(data);
    } catch (e) {
      setExamDetails(null);
      const message = e instanceof Error ? e.message : 'Could not load exam details.';
      setError(message); notify(message, 'error');
    } finally { setDetailsLoading(false); }
  }

  async function deleteExam(exam: any) {
    const ok = await confirm({
      title: 'Delete this draft examination?',
      message: 'Only a draft with no student attempts can be permanently deleted. Exams with attempts or grades are protected.',
      confirmLabel: 'Delete draft', cancelLabel: 'Keep exam', tone: 'danger'
    });
    if (!ok) return;
    setBusy(true);
    try {
      const response = await fetch(API + '/api/teacher-exams/' + exam.id, { method: 'DELETE', headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || (data.error === 'EXAM_HAS_ATTEMPTS' ? 'This exam has student attempts or grades. It cannot be deleted.' : data.error === 'ONLY_DRAFTS_CAN_BE_DELETED' ? 'Only draft examinations can be deleted. Published exams are kept in the record.' : data.error === 'EXAM_NOT_FOUND' ? 'This exam was not found or you do not have access.' : 'Could not delete exam.'));
      notify('Draft examination deleted.', 'success');
      if (examDetails?.exam?.id === exam.id) setExamDetails(null);
      await loadExams();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not delete exam.';
      setError(message); notify(message, 'error');
    } finally { setBusy(false); }
  }

  async function publishExisting(exam: any) {
    const ok = await confirm({ title: `Do you want to publish "${exam.title}" now?`, message: 'The exam will be published but will remain closed to students until you press Get Started Exam.', confirmLabel: 'Yes, publish', cancelLabel: 'Cancel', tone: 'primary' });
    if (!ok) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fetch(API + '/api/teacher-exams/' + exam.id + '/publish', { method: 'POST', headers });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || d.error || 'Could not publish this examination.');
      const message = '"' + exam.title + '" was published for ' + d.assignedStudents + ' assigned student(s).';
      setNotice(message); notify(message, 'success');
      await loadExams();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not publish this examination.'; setError(message); notify(message, 'error');
    } finally { setBusy(false); }
  }

  async function changeExamRunState(exam: any, action: 'start' | 'stop') {
    const isStart = action === 'start';
    const ok = await confirm({ title: isStart ? `Start "${exam.title}" now?` : `Stop "${exam.title}" now?`, message: isStart ? 'The exam will become available to assigned students immediately.' : 'All unfinished student attempts will be automatically submitted and no new student can enter.', confirmLabel: isStart ? 'Get Started Exam' : 'Stop Exam', cancelLabel: 'Cancel', tone: isStart ? 'primary' : 'danger' });
    if (!ok) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/api/teacher-exams/' + exam.id + '/' + action, { method: 'POST', headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || (isStart ? 'Could not start exam.' : 'Could not stop exam.'));
      const message = isStart ? 'Exam started. Students can now begin their attempts.' : `Exam stopped. ${data.closedAttempts ?? 0} unfinished attempt(s) were submitted.`;
      setNotice(message); notify(message, 'success');
      await loadExams();
    } catch (e) { const message = e instanceof Error ? e.message : 'Could not update exam status.'; setError(message); notify(message, 'error'); }
    finally { setBusy(false); }
  }
  async function save(publish: boolean) {
    if (publish) {
      const ok = await confirm({ title: 'Do you want to publish this examination now?', message: 'Publishing saves the exam for assigned students. You will decide when it actually opens by pressing Get Started Exam.', confirmLabel: 'Yes, publish', cancelLabel: 'Cancel', tone: 'primary' });
      if (!ok) return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      if (!title.trim() || !subjectId || !scheduledDate || !studentIds.length || !questions.length) throw new Error('Complete the exam title, subject, scheduled date, student selection, and questions.');
      const missingPromptIndex = questions.findIndex(q => typeof q.prompt !== 'string' || !q.prompt.trim());
      if (missingPromptIndex >= 0) throw new Error(`Question ${missingPromptIndex + 1} is missing its question text. Please enter it before saving.`);
      if (questions.some(q => (q.type === 'single_choice' || q.type === 'multiple_choice' || q.type === 'checkbox') && (q.options.filter(Boolean).length < 2))) throw new Error('Each multiple-choice question must have at least two options and a correct answer.');
      const body = { subjectId, title, instructions, durationMinutes, scheduledDate, studentIds,
        questions: questions.map(q => ({ ...q, options: q.type === 'matching' ? (Array.isArray(q.answerKey) ? q.answerKey : []) : q.options.filter((v:any) => typeof v !== 'string' || v.trim()), answerKey: q.type === 'matching' ? null : q.answerKey })), publish };
      const r = await fetch(API + '/api/teacher-exams', { method: 'POST', headers, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || d.error || d.error || 'Could not save exam.');
      const message = publish ? 'The exam was published and assigned. It will remain closed until you press Get Started Exam.' : 'The exam was saved as a draft.';
      setNotice(message); notify(message, 'success');
      setTitle(''); setInstructions(''); setQuestions([blankQuestion()]); setStudentIds([]); setStudents([]);
      const nextDraftId = window.crypto.randomUUID();
      window.localStorage.setItem('examguard-current-builder-draft', nextDraftId);
      setDraftId(nextDraftId);
      setSavedVersion(0);
      setVersions([]);
      setShowVersions(false);
      await loadExams();
    } catch(e) { const message = e instanceof Error ? e.message : 'Could not save exam.'; setError(message); notify(message, 'error'); }
    finally { setBusy(false); }
  }


  const roots = classes.filter(c => !c.parentId);
  return <section className="dashboard-module teacher-exam-builder gform-shell">
    <div className="gform-topbar"><div className="gform-brand"><span className="gform-brand-mark"><BrandLogo size="sm"/></span><div><b>ExamGuard Exam Builder</b><small>Create, review and publish examinations</small></div></div><div className="gform-top-actions"><span className="gform-save-state" aria-live="polite">{saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Save failed — edit to retry' : ''}{savedVersion ? ' · v' + savedVersion : ''}</span><button type="button" className="text-button" onClick={() => void loadVersions().catch(e => setError(e instanceof Error ? e.message : 'Could not load history.'))}>Version history</button></div></div>
    <div className="module-heading gform-intro"><div className="module-heading-copy"><h2>Build an examination</h2><p>Create exam questions or import a document to edit them.</p></div></div>
    {error && <div className="error">{error}</div>}{notice && <div className="notice">{notice}</div>}
    {showVersions && <div className="gform-card gform-version-history"><div className="gform-section-label"><div><b>Version history</b><small>Restore an earlier autosaved version.</small></div><button type="button" className="text-button" onClick={() => setShowVersions(false)}>Close</button></div>{versions.length ? versions.map(v => <div className="teacher-book-row" key={v.version}><span><b>Version {v.version}</b><small>{new Date(v.createdAt).toLocaleString()}</small></span><button type="button" className="text-button" onClick={() => void restoreVersion(v.payload)}>Restore</button></div>) : <p className="muted">No saved versions yet.</p>}</div>}
    
    {activeTab === 'create' && <div className="exam-builder-panel gform-editor">
      <div className="gform-card gform-title-card"><div className="gform-accent"></div><label className="gform-title-field"><span>Exam title</span><input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Enter your exam title"/></label><label className="gform-description-field"><span>Instructions and description</span><textarea rows={2} value={instructions} onChange={e=>setInstructions(e.target.value)} placeholder="Add instructions for students…"/></label><div className="gform-meta-grid"><label><span>Subject</span><select value={subjectId} onChange={e=>setSubjectId(e.target.value)}><option value="">Choose a subject</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label><span>Duration (minutes)</span><input type="number" min={1} max={600} value={durationMinutes} onChange={e=>setDurationMinutes(Math.max(1,Math.min(600,Number(e.target.value))))}/></label><label><span>Scheduled exam date</span><input type="date" required value={scheduledDate} onChange={e=>setScheduledDate(e.target.value)}/></label></div></div>
      <div className="gform-section-label"><div><b>Questions</b><small>Add and organize the questions students will answer.</small></div><div className="gform-question-actions" style={{display:"flex",flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:16,width:"100%",minWidth:0}}><button type="button" className="primary gform-add-question-button" style={{display:"inline-flex",flex:"0 0 auto",width:"auto",whiteSpace:"nowrap"}} onClick={()=>void addQuestion()}><Plus size={16}/> Add question</button><button type="button" className="primary gform-import-button" style={{display:"inline-flex",flex:"0 0 auto",width:"auto",whiteSpace:"nowrap"}} onClick={()=>setShowDocumentImporter(v=>!v)}><ClipboardList size={16}/> Import Exam</button></div></div>
      {showDocumentImporter && <div className="gform-card"><div className="gform-section-label"><b>Convert an existing examination</b><button type="button" className="text-button" onClick={()=>setShowDocumentImporter(false)}>Close</button></div><TeacherAIStudioPage accessToken={accessToken} importOnly onOpenInBuilder={(draft)=>{setImportedDraft(draft);setShowDocumentImporter(false);}} /></div>}
      {questions.map((q,i)=><article className="gform-card gform-question-card" key={i}><div className="gform-question-head"><span className="gform-question-number">{i+1}</span><span>Question</span><span className="gform-required-note">Question {i+1}</span></div><div className="gform-question-layout"><div className="gform-question-main"><textarea className="gform-question-prompt" rows={2} value={q.prompt} onChange={e=>updateQuestion(i,{prompt:e.target.value})} placeholder="Write your question here"/><select className="gform-question-type" aria-label="Question type" value={q.type} onChange={e=>updateQuestion(i,{type:e.target.value as Question['type'],options:e.target.value==='single_choice'?['','','','']:[],answerKey:''})}><option value="single_choice">Multiple choice</option><option value="true_false">True / False</option><option value="short_answer">Short answer</option><option value="essay">Paragraph / Essay</option><option value="checkbox">Checkbox (multiple answers)</option><option value="fill_blank">Fill in the Blank</option><option value="matching">Matching</option></select>
      {q.type==='single_choice' && <div className="gform-options"><b>Answer options</b>{q.options.map((option,j)=><div className="gform-option-row" key={j}><span className="gform-radio-preview"></span><input value={option} onChange={e=>updateQuestion(i,{options:q.options.map((v,k)=>k===j?e.target.value:v)})} placeholder={`Option ${j+1}`}/><button type="button" className="gform-icon-button" aria-label="Remove option" disabled={q.options.length<=2} onClick={()=>void removeAnswerOption(i,j)}><Trash2 size={15}/></button></div>)}<button type="button" className="gform-add-option" onClick={()=>updateQuestion(i,{options:[...q.options,'']})}><Plus size={15}/> Add option</button><label className="gform-answer-key"><span>Correct answer</span><select value={String(q.answerKey ?? '')} onChange={e=>updateQuestion(i,{answerKey:e.target.value})}><option value="">Choose correct answer</option>{q.options.filter(Boolean).map((v,j)=><option value={v} key={j}>{v}</option>)}</select></label></div>}
      {q.type==='checkbox' && <div className="gform-options"><b>Options (select all correct)</b>{q.options.map((option:any,j:number)=><div className="gform-option-row" key={j}><input type="checkbox" checked={Array.isArray(q.answerKey)&&q.answerKey.includes(option)} onChange={e=>updateQuestion(i,{answerKey:e.target.checked?[...(Array.isArray(q.answerKey)?q.answerKey:[]),option]:(Array.isArray(q.answerKey)?q.answerKey:[]).filter((v:any)=>v!==option)})}/><input value={option} onChange={e=>updateQuestion(i,{options:q.options.map((v:any,k:number)=>k===j?e.target.value:v)})} placeholder={`Option ${j+1}`}/></div>)}<button type="button" className="gform-add-option" onClick={()=>updateQuestion(i,{options:[...q.options,'']})}><Plus size={15}/> Add option</button></div>}
      {q.type==='fill_blank' && <label className="gform-answer-key"><span>Expected answer</span><input value={String(q.answerKey??'')} onChange={e=>updateQuestion(i,{answerKey:e.target.value})}/></label>}
      {q.type==='matching' && <div className="gform-options"><b>Matching pairs (left — right)</b>{(Array.isArray(q.answerKey)?q.answerKey:[]).map((pair:any,j:number)=><div className="gform-option-row" key={j}><input value={pair.left||''} placeholder={`Item ${j+1}`} onChange={e=>updateQuestion(i,{answerKey:(q.answerKey as any[]).map((p:any,k:number)=>k===j?{...p,left:e.target.value}:p)})}/><input value={pair.right||''} placeholder={`Match ${j+1}`} onChange={e=>updateQuestion(i,{answerKey:(q.answerKey as any[]).map((p:any,k:number)=>k===j?{...p,right:e.target.value}:p)})}/></div>)}<button type="button" className="gform-add-option" onClick={()=>updateQuestion(i,{answerKey:[...(Array.isArray(q.answerKey)?q.answerKey:[]),{left:'',right:''}]})}><Plus size={15}/> Add pair</button></div>}
      {q.type==='true_false' && <label className="gform-answer-key"><span>Correct answer</span><select value={String(q.answerKey ?? '')} onChange={e=>updateQuestion(i,{answerKey:e.target.value})}><option value="">Choose answer</option><option value="true">True</option><option value="false">False</option></select></label>}
      {(q.type==='short_answer'||q.type==='essay') && <div className="gform-response-preview">{q.type==='essay'?'Long answer text':'Short answer text'}<span>........................................................................</span></div>}</div><aside className="gform-question-tools"><label><span>Points</span><input type="number" min={0.25} step={0.25} value={q.points} onChange={e=>updateQuestion(i,{points:Number(e.target.value)})}/></label><button type="button" className="gform-icon-button" title="Duplicate question" onClick={()=>setQuestions(old=>[...old.slice(0,i+1),{...q,options:[...q.options]},...old.slice(i+1)])}><Plus size={16}/><small>Duplicate</small></button><button type="button" className="gform-icon-button gform-delete" title="Delete question" disabled={questions.length===1} onClick={()=>void removeQuestion(i)}><Trash2 size={16}/><small>Delete</small></button></aside></div></article>)}
      <div className="gform-card gform-assignment-card"><div><b>Assign this exam</b><p>Select the classes and students who should receive it.</p></div><div className="teacher-class-grid">{roots.map(root=><label className="teacher-class-option" key={root.id}><input type="checkbox" checked={classIds.includes(root.id)} onChange={e=>{setClassIds(old=>e.target.checked?[...old,root.id]:old.filter(x=>x!==root.id));setStudents([]);setStudentIds([]);}}/><span className="teacher-class-copy"><b>{root.name}</b></span></label>)}</div><button type="button" className="primary" disabled={busy || !classIds.length} onClick={()=>void loadStudents()}>{busy?<RefreshCw size={16}/> : <ClipboardList size={16}/>} Load students</button>{students.length>0&&<div className="gform-student-list">{students.map(s=><label className="teacher-student-option" key={s.id}><input type="checkbox" checked={studentIds.includes(s.id)} onChange={e=>setStudentIds(old=>e.target.checked?[...old,s.id]:old.filter(x=>x!==s.id))}/><span><b>{s.fullName}</b><small>{s.sdmsCode || ''}</small></span></label>)}</div>}</div>
      <div className="gform-bottom-actions"><button type="button" className="primary" disabled={busy} onClick={()=>void save(false)}><Save size={16}/> Save as draft</button><button type="button" className="primary gform-publish" disabled={busy} onClick={()=>void save(true)}>{busy ? <RefreshCw size={16} className="teacher-action-spin"/> : <Send size={16}/>} {busy ? 'Publishing…' : 'Publish exam'}</button></div>
    </div>}
    {activeTab !== 'create' && <div className="teacher-class-picker">
      <h3>{activeTab === 'published' ? 'Published Exams' : 'My Exams'}</h3>
      {exams.filter(ex => activeTab === 'published' ? ['published','in_progress','completed'].includes(ex.status) : true).map((ex, index) => (
        <div className="teacher-book-row teacher-exam-list-row" key={ex.id}>
          <div className="teacher-exam-list-summary">
            <b>{index + 1}. {ex.title}</b>
            <small>{ex.status.replace(/_/g, ' ')} · {ex.questionCount} questions · {ex.assignedStudents} assigned · {ex.attemptedStudents || 0} started · {ex.submittedStudents || 0} submitted</small>
            <small>Scheduled date: {ex.scheduledDate ? new Date(ex.scheduledDate + 'T00:00:00').toLocaleDateString() : 'Not set'}</small>
            {ex.actualStartedAt && <small>Actual start: {new Date(ex.actualStartedAt).toLocaleString()}</small>}
            {ex.actualStoppedAt && <small>Actual stop: {new Date(ex.actualStoppedAt).toLocaleString()}</small>}
          </div>
          <span>{ex.durationMinutes} min</span>
          <div className="teacher-exam-list-actions">
            <button type="button" className="text-button" disabled={busy} onClick={() => void viewExamDetails(ex)}><Eye size={14}/> View details</button>
            {ex.status === 'draft' && <>
              <button type="button" className="primary" disabled={busy} onClick={() => void publishExisting(ex)}>{busy ? <RefreshCw size={14} className="teacher-action-spin"/> : <Send size={14}/>} {busy ? 'Publishing…' : 'Publish'}</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => void deleteExam(ex)}><Trash2 size={14}/> Delete</button>
            </>}
            {ex.status === 'published' && <button type="button" className="primary" disabled={busy} onClick={() => void changeExamRunState(ex, 'start')}><Send size={14}/> Get Started Exam</button>}
            {ex.status === 'in_progress' && <button type="button" className="primary gform-publish" disabled={busy} onClick={() => void changeExamRunState(ex, 'stop')}><X size={14}/> Stop Exam</button>}
          </div>
        </div>
      ))}
      {!exams.filter(ex => activeTab === 'published' ? ['published','in_progress','completed'].includes(ex.status) : true).length && <p className="muted">{activeTab === 'published' ? 'No published exams yet.' : 'No exams created yet.'}</p>}
    </div>}
    {examDetails && <div className="gform-card teacher-exam-details" role="dialog" aria-modal="true" aria-label="Examination details">
      <div className="gform-section-label"><div><b>Examination details</b><small>{examDetails.exam?.title || examDetails.exam?.id}</small></div><button type="button" className="text-button" onClick={() => setExamDetails(null)}><X size={16}/> Close</button></div>
      {detailsLoading ? <p className="muted">Loading examination details…</p> : <>
        <div className="gform-meta-grid"><div><b>Subject</b><p>{examDetails.exam?.subjectName || '—'}</p></div><div><b>Status</b><p>{examDetails.exam?.status}</p></div><div><b>Duration</b><p>{examDetails.exam?.durationMinutes} minutes</p></div><div><b>Total points</b><p>{examDetails.exam?.totalPoints}</p></div><div><b>Scheduled date</b><p>{examDetails.exam?.scheduledDate ? new Date(examDetails.exam.scheduledDate + 'T00:00:00').toLocaleDateString() : 'Not set'}</p></div><div><b>Actual start</b><p>{examDetails.exam?.actualStartedAt ? new Date(examDetails.exam.actualStartedAt).toLocaleString() : 'Not started'}</p></div><div><b>Actual stop</b><p>{examDetails.exam?.actualStoppedAt ? new Date(examDetails.exam.actualStoppedAt).toLocaleString() : 'Not stopped'}</p></div><div><b>Assigned</b><p>{examDetails.students?.length || 0}</p></div><div><b>Questions</b><p>{examDetails.questions?.length || 0}</p></div></div>
        {examDetails.exam?.instructions && <p>{examDetails.exam.instructions}</p>}
        <h4>Questions and points</h4>{examDetails.questions?.map((q: any, index: number) => <div className="teacher-book-row" key={q.id}><span><b>{index + 1}. {q.prompt}</b><small>{q.type} · {q.points} points{Array.isArray(q.options) && q.options.length ? ' · Options: ' + q.options.join(' / ') : ''}</small></span></div>)}
        <h4>Assigned students and results</h4>{examDetails.students?.length ? examDetails.students.map((student: any, index: number) => <div className="teacher-book-row" key={student.id}><span><b>{index + 1}. {student.fullName}</b><small>SDMS: {student.sdmsCode || '—'} · {student.className || 'No class'} · {student.attemptStatus || 'Not started'} · Score: {student.score ?? '—'} · Identity: {student.identityReviewStatus || 'Not reviewed'} · Proctor signals: {student.integritySignalCount} · Submitted: {student.submittedAt ? new Date(student.submittedAt).toLocaleString() : '—'}</small></span></div>) : <p className="muted">No students assigned.</p>}
      </>}
    </div>}
  </section>;
}
