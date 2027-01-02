import { useState } from 'react';
import { MaterialsView } from './lesson-plans/MaterialsView';
import {
  CheckCircle2,
  LoaderCircle,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2
} from 'lucide-react';
import type { LessonPlan } from '../../teacher/types';
import { normalizeSubjectForClass } from '../../teacher/curriculum';
import { makeId } from '../../teacher/utils';
import { studioPostJson } from '../../teacher/studioFetch';
import { ClassLevelSelect, SubjectSelect } from './CurriculumSelects';
import { useTeacherFeedback } from './TeacherFeedbackContext';

function createBlankPlan(): LessonPlan {
  return {
    id: makeId('plan'),
    title: 'New Lesson Plan',
    subject: 'Biology',
    classLevel: 'S4',
    unit: '',
    topic: '',
    term: 'Term 1',
    date: new Date().toISOString().slice(0, 10),
    durationMinutes: 40,
    objectives: [''],
    materials: [''],
    introduction: '',
    development: '',
    conclusion: '',
    assessment: '',
    homework: '',
    inclusionNotes: '',
    status: 'draft',
    updatedAt: new Date().toISOString()
  };
}

export function TeacherLessonPlansPage({
  accessToken,
  plans,
  onSavePlans
}: {
  accessToken: string;
  plans: LessonPlan[];
  onSavePlans: (next: LessonPlan[]) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>(plans[0]?.id ?? '');
  const [draft, setDraft] = useState<LessonPlan>(() => plans[0] ?? createBlankPlan());
  const [view, setView] = useState<'edit' | 'print'>('edit');
  const [workspaceTab, setWorkspaceTab] = useState<'plan' | 'materials'>('plan');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [planSearch, setPlanSearch] = useState('');
  const [aiLanguage, setAiLanguage] = useState<'English' | 'Kinyarwanda' | 'French' | 'Kiswahili'>('English');
  const [aiFocus, setAiFocus] = useState('');
  const { confirm, notify } = useTeacherFeedback();

  const filteredPlans = plans.filter((plan) => {
    const query = planSearch.trim().toLocaleLowerCase();
    if (!query) return true;
    return [plan.title, plan.subject, plan.classLevel, plan.schoolName ?? '', plan.term]
      .some((value) => value.toLocaleLowerCase().includes(query));
  });

  const duplicatePlan = async (plan: LessonPlan) => {
    const copy: LessonPlan = {
      ...plan,
      id: makeId('plan'),
      title: `${plan.title || 'Lesson Plan'} (Copy)`,
      status: 'draft',
      updatedAt: new Date().toISOString()
    };
    setBusy(true);
    try {
      await onSavePlans([copy, ...plans]);
      selectPlan(copy);
      notify('Lesson plan duplicated', 'success');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not duplicate lesson plan.';
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectPlan = (plan: LessonPlan) => {
    setSelectedId(plan.id);
    setDraft(plan);
    setView('edit');
    setFeedback(null);
  };

  const handleNew = async () => {
    if (draft.title.trim() && draft.title !== 'New Lesson Plan') {
      const ok = await confirm({
        title: 'Do you want to create a new lesson plan?',
        message: 'Unsaved changes to the current plan may be lost.',
        confirmLabel: 'Yes, create new',
        tone: 'primary'
      });
      if (!ok) return;
    }
    const fresh = createBlankPlan();
    setSelectedId(fresh.id);
    setDraft(fresh);
    setView('edit');
    setFeedback(null);
    notify('New lesson plan created', 'info');
  };

  const savePlan = async (statusOverride?: 'draft' | 'ready') => {
    if (!draft.title.trim()) {
      setFeedback({ kind: 'error', text: 'Enter a lesson title.' });
      notify('Enter a lesson title.', 'error');
      return;
    }
    if (statusOverride === 'ready') {
      const ok = await confirm({
        title: `Do you want to mark "${draft.title}" as ready?`,
        message: 'The lesson plan will be saved with Ready status.',
        confirmLabel: 'Yes, mark ready',
        tone: 'primary'
      });
      if (!ok) return;
    }
    const nextPlan: LessonPlan = {
      ...draft,
      status: statusOverride ?? draft.status,
      updatedAt: new Date().toISOString()
    };
    const exists = plans.some((p) => p.id === nextPlan.id);
    const nextList = exists
      ? plans.map((p) => (p.id === nextPlan.id ? nextPlan : p))
      : [nextPlan, ...plans];
    setBusy(true);
    setFeedback(null);
    try {
      await onSavePlans(nextList);
      setDraft(nextPlan);
      setSelectedId(nextPlan.id);
      const msg = statusOverride === 'ready' ? 'Lesson plan marked ready' : 'Lesson plan saved';
      setFeedback({ kind: 'success', text: msg });
      notify(msg, 'success');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not save lesson plan to the database.';
      setFeedback({ kind: 'error', text: msg });
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const deletePlan = async () => {
    const ok = await confirm({
      title: `Do you want to delete "${draft.title || 'this lesson plan'}"?`,
      message: 'This action cannot be undone.',
      confirmLabel: 'Yes, delete',
      tone: 'danger'
    });
    if (!ok) return;
    const deletedTitle = draft.title || 'Lesson plan';
    const nextList = plans.filter((p) => p.id !== draft.id);
    setBusy(true);
    try {
      await onSavePlans(nextList);
      if (nextList[0]) selectPlan(nextList[0]);
      else {
        const fresh = createBlankPlan();
        setSelectedId(fresh.id);
        setDraft(fresh);
        setView('edit');
        setFeedback(null);
      }
      notify(`Deleted "${deletedTitle}"`, 'success');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not delete lesson plan from the database.';
      setFeedback({ kind: 'error', text: msg });
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };


  const loadSamplePlan = () => {
    const sample = createBlankPlan();
    const next: LessonPlan = {
      ...sample,
      title: 'Factors Affecting the Rate of Photosynthesis',
      topic: 'Factors Affecting the Rate of Photosynthesis',
      subject: 'Biology and Health Sciences',
      classLevel: 'S2',
      unit: 'Nutrition in Plants (Photosynthesis)',
      unitNo: '4',
      lessonNo: '2 of 6',
      classSize: '42',
      keyUnitCompetence: 'Explain photosynthesis and the factors affecting its rate.',
      instructionalObjective: 'Learners will identify and explain light intensity, carbon dioxide concentration and temperature as factors affecting photosynthesis.',
      planLocation: 'Inside classroom (group seating)',
      learningMaterials: 'Potted plant, photosynthesis diagrams, data cards and learner textbooks.',
      references: 'REB Biology Learner’s Book, Unit 4.',
      senSummary: [{category:'Visual',count:2},{category:'Hearing',count:0},{category:'Physical',count:1},{category:'Intellectual',count:0},{category:'Speech / Language',count:0},{category:'Gifted',count:3}],
      senNote: 'Seat learners with visual difficulties near the board and provide enlarged diagrams.',
      objectives: ['Explain three factors affecting the rate of photosynthesis.'],
      materials: ['Potted plant', 'Diagrams', 'Data cards'],
      introduction: 'Ask learners why plants grow faster in sunny places than in deep shade.',
      development: 'Learners work in groups to analyse how light, carbon dioxide and temperature affect photosynthesis.',
      conclusion: 'Learners summarise the three limiting factors and answer short evaluation questions.',
      assessment: 'Name three factors affecting photosynthesis and explain one.',
      homework: 'Draw and label a diagram showing the factors affecting photosynthesis.',
      steps: [
        {id:makeId('step'),phase:'Introduction',label:'Introduction',timingMinutes:5,activityDescription:'Activate prior knowledge using a potted plant.',teacherActivities:'Show a potted plant and ask why plants grow differently in sunlight and shade.',learnerActivities:'Observe, discuss and share prior knowledge.',genericCompetences:'Communication and critical thinking.'},
        {id:makeId('step'),phase:'Development',label:'Development 1 · Discovery',timingMinutes:25,activityDescription:'Group analysis of factors affecting photosynthesis.',teacherActivities:'Guide groups as they analyse light, carbon dioxide and temperature scenarios.',learnerActivities:'Discuss scenarios and record how each factor affects photosynthesis.',genericCompetences:'Cooperation, problem solving and environmental awareness.'},
        {id:makeId('step'),phase:'Conclusion',label:'Conclusion · Evaluation',timingMinutes:10,activityDescription:'Summary and exit questions.',teacherActivities:'Lead a recap and ask three evaluation questions.',learnerActivities:'Summarise key ideas and answer the questions.',genericCompetences:'Communication and lifelong learning.'}
      ]
    };
    setSelectedId(next.id);
    setDraft(next);
    setView('edit');
    setFeedback({kind:'success',text:'REB sample lesson plan loaded. Review and save it to keep it.'});
  };

  const exportPlanJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], {type:'application/json;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (draft.title || 'lesson-plan').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportPlanWord = () => {
    const esc = (value: string) => value.replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch] || ch));
    const stepHtml = (draft.steps ?? []).map(step => '<h3>' + esc(step.phase + ' · ' + step.label) + ' (' + step.timingMinutes + ' min)</h3><p><b>Teacher:</b> ' + esc(step.teacherActivities || step.activityDescription) + '</p><p><b>Learners:</b> ' + esc(step.learnerActivities) + '</p><p><b>Competences:</b> ' + esc(step.genericCompetences) + '</p>').join('');
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>Lesson Plan</title></head><body><h1>' + esc(draft.title) + '</h1><p>' + esc([draft.schoolName,draft.teacherName,draft.subject,draft.classLevel,draft.term,draft.date].filter(Boolean).join(' · ')) + '</p><h2>Objectives</h2><p>' + esc((draft.objectives || []).join('\n')) + '</p><h2>Learning materials</h2><p>' + esc((draft.materials || []).join('\n')) + '</p>' + stepHtml + '<h2>Assessment</h2><p>' + esc(draft.assessment) + '</p><h2>Homework</h2><p>' + esc(draft.homework) + '</p></body></html>';
    const blob = new Blob([html], {type:'application/msword;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (draft.title || 'lesson-plan').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.doc';
    link.click();
    URL.revokeObjectURL(url);
  };

  const generateWithAI = async () => {
    if (!draft.topic.trim() && !draft.title.trim()) {
      setFeedback({ kind: 'error', text: 'Enter a topic first.' });
      notify('Enter a topic first.', 'warning');
      return;
    }
    if (draft.objectives.some((x) => x.trim()) || draft.development.trim()) {
      const ok = await confirm({
        title: 'Do you want to replace this plan with an AI draft?',
        message: 'Current objectives and lesson steps will be updated.',
        confirmLabel: 'Yes, draft with AI',
        tone: 'primary'
      });
      if (!ok) return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const data = await studioPostJson<{ plan?: Record<string, any> }>(
        '/api/teacher-studio/generate-lesson-plan',
        accessToken,
        {
          subject: draft.subject || 'General',
          classLevel: draft.classLevel || 'S4',
          unit: draft.unit,
          topic: draft.topic || draft.title,
          durationMinutes: draft.durationMinutes,
          term: draft.term,
          language: aiLanguage,
          notes: aiFocus.trim()
        },
        'Could not generate lesson plan.'
      );
      const p = data.plan || {};
      setDraft({
        ...draft,
        title: String(p.title || draft.title),
        objectives: Array.isArray(p.objectives) ? p.objectives.map(String) : draft.objectives,
        materials: Array.isArray(p.materials) ? p.materials.map(String) : draft.materials,
        introduction: String(p.introduction || ''),
        development: String(p.development || ''),
        conclusion: String(p.conclusion || ''),
        assessment: String(p.assessment || ''),
        homework: String(p.homework || ''),
        inclusionNotes: String(p.inclusionNotes || ''),
        steps: (() => {
          const current = draft.steps ?? [];
          const phaseText = { Introduction: String(p.introduction || ''), Development: String(p.development || ''), Conclusion: String(p.conclusion || '') };
          const introMinutes = Math.max(1, Math.round(draft.durationMinutes * 0.15));
          const developmentMinutes = Math.max(1, Math.round(draft.durationMinutes * 0.7));
          const conclusionMinutes = Math.max(1, draft.durationMinutes - introMinutes - developmentMinutes);
          const phaseMinutes = { Introduction: introMinutes, Development: developmentMinutes, Conclusion: conclusionMinutes };
          return (['Introduction', 'Development', 'Conclusion'] as const).map((phase) => {
            const existing = current.find((step) => step.phase === phase);
            const description = phaseText[phase];
            return existing ? { ...existing, activityDescription: description || existing.activityDescription, teacherActivities: description || existing.teacherActivities } : {
              id: makeId('step'), phase, label: phase, timingMinutes: phaseMinutes[phase], activityDescription: description, teacherActivities: description, learnerActivities: '', genericCompetences: ''
            };
          });
        })()
      });
      setFeedback({ kind: 'success', text: 'Lesson plan drafted.' });
      notify('Lesson plan drafted with AI', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not generate lesson plan.';
      setFeedback({ kind: 'error', text: msg });
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tg-split">
      <aside className="tg-list-panel tg-no-print" aria-label="Saved lesson plans">
        <div className="tg-list-head">
          <strong style={{ fontSize: 13.5 }}>Plans ({plans.length})</strong>
          <button type="button" className="tg-btn tg-btn-primary" style={{ minHeight: 32, padding: '4px 10px' }} onClick={handleNew}>
            <Plus size={14} /> New
          </button>
        </div>
        <input
          type="search"
          className="tg-input"
          aria-label="Search saved lesson plans"
          placeholder="Search by title, subject, class or school…"
          value={planSearch}
          onChange={(event) => setPlanSearch(event.target.value)}
        />
        {filteredPlans.length === 0 ? (
          <div className="tg-empty" style={{ padding: 24 }}>
            <span className="tg-meta">{plans.length ? 'No plans match your search.' : 'No saved plans'}</span>
          </div>
        ) : (
          filteredPlans.map((plan) => (
            <div key={plan.id} className={selectedId === plan.id ? 'tg-list-item active' : 'tg-list-item'} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', textAlign: 'left', background: 'transparent', border: 0, color: 'inherit', cursor: 'pointer' }} onClick={() => selectPlan(plan)}>
                <strong>{plan.title}</strong>
                <span>{plan.subject} · {plan.classLevel} · {plan.durationMinutes} min</span>
              </button>
              <button type="button" className="tg-btn tg-btn-ghost" disabled={busy} onClick={() => void duplicatePlan(plan)} aria-label={`Duplicate ${plan.title}`}>
                <Plus size={13} /> Copy
              </button>
            </div>
          ))
        )}
      </aside>

      <div className="tg-stack">
        <div className="tg-row-between tg-no-print">
          <div className="tg-tabs">
            <button type="button" className={workspaceTab === "plan" ? "tg-tab active" : "tg-tab"} onClick={() => setWorkspaceTab("plan")}>Lesson Plan</button>
            <button type="button" className={workspaceTab === "materials" ? "tg-tab active" : "tg-tab"} onClick={() => setWorkspaceTab("materials")}>Teaching Materials</button>
          </div>
          <div className="tg-tabs">
            <button type="button" className={view === 'edit' ? 'tg-tab active' : 'tg-tab'} onClick={() => setView('edit')}>Edit</button>
            <button type="button" className={view === 'print' ? 'tg-tab active' : 'tg-tab'} onClick={() => setView('print')}>Print View</button>
          </div>
        </div>

        {feedback && (
          <div className={`tg-alert ${feedback.kind === 'error' ? 'tg-alert-error' : 'tg-alert-success'}`} role="status">
            <span>{feedback.text}</span>
            <button type="button" className="tg-btn tg-btn-ghost" onClick={() => setFeedback(null)}>Dismiss</button>
          </div>
        )}

        {workspaceTab === "materials" ? (
          <MaterialsView plan={draft} onSave={(materials) => setDraft(current => ({ ...current, interactiveMaterials: materials, updatedAt: new Date().toISOString() }))} onNotify={(message, tone) => notify(message, tone === "error" ? "error" : "success")} />
        ) : <>
        <section className="tg-card tg-stack tg-no-print" aria-label="Lesson plan preparation and AI generation">
          <div className="tg-row-between">
            <strong>Lesson Plan Assistant</strong>
            <span className="tg-meta">Prepare with the REB format · Generate with AI</span>
          </div>
          <div className="tg-grid-4">
            <div className="tg-field">
              <label>Subject</label>
              <SubjectSelect value={draft.subject} classLevel={draft.classLevel} onChange={next => setDraft({ ...draft, subject: next })} />
            </div>
            <div className="tg-field">
              <label>Class</label>
              <ClassLevelSelect value={draft.classLevel} onChange={next => setDraft({ ...draft, classLevel: next, subject: normalizeSubjectForClass(draft.subject, next) })} />
            </div>
            <div className="tg-field">
              <label>Lesson title / topic</label>
              <input className="tg-input" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value, topic: e.target.value })} placeholder="e.g. Factors affecting photosynthesis" />
            </div>
            <div className="tg-field">
              <label>Duration (minutes)</label>
              <input type="number" min={20} max={240} className="tg-input" value={draft.durationMinutes} onChange={e => setDraft({ ...draft, durationMinutes: Math.max(20, Math.min(240, Number(e.target.value) || 40)) })} />
            </div>
          </div>
          <div className="tg-row-between" style={{ flexWrap: 'wrap' }}>
            <label className="tg-meta" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              AI language
              <select className="tg-select" value={aiLanguage} onChange={e => setAiLanguage(e.target.value as typeof aiLanguage)}>
                <option>English</option><option>Kinyarwanda</option><option>French</option><option>Kiswahili</option>
              </select>
            </label>
            <button type="button" className="tg-btn tg-btn-accent" disabled={busy} onClick={() => void generateWithAI()}>
              {busy ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
              {busy ? 'Generating…' : 'Generate Plan'}
            </button>
          </div>
        </section>

        {view === 'edit' ? (
          <section className="tg-card tg-stack">
            <div className="tg-row-between"><strong>REB Lesson Plan</strong><span className="tg-meta">Official lesson preparation format</span></div>
            <div className="tg-grid-2">
              <div className="tg-field"><label>School Name</label><input className="tg-input" value={draft.schoolName ?? ''} onChange={e=>setDraft({...draft,schoolName:e.target.value})}/></div>
              <div className="tg-field"><label>Teacher's Name</label><input className="tg-input" value={draft.teacherName ?? ''} onChange={e=>setDraft({...draft,teacherName:e.target.value})}/></div>
              <div className="tg-field"><label>Province</label><input className="tg-input" value={draft.schoolProvince ?? ''} onChange={e=>setDraft({...draft,schoolProvince:e.target.value})}/></div>
              <div className="tg-field"><label>District</label><input className="tg-input" value={draft.schoolDistrict ?? ''} onChange={e=>setDraft({...draft,schoolDistrict:e.target.value})}/></div>
            </div>
            <div className="tg-grid-4">
              <div className="tg-field"><label>Term</label><select className="tg-select" value={draft.term} onChange={e=>setDraft({...draft,term:e.target.value})}><option>Term 1</option><option>Term 2</option><option>Term 3</option></select></div>
              <div className="tg-field"><label>Date</label><input type="date" className="tg-input" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></div>
              <div className="tg-field"><label>Subject</label><SubjectSelect value={draft.subject} classLevel={draft.classLevel} onChange={next=>setDraft({...draft,subject:next})}/></div>
              <div className="tg-field"><label>Class</label><ClassLevelSelect value={draft.classLevel} onChange={next=>setDraft({...draft,classLevel:next,subject:normalizeSubjectForClass(draft.subject,next)})}/></div>
            </div>
            <div className="tg-grid-4">
              <div className="tg-field"><label>Unit N°</label><input className="tg-input" value={draft.unitNo??''} onChange={e=>setDraft({...draft,unitNo:e.target.value})}/></div>
              <div className="tg-field"><label>Lesson N°</label><input className="tg-input" value={draft.lessonNo??''} onChange={e=>setDraft({...draft,lessonNo:e.target.value})}/></div>
              <div className="tg-field"><label>Duration (minutes)</label><input type="number" min={1} max={600} className="tg-input" value={draft.durationMinutes} onChange={e=>setDraft({...draft,durationMinutes:Math.max(1,Number(e.target.value)||40)})}/></div>
              <div className="tg-field"><label>Class size</label><input className="tg-input" value={draft.classSize??''} placeholder="e.g. 40 learners" onChange={e=>setDraft({...draft,classSize:e.target.value})}/></div>
            </div>
            <div className="tg-field">
              <label>Type of Special Educational Needs (SEN) — number of learners</label>
              <div className="tg-grid-4">
                {(draft.senSummary ?? [{category:'Visual',count:0},{category:'Hearing',count:0},{category:'Physical',count:0},{category:'Intellectual',count:0},{category:'Speech / Language',count:0},{category:'Gifted',count:0}]).map((entry,index)=>(
                  <div className="tg-field" key={entry.category}>
                    <label>{entry.category}</label>
                    <input type="number" min={0} max={99} className="tg-input" value={entry.count} onChange={e=>{
                      const current=draft.senSummary ?? [{category:'Visual',count:0},{category:'Hearing',count:0},{category:'Physical',count:0},{category:'Intellectual',count:0},{category:'Speech / Language',count:0},{category:'Gifted',count:0}];
                      const next=current.map((item,i)=>i===index?{...item,count:Math.max(0,Math.min(99,Number(e.target.value)||0))}:item);
                      setDraft({...draft,senSummary:next});
                    }}/>
                  </div>
                ))}
              </div>
              <textarea className="tg-textarea" placeholder="SEN accommodations and support notes" value={draft.senNote??draft.inclusionNotes??''} onChange={e=>setDraft({...draft,senNote:e.target.value,inclusionNotes:e.target.value})}/>
            </div>
            <div className="tg-field"><label>Unit title</label><input className="tg-input" value={draft.unitTitle??draft.unit} onChange={e=>setDraft({...draft,unit:e.target.value,unitTitle:e.target.value})}/></div>
            <div className="tg-field"><label>Key Unit Competence</label><textarea className="tg-textarea" value={draft.keyUnitCompetence??''} onChange={e=>setDraft({...draft,keyUnitCompetence:e.target.value})}/></div>
            <div className="tg-field"><label>Title of the lesson</label><input className="tg-input" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value,topic:e.target.value})}/></div>
            <div className="tg-field"><label>Additional focus for AI (optional)</label><textarea className="tg-textarea" rows={2} placeholder="e.g. practical demonstration, pair work, inclusive activities, local examples" value={aiFocus} onChange={e=>setAiFocus(e.target.value)}/></div>
            <div className="tg-field"><label>Instructional Objective</label><textarea className="tg-textarea" value={draft.instructionalObjective??(draft.objectives||[]).filter(Boolean).join('\n')} onChange={e=>setDraft({...draft,instructionalObjective:e.target.value,objectives:e.target.value.split('\n')})}/></div>
            <div className="tg-field"><label>Plan for this Class (location: in / outside)</label><input className="tg-input" value={draft.planLocation??'Indoor (Classroom)'} onChange={e=>setDraft({...draft,planLocation:e.target.value})}/></div>
            <div className="tg-grid-2">
              <div className="tg-field"><label>Learning Materials (for all learners)</label><textarea className="tg-textarea" value={draft.learningMaterials ?? (draft.materials || []).join('\n')} onChange={e=>setDraft({...draft,learningMaterials:e.target.value,materials:e.target.value.split('\n')})}/></div>
              <div className="tg-field"><label>References</label><textarea className="tg-textarea" value={draft.references ?? ''} onChange={e=>setDraft({...draft,references:e.target.value})}/></div>
            </div>
            <div className="tg-row-between"><strong>Teaching and learning activities</strong><span className="tg-meta">Teacher · Learners · Competences</span></div>
            <div className="tg-card tg-stack">
              <div className="tg-row-between"><strong>Teaching and learning activities</strong><button type="button" className="tg-btn tg-btn-outline" onClick={()=>{
                const steps=[...(draft.steps??[])];
                const count=steps.filter(s=>s.phase==='Development').length;
                const conclusionIndex=steps.findIndex(s=>s.phase==='Conclusion');
                const next={id:'step-'+Date.now(),phase:'Development' as const,label:'Development '+(count+1),timingMinutes:10,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''};
                if(conclusionIndex>=0) steps.splice(conclusionIndex,0,next); else steps.push(next);
                setDraft({...draft,steps});
              }}><Plus size={14}/> Add development activity</button></div>
              {(['Introduction','Development','Conclusion'] as const).flatMap(phase=>{
                const steps=(draft.steps??[]).filter(s=>s.phase===phase);
                return steps.length?steps.map(step=>({phase,step})):phase==='Development'?[]:[{phase,step:{id:'step-'+phase,phase,label:phase,timingMinutes:phase==='Introduction'?5:10,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''}}];
              }).map(({phase,step},index)=>{
                const keys={Introduction:'introduction',Development:'development',Conclusion:'conclusion'} as const;
                const update=(patch:Partial<NonNullable<LessonPlan['steps']>[number]>)=>{
                  const current=[...(draft.steps??[])];
                  const at=current.findIndex(s=>s.id===step.id);
                  if(at<0) current.push({...step,...patch}); else current[at]={...current[at],...patch};
                  setDraft({...draft,steps:current});
                };
                const remove=()=>setDraft({...draft,steps:(draft.steps??[]).filter(s=>s.id!==step.id)});
                return <div className="tg-card tg-stack" key={step.id}>
                  <div className="tg-row-between"><strong>{phase==='Development'?(step.label||'Development activity'):phase}</strong><div className="tg-row-between">
                    <label className="tg-meta">Minutes <input aria-label={phase+' timing'} type="number" min={1} max={240} className="tg-input" style={{width:72}} value={step.timingMinutes} onChange={e=>update({timingMinutes:Math.max(1,Number(e.target.value)||1)})}/></label>
                    {phase==='Development'&&<button type="button" className="tg-btn tg-btn-danger" onClick={remove}><Trash2 size={14}/> Remove</button>}
                  </div></div>
                  <div className="tg-field"><label>Activity title</label><input className="tg-input" value={step.label} onChange={e=>update({label:e.target.value})}/></div>
                  <div className="tg-grid-2">
                    <div className="tg-field"><label>Teacher's activities</label><textarea className="tg-textarea" value={step.teacherActivities||draft[keys[phase]]} onChange={e=>{update({teacherActivities:e.target.value});setDraft(d=>({...d,[keys[phase]]:e.target.value}));}}/></div>
                    <div className="tg-field"><label>Learner's activities</label><textarea className="tg-textarea" value={step.learnerActivities} onChange={e=>update({learnerActivities:e.target.value})}/></div>
                  </div>
                  <div className="tg-field"><label>Generic competences and cross-cutting issues + short explanation</label><textarea className="tg-textarea" value={step.genericCompetences} onChange={e=>update({genericCompetences:e.target.value})}/></div>
                </div>;
              })}
              <div className="tg-row-between"><span className="tg-meta">Total allocated: {(draft.steps??[]).reduce((n,s)=>n+s.timingMinutes,0)} / {draft.durationMinutes} minutes</span><span className="tg-meta">Adjust each activity to fit the lesson duration.</span></div>
            </div>
            <div className="tg-grid-2">
              <div className="tg-field"><label>Assessment / Evaluation Questions</label><textarea className="tg-textarea" value={draft.assessment} onChange={e=>setDraft({...draft,assessment:e.target.value})}/></div>
              <div className="tg-field"><label>Expected Answers</label><textarea className="tg-textarea" value={draft.assessmentExpectedAnswers??''} onChange={e=>setDraft({...draft,assessmentExpectedAnswers:e.target.value})}/></div>
            </div>
            <div className="tg-field"><label>Homework, Remedial & Extension Activities</label><textarea className="tg-textarea" value={draft.homeworkRemedialExtension??draft.homework} onChange={e=>setDraft({...draft,homework:e.target.value,homeworkRemedialExtension:e.target.value})}/></div>
            <div className="tg-field"><label>Teacher self-evaluation</label><textarea className="tg-textarea" value={draft.teacherSelfEvaluation??''} onChange={e=>setDraft({...draft,teacherSelfEvaluation:e.target.value})}/></div>
            {plans.some(p=>p.id===draft.id)&&<div className="tg-row-between" style={{paddingTop:10,borderTop:'1px solid #f1f5f9'}}><span className="tg-meta">Status: {draft.status==='ready'?'Ready':'Draft'}</span><button type="button" className="tg-btn tg-btn-danger" disabled={busy} onClick={()=>void deletePlan()}><Trash2 size={14}/> Delete</button></div>}
          </section>
        ) : (
          <article className="tg-print-sheet">
            <h2>Lesson Plan</h2>
            <div className="tg-print-section"><strong>School:</strong> {draft.schoolName||'—'}　<strong>Teacher:</strong> {draft.teacherName||'—'}</div>
            <div className="tg-print-section">{draft.term} · {draft.date} · {draft.subject} · {draft.classLevel} · Unit {draft.unitNo||'—'} · Lesson {draft.lessonNo||'—'} · {draft.durationMinutes} min · {draft.classSize||'—'}</div>
            <div className="tg-print-section"><h3>Special Educational Needs</h3><p>{(draft.senSummary??[]).map(x=>x.category+': '+x.count).join(' · ')||'—'}</p><p>{draft.senNote||'—'}</p></div>
            <div className="tg-print-section"><h3>Unit title</h3><p>{draft.unitTitle||draft.unit||'—'}</p></div>
            <div className="tg-print-section"><h3>Key Unit Competence</h3><p>{draft.keyUnitCompetence||'—'}</p></div>
            <div className="tg-print-section"><h3>Title of the lesson</h3><p>{draft.title}</p></div>
            <div className="tg-print-section"><h3>Instructional Objective</h3><p>{draft.instructionalObjective||(draft.objectives||[]).join('; ')||'—'}</p></div>
            <div className="tg-print-section"><h3>Plan for this Class</h3><p>{draft.planLocation||'Indoor (Classroom)'}</p></div>
            <div className="tg-print-section"><h3>Learning Materials & References</h3><p>{[...(draft.materials||[]),draft.references||''].filter(Boolean).join('\n')||'—'}</p></div>
            {(['Introduction','Development','Conclusion'] as const).map((phase,index)=><div className="tg-print-section" key={phase}><h3>{phase}</h3>{(draft.steps??[]).filter(s=>s.phase===phase).length>0?(draft.steps??[]).filter(s=>s.phase===phase).map(step=><div key={step.id}><p><strong>{step.label||phase} ({step.timingMinutes} min)</strong></p><p><strong>Teacher:</strong> {step.teacherActivities||step.activityDescription||'—'}</p><p><strong>Learners:</strong> {step.learnerActivities||'—'}</p><p><strong>Competences / cross-cutting issues:</strong> {step.genericCompetences||'—'}</p></div>):<p><strong>Teacher:</strong> {[draft.introduction,draft.development,draft.conclusion][index]||'—'}</p>}</div>)}
            <div className="tg-print-section"><h3>Assessment / Evaluation Questions</h3><p>{draft.assessment||'—'}</p><strong>Expected Answers</strong><p>{draft.assessmentExpectedAnswers||'—'}</p></div>
            <div className="tg-print-section"><h3>Homework, Remedial & Extension Activities</h3><p>{draft.homeworkRemedialExtension||draft.homework||'—'}</p></div>
            <div className="tg-print-section"><h3>Teacher self-evaluation</h3><p>{draft.teacherSelfEvaluation||'—'}</p></div>
            <div className="tg-print-section">Teacher's Name & Signature: ____________________　 Headteacher / DOS Stamp & Signature: ____________________</div>
          </article>
        )}
        <div className="tg-form-actions-footer tg-no-print">
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={handleNew}><Plus size={15} /> New blank</button>
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={loadSamplePlan}>Load sample</button>
          <button type="button" className="tg-btn tg-btn-outline" onClick={exportPlanJson}>Export JSON</button>
          <button type="button" className="tg-btn tg-btn-outline" onClick={exportPlanWord}>Export Word</button>

          <button type="button" className="tg-btn tg-btn-outline" onClick={() => window.print()}>
            <Printer size={15} /> Print
          </button>
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={() => void savePlan('draft')}>
            <Save size={15} /> Save
          </button>
          <button type="button" className="tg-btn tg-btn-accent" disabled={busy} onClick={() => void savePlan('ready')}>
            <CheckCircle2 size={15} /> Mark Ready
          </button>
        </div>
        </>}
      </div>
    </div>
  );
}
