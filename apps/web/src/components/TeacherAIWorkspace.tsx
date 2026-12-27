import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles, FileText, Globe, Youtube, GraduationCap, Eraser, Wand2, ArrowRight,
  LayoutGrid, BookOpen, ListChecks, Clock3, ShieldCheck, CheckCircle2, Trash2,
  LoaderCircle, Printer, Copy, RefreshCw, Bot, AlertCircle
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.js';
import { TeacherAIExamChat } from './TeacherAIExamChat.js';
import { TeacherAIGeneralChat } from './TeacherAIGeneralChat.js';

type Tool = 'exam_multiple_choice' | 'exam_short_answer' | 'exam_mixed' | 'lesson_plan_5e' | 'quiz_builder' | 'research_assistant';
type Subject = { id: string; name: string };
type ExamQuestion = { type: string; question: string; options?: string[]; correctAnswer?: unknown; modelAnswer?: string; markingPoints?: string[]; sourceReference?: string; points?: number };
type ExamDraft = { title?: string; instructions?: string; durationMinutes?: number; subject?: string; questions: ExamQuestion[]; sourceNotes?: string[] };
type LessonStage = { name: string; duration?: string; teacher?: string; students?: string; objective?: string };
type LessonDoc = { title?: string; overview?: string; objectives?: string[]; materials?: string[]; stages?: LessonStage[]; assessment?: string[]; differentiation?: string[]; homework?: string; sections?: Array<{heading:string;content:string}>; researchQuestions?: string[]; searchQueries?: string[]; evidenceChecklist?: string[]; classroomApplication?: string; verificationNote?: string };
type SourceRef = { title: string; source: string; url?: string };
type Result = { tool: Tool; kind: 'exam' | 'lesson_plan' | 'research'; title: string; draft?: ExamDraft; document?: LessonDoc; groundedIn: string[]; sources: SourceRef[] };
type SavedDraft = { id: string; tool: Tool; kind: 'exam' | 'lesson_plan' | 'research'; title: string; result: Result; createdAt: string };

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const STORE_KEY = 'examguard-ai-workspace-drafts';

const TOOLS: Array<{ id: Tool; group: string; label: string; blurb: string; icon: typeof FileText }> = [
  { id: 'exam_multiple_choice', group: 'Exam Builder', label: 'Multiple Choice Exam', blurb: 'Auto-marked objective questions', icon: ListChecks },
  { id: 'exam_short_answer', group: 'Exam Builder', label: 'Short Answer Exam', blurb: 'Model answers and marking points', icon: FileText },
  { id: 'exam_mixed', group: 'Exam Builder', label: 'Mixed Exam', blurb: 'MCQ, true/false and short answer', icon: LayoutGrid },
  { id: 'lesson_plan_5e', group: 'Lesson Planning', label: "5 E's Lesson Plan", blurb: 'Engage, Explore, Explain, Elaborate, Evaluate', icon: BookOpen },
  { id: 'quiz_builder', group: 'Assessment Tools', label: 'Quiz Maker', blurb: 'Quick formative quizzes with answer keys', icon: CheckCircle2 },
  { id: 'research_assistant', group: 'Research', label: 'Research Assistant', blurb: 'Research briefs, questions and evidence plans', icon: Globe }
];

const GRADE_LEVELS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
const READING_LEVELS = ['Primary learners', 'Lower secondary', '8th Grade Students', 'Upper secondary', 'Advanced / Tertiary'];

const ERROR_MESSAGES: Record<string, string> = {
  AI_DISABLED: 'AI generation is currently switched off. Ask your administrator to enable it.',
  AI_NOT_CONFIGURED: 'The AI service is not configured yet. Please contact your administrator.',
  AI_PROVIDER_ERROR: 'The AI service could not complete this request. Please try again.',
  AI_PROVIDER_UNAVAILABLE: 'The AI service is temporarily unavailable. Please retry shortly.',
  AI_RATE_LIMITED: 'AI usage is temporarily limited. Wait a moment, then retry.',
  AI_AUTH_FAILED: 'The AI API key was rejected. Ask the Platform Admin to check the server configuration.',
  AI_INVALID_RESPONSE: 'The AI returned an unusable response. Please retry.',
  AI_INVALID_QUESTION_DRAFT: 'The AI returned an incomplete question draft. Please retry.',
  INVALID_WORKSPACE_REQUEST: 'Check the form — some required details are missing.',
  INVALID_ENHANCE_REQUEST: 'Add some text before using Enhance.'
};

function friendlyError(code: string | undefined, fallback?: string) {
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  return fallback || 'Something went wrong. Please try again.';
}

function loadSaved(): SavedDraft[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function TeacherAIWorkspace({ accessToken, onUseDraft }: {
  accessToken: string;
  onUseDraft: (draft: ExamDraft) => void;
}) {
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
  const [tool, setTool] = useState<Tool>('lesson_plan_5e');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [learningObjective, setLearningObjective] = useState('');
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('');
  const [gradeLevel, setGradeLevel] = useState('S1');
  const [unit, setUnit] = useState('');
  const [readingLevel, setReadingLevel] = useState('Lower secondary');
  const [language, setLanguage] = useState<'English' | 'Kinyarwanda'>('English');
  const [mode, setMode] = useState('Fast');
  const [questionCount, setQuestionCount] = useState(10);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [referenceUrl, setReferenceUrl] = useState('');
  const [referenceLabel, setReferenceLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [saved, setSaved] = useState<SavedDraft[]>(() => loadSaved());
  const [view, setView] = useState<'chat' | 'exam-chat' | 'builder'>('chat');

  const activeTool = useMemo(() => TOOLS.find(t => t.id === tool)!, [tool]);
  const isExam = tool !== 'lesson_plan_5e' && tool !== 'research_assistant';

  useEffect(() => {
    if (result?.tool !== tool) setResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  useEffect(() => {
    fetch(API + '/api/teacher-workspace/options', { headers })
      .then(async r => { const d = await r.json().catch(() => ({})); if (r.ok) { setSubjects(d.subjects ?? []); setSubject(prev => prev || (d.subjects?.[0]?.name ?? '')); } })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  function persist(next: SavedDraft[]) {
    setSaved(next);
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* ignore quota */ }
  }

  function clearForm() {
    setLearningObjective(''); setTopic(''); setUnit(''); setReferenceUrl(''); setReferenceLabel('');
    setError(''); setNotice('');
  }

  async function enhance() {
    const text = topic.trim() || learningObjective.trim();
    if (!text) { setError(ERROR_MESSAGES.INVALID_ENHANCE_REQUEST); return; }
    setEnhancing(true); setError(''); setNotice('');
    try {
      const r = await fetch(API + '/api/teacher-library/workspace/enhance', {
        method: 'POST', headers,
        body: JSON.stringify({ text, kind: topic.trim() ? 'topic' : 'objective', subject, gradeLevel, language })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(friendlyError(d.error, d.message));
      if (topic.trim()) setTopic(String(d.text)); else setLearningObjective(String(d.text));
      setNotice('Wording improved. Review it before generating.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not enhance the text.'); }
    finally { setEnhancing(false); }
  }

  async function generate() {
    if (topic.trim().length < 2) { setError('Add a topic or main idea (at least 2 characters).'); return; }
    if (isExam && (!subject || !gradeLevel)) { setError('Choose the subject and class so ExamGuard can match the approved textbook.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fetch(API + '/api/teacher-library/workspace/generate', {
        method: 'POST', headers,
        body: JSON.stringify({
          tool, subject, gradeLevel, topic: topic.trim(), learningObjective: learningObjective.trim(),
          unit: unit.trim(), readingLevel, language, questionCount, difficulty, durationMinutes,
          referenceUrl: referenceUrl.trim()
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(friendlyError(d.error, d.message));
      const next: Result = { tool, kind: d.kind, title: d.title, draft: d.draft, document: d.document, groundedIn: d.groundedIn ?? [], sources: d.sources ?? [] };
      setResult(next);
      persist([{ id: window.crypto.randomUUID(), tool, kind: next.kind, title: next.title, result: next, createdAt: new Date().toISOString() }, ...saved].slice(0, 12));
      setNotice('Draft ready. Review every part before you use it.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate a draft.'); }
    finally { setBusy(false); }
  }

  function openSaved(entry: SavedDraft) {
    setTool(entry.tool);
    setView('builder');
    setResult(entry.result);
    setNotice('Loaded a saved draft from this device.');
    setError('');
  }

  function removeSaved(id: string) {
    if (!window.confirm('Remove this saved draft from this device?')) return;
    persist(saved.filter(entry => entry.id !== id));
  }

  async function copyResult() {
    if (!result) return;
    const text = result.kind === 'exam'
      ? [result.title, result.draft?.instructions, ...(result.draft?.questions ?? []).map((q, i) => `${i + 1}. ${q.question}`)].filter(Boolean).join('\n\n')
      : [result.title, result.document?.overview].filter(Boolean).join('\n\n');
    try { await navigator.clipboard.writeText(text); setNotice('Copied to clipboard.'); }
    catch { setError('Could not copy to clipboard.'); }
  }

  const groupedTools = TOOLS.reduce<Record<string, typeof TOOLS>>((acc, item) => {
    (acc[item.group] ??= []).push(item); return acc;
  }, {});

  return <section className="aiws-shell">
    <aside className="aiws-rail">
      <div className="aiws-rail-head"><BrandLogo size="sm"/><div><b>AI Studio</b><small>Create exams &amp; lesson plans</small></div></div>
      <nav className="aiws-tools" aria-label="AI tools">
        {Object.entries(groupedTools).map(([group, items]) => <div className="aiws-tool-group" key={group}>
          <span className="aiws-tool-group-title">{group}</span>
          {items.map(item => <button type="button" key={item.id} className={'aiws-tool' + (item.id === tool ? ' active' : '')} onClick={() => { setTool(item.id); setView('builder'); }}>
            <item.icon size={16}/><span><b>{item.label}</b><small>{item.blurb}</small></span>
          </button>)}
        </div>)}
      </nav>
      <div className="aiws-saved">
        <span className="aiws-tool-group-title">Saved drafts <em>{saved.length}</em></span>
        {saved.length === 0 && <p className="aiws-saved-empty">Generated drafts you keep will appear here.</p>}
        {saved.map(entry => <div className="aiws-saved-row" key={entry.id}>
          <button type="button" className="aiws-saved-open" onClick={() => openSaved(entry)}>
            <b>{entry.title || 'Untitled draft'}</b>
            <small>{entry.kind === 'exam' ? (entry.tool === 'quiz_builder' ? 'Quiz' : 'Exam') : entry.kind === 'research' ? 'Research brief' : 'Lesson plan'} · {new Date(entry.createdAt).toLocaleDateString()}</small>
          </button>
          <button type="button" className="aiws-saved-del" aria-label="Remove saved draft" onClick={() => removeSaved(entry.id)}><Trash2 size={14}/></button>
        </div>)}
      </div>
    </aside>

    <main className="aiws-canvas">
      <section className="aiws-launcher">
        <div className="aiws-launcher-heading"><div><span>TEACHER TOOLKIT</span><h2>What would you like to create?</h2><p>Choose a workspace or ask ExamGuard AI to help you plan, teach and assess.</p></div><span className="aiws-launcher-mark"><Sparkles size={20}/></span></div>
        <div className="aiws-launcher-grid">
          <button type="button" className="aiws-launch-card aiws-launch-chat" onClick={() => setView('chat')}><span><Bot size={20}/></span><b>Chat with AI</b><small>Ask questions and get help preparing exams.</small><i><ArrowRight size={15}/></i></button>
          <button type="button" className="aiws-launch-card" onClick={() => {setTool('lesson_plan_5e');setView('builder')}}><span><BookOpen size={20}/></span><b>Lesson Plans</b><small>Build structured 5E lesson plans.</small><i><ArrowRight size={15}/></i></button>
          <button type="button" className="aiws-launch-card" onClick={() => {setTool('quiz_builder');setView('builder')}}><span><CheckCircle2 size={20}/></span><b>Quiz Maker</b><small>Create short quizzes and answer keys.</small><i><ArrowRight size={15}/></i></button>
          <button type="button" className="aiws-launch-card" onClick={() => {setTool('research_assistant');setView('builder')}}><span><Globe size={20}/></span><b>Research</b><small>Prepare research briefs and evidence plans.</small><i><ArrowRight size={15}/></i></button>
          <button type="button" className="aiws-launch-card" onClick={() => {setTool('exam_mixed');setView('builder')}}><span><FileText size={20}/></span><b>Exam Creator</b><small>Generate editable, curriculum-based exams.</small><i><ArrowRight size={15}/></i></button>
        </div>
      </section>
      <div className="aiws-view-switch" role="tablist" aria-label="AI Studio workspace">
        <button type="button" role="tab" aria-selected={view === 'chat'} className={view === 'chat' ? 'active' : ''} onClick={() => setView('chat')}><Bot size={16}/> AI Chat</button>
        <button type="button" role="tab" aria-selected={view === 'exam-chat'} className={view === 'exam-chat' ? 'active' : ''} onClick={() => setView('exam-chat')}><FileText size={16}/> Exam Assistant</button>
        <button type="button" role="tab" aria-selected={view === 'builder'} className={view === 'builder' ? 'active' : ''} onClick={() => setView('builder')}><Sparkles size={16}/> Resource Builder</button>
      </div>
      <div className="aiws-chat-view" hidden={view !== 'chat'}><TeacherAIGeneralChat accessToken={accessToken}/></div>
      <div className="aiws-chat-view" hidden={view !== 'exam-chat'}><TeacherAIExamChat accessToken={accessToken} onUseDraft={onUseDraft}/></div>
      <div className="aiws-builder-view" hidden={view !== 'builder'}>
      <div className="aiws-breadcrumb">
        <span className="aiws-crumb"><span className="aiws-crumb-mark"/>{activeTool.group} <i>›</i> <b>{activeTool.label}</b></span>
        <button type="button" className="aiws-browse">Browse all tools <ArrowRight size={14}/></button>
      </div>

      <div className="aiws-hero">
        <h2>Let&rsquo;s create your <span className="aiws-hero-accent">{activeTool.label}</span>.</h2>
        <p>Add a learning objective, a topic, or both, plus any extra context to tailor your resource.</p>
        <small>{activeTool.id === 'lesson_plan_5e' ? 'A lesson plan in five stages: Engage, Explore, Explain, Elaborate, Evaluate.' : 'A curriculum-aligned exam that ExamGuard will anchor in the approved textbook for the subject and class you choose.'}</small>
        <div className="aiws-chips"><span>Try a topic:</span>
          <button type="button" onClick={() => setTopic('Finding the main idea')}>Finding the main idea</button>
          <button type="button" onClick={() => setTopic('Adding and subtracting fractions')}>Fractions</button>
        </div>
      </div>

      <div className="aiws-form-card">
        <label className="aiws-field">
          <span className="aiws-label">Learning Objective <i className="aiws-info" title="Optional. What should students be able to do?">i</i></span>
          <input value={learningObjective} onChange={e => setLearningObjective(e.target.value)} placeholder="Students will explain a scientific concept…" maxLength={1000}/>
        </label>
        <label className="aiws-field">
          <span className="aiws-label">Topic or Main Idea <i className="aiws-info" title="Required. The subject matter of this resource.">i</i></span>
          <textarea rows={4} value={topic} onChange={e => setTopic(e.target.value.slice(0, 2000))} placeholder="e.g. Finding the main idea"/>
          <span className="aiws-counter">{topic.length}/2000</span>
        </label>
        <div className="aiws-attach-row">
          <button type="button" className="aiws-attach" title="Only centrally approved textbooks are used for grounding" onClick={() => setNotice('ExamGuard grounds AI output in approved textbooks only — no file upload needed. Set the subject and class instead.')}><FileText size={15}/> File</button>
          <button type="button" className={'aiws-attach' + (referenceLabel === 'Website' ? ' active' : '')} onClick={() => { setReferenceLabel('Website'); const url = window.prompt('Paste a website URL (unverified reference):', referenceUrl || 'https://'); if (url !== null) setReferenceUrl(url); }}><Globe size={15}/> Website</button>
          <button type="button" className={'aiws-attach' + (referenceLabel === 'YouTube' ? ' active' : '')} onClick={() => { setReferenceLabel('YouTube'); const url = window.prompt('Paste a YouTube link (unverified reference):', referenceUrl || 'https://'); if (url !== null) setReferenceUrl(url); }}><Youtube size={15}/> YouTube</button>
          <button type="button" className="aiws-attach aiws-attach-icon" title="Reading level" onClick={() => setNotice('Set the reading level below to tailor the language.')}><GraduationCap size={15}/></button>
        </div>
        {referenceUrl && <div className="aiws-ref-tag">{referenceLabel || 'Reference'}: <a href={referenceUrl} target="_blank" rel="noreferrer">{referenceUrl}</a><button type="button" onClick={() => { setReferenceUrl(''); setReferenceLabel(''); }}>remove</button></div>}
        <div className="aiws-form-actions">
          <button type="button" className="aiws-text-btn" onClick={clearForm}><Eraser size={15}/> Clear All</button>
          <button type="button" className="aiws-text-btn aiws-enhance" disabled={enhancing || (!topic.trim() && !learningObjective.trim())} onClick={() => void enhance()}>{enhancing ? <LoaderCircle size={15} className="aiws-spin"/> : <Wand2 size={15}/>} Enhance</button>
        </div>
      </div>

      <div className="aiws-form-card aiws-settings-card">
        {isExam && <div className="aiws-grid-2">
          <label className="aiws-field"><span className="aiws-label">Subject</span>
            <select value={subject} onChange={e => setSubject(e.target.value)}>
              <option value="">Choose a subject</option>
              {subjects.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
              {!subjects.length && <option value="Mathematics">Mathematics</option>}
            </select>
          </label>
          <label className="aiws-field"><span className="aiws-label">Class</span>
            <select value={gradeLevel} onChange={e => setGradeLevel(e.target.value)}>{GRADE_LEVELS.map(g => <option key={g} value={g}>{g}</option>)}</select>
          </label>
        </div>}
        <div className="aiws-grid-2">
          <label className="aiws-field"><span className="aiws-label">Reading Level</span>
            <select value={readingLevel} onChange={e => setReadingLevel(e.target.value)}>{READING_LEVELS.map(l => <option key={l} value={l}>{l}</option>)}</select>
          </label>
          <label className="aiws-field"><span className="aiws-label">Unit (optional)</span>
            <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="e.g. Unit 2"/>
          </label>
        </div>
        {isExam && <div className="aiws-grid-3">
          <label className="aiws-field"><span className="aiws-label">Questions</span>
            <input type="number" min={1} max={30} value={questionCount} onChange={e => setQuestionCount(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}/>
          </label>
          <label className="aiws-field"><span className="aiws-label">Difficulty</span>
            <select value={difficulty} onChange={e => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
          </label>
          <label className="aiws-field"><span className="aiws-label">Duration (min)</span>
            <input type="number" min={1} max={600} value={durationMinutes} onChange={e => setDurationMinutes(Math.max(1, Math.min(600, Number(e.target.value) || 1)))}/>
          </label>
        </div>}
      </div>

      <div className="aiws-generate-row">
        <div className="aiws-mode-row">
          <label className="aiws-mini-select" title="Generation mode">
            <Sparkles size={14}/>
            <select value={mode} onChange={e => setMode(e.target.value)}><option value="Fast">Fast</option><option value="Thorough">Thorough</option></select>
          </label>
          <label className="aiws-mini-select">
            <Globe size={14}/>
            <select value={language} onChange={e => setLanguage(e.target.value as 'English' | 'Kinyarwanda')}><option value="English">English</option><option value="Kinyarwanda">Kinyarwanda</option></select>
          </label>
        </div>
        <button type="button" className="aiws-generate" disabled={busy || topic.trim().length < 2} onClick={() => void generate()}>
          {busy ? <><LoaderCircle size={17} className="aiws-spin"/> Generating…</> : <>Generate <ArrowRight size={17}/></>}
        </button>
      </div>

      {error && <div className="aiws-alert error"><AlertCircle size={15}/><span>{error}</span></div>}
      {notice && <div className="aiws-alert notice"><CheckCircle2 size={15}/><span>{notice}</span></div>}

      {busy && <div className="aiws-loading"><span className="aiws-loading-orb"><BrandLogo size="sm"/></span><div><b>{isExam ? 'Building your examination' : 'Writing your lesson plan'}</b><p>{isExam ? 'Reading the approved textbook and drafting balanced questions…' : 'Structuring the five stages from your topic…'}</p><div className="aiws-progress"><span/></div></div></div>}

      {result && !busy && <div className="aiws-output">
        <div className="aiws-output-head">
          <div><span className="aiws-output-kind">{result.kind === 'exam' ? (result.tool === 'quiz_builder' ? 'Quiz draft' : 'Exam draft') : result.kind === 'research' ? 'Research brief' : 'Lesson plan'}</span><h3>{result.title}</h3></div>
          <div className="aiws-output-actions">
            <button type="button" className="aiws-text-btn" onClick={() => void copyResult()}><Copy size={15}/> Copy</button>
            <button type="button" className="aiws-text-btn" onClick={() => window.print()}><Printer size={15}/> Print</button>
            {result.kind === 'exam' && result.draft && <button type="button" className="aiws-cta" onClick={() => onUseDraft(result.draft!)}><ArrowRight size={15}/> Send File to Exam Editor</button>}
          </div>
        </div>
        {result.groundedIn.length > 0 && <div className="aiws-grounded"><ShieldCheck size={14}/> Grounded in approved textbooks: {result.groundedIn.join(', ')}</div>}
        {result.sources.length > 0 && <div className="aiws-sources">{result.sources.map((s, i) => <span key={i}>{s.title} · {s.source}{s.url && <a href={s.url} target="_blank" rel="noreferrer">Open</a>}</span>)}</div>}

        {result.kind === 'exam' && result.draft && <div className="aiws-exam">
          {result.draft.instructions && <p className="aiws-instructions">{result.draft.instructions}</p>}
          <div className="aiws-exam-meta"><span><ListChecks size={14}/>{result.draft.questions.length} questions</span>{result.draft.durationMinutes ? <span><Clock3 size={14}/>{result.draft.durationMinutes} minutes</span> : null}</div>
          {result.draft.questions.map((q, i) => <article className="aiws-question" key={i}>
            <div className="aiws-q-head"><span className="aiws-q-num">{i + 1}</span><span className="aiws-q-type">{(q.type || 'question').replace(/_/g, ' ')}</span>{typeof q.points === 'number' && <span className="aiws-q-points">{q.points} mark{q.points === 1 ? '' : 's'}</span>}</div>
            <p className="aiws-q-prompt">{q.question}</p>
            {Array.isArray(q.options) && q.options.length > 0 && <ul className="aiws-q-options">{q.options.map((opt, j) => <li key={j} className={String(q.correctAnswer) === String(opt) ? 'correct' : ''}>{opt}</li>)}</ul>}
            {(q.correctAnswer || q.modelAnswer) && <p className="aiws-q-answer"><b>Answer:</b> {String(q.correctAnswer || q.modelAnswer || '')}</p>}
            {Array.isArray(q.markingPoints) && q.markingPoints.length > 0 && <ul className="aiws-q-marks">{q.markingPoints.map((m, j) => <li key={j}>{m}</li>)}</ul>}
            {q.sourceReference && <p className="aiws-q-source">Source: {q.sourceReference}</p>}
          </article>)}
          {Array.isArray(result.draft.sourceNotes) && result.draft.sourceNotes.length > 0 && <div className="aiws-notes"><b>Source notes</b><ul>{result.draft.sourceNotes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>}
        </div>}

        {result.kind === 'research' && result.document && <div className="aiws-lesson aiws-research">{result.document.overview && <p className="aiws-overview">{result.document.overview}</p>}{(result.document.sections ?? []).map((section,i)=><section className="aiws-stage" key={i}><h4>{section.heading}</h4><p>{section.content}</p></section>)}{result.document.researchQuestions?.length ? <section><h4>Research questions</h4><ul>{result.document.researchQuestions.map((x,i)=><li key={i}>{x}</li>)}</ul></section> : null}{result.document.searchQueries?.length ? <section><h4>Suggested search queries</h4><ul>{result.document.searchQueries.map((x,i)=><li key={i}>{x}</li>)}</ul></section> : null}{result.document.evidenceChecklist?.length ? <section><h4>Evidence to collect</h4><ul>{result.document.evidenceChecklist.map((x,i)=><li key={i}>{x}</li>)}</ul></section> : null}{result.document.classroomApplication && <section><h4>Classroom application</h4><p>{result.document.classroomApplication}</p></section>}<p className="aiws-research-note">{result.document.verificationNote || 'Verify claims and sources before academic submission. AI-generated citations are not supplied as verified references.'}</p></div>}
        {result.kind === 'lesson_plan' && result.document && <div className="aiws-lesson">
          {result.document.overview && <p className="aiws-overview">{result.document.overview}</p>}
          {!!result.document.objectives?.length && <section><h4>Learning objectives</h4><ul>{result.document.objectives.map((o, i) => <li key={i}>{o}</li>)}</ul></section>}
          {!!result.document.materials?.length && <section><h4>Materials</h4><ul>{result.document.materials.map((m, i) => <li key={i}>{m}</li>)}</ul></section>}
          <section><h4>Lesson stages</h4>
            <div className="aiws-stages">{(result.document.stages ?? []).map((stage, i) => <div className="aiws-stage" key={i}>
              <div className="aiws-stage-head"><b>{stage.name}</b>{stage.duration && <span><Clock3 size={13}/>{stage.duration}</span>}</div>
              {stage.objective && <p className="aiws-stage-obj">{stage.objective}</p>}
              {stage.teacher && <p><b>Teacher:</b> {stage.teacher}</p>}
              {stage.students && <p><b>Students:</b> {stage.students}</p>}
            </div>)}</div>
          </section>
          {!!result.document.assessment?.length && <section><h4>Assessment</h4><ul>{result.document.assessment.map((a, i) => <li key={i}>{a}</li>)}</ul></section>}
          {!!result.document.differentiation?.length && <section><h4>Differentiation</h4><ul>{result.document.differentiation.map((a, i) => <li key={i}>{a}</li>)}</ul></section>}
          {result.document.homework && <section><h4>Homework</h4><p>{result.document.homework}</p></section>}
        </div>}
      </div>}

      {!result && !busy && <div className="aiws-empty">
        <span className="aiws-empty-orb"><Sparkles size={20}/></span>
        <b>Your generated resource will appear here.</b>
        <p>Pick a tool, describe the topic, then press Generate. Exams become editable questions; lesson plans open as a ready-to-use document.</p>
      </div>}
      </div>
    </main>
  </section>;
}
