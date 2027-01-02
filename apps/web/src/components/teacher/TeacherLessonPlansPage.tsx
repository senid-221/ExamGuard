import { useEffect, useState } from 'react';
// Saved-plan actions are delegated to the isolated Tegura-compatible workspace component.
// All actions use the existing ExamGuard teacher workspace persistence contract.
// No standalone Tegura identity, storage or backend services are introduced.
import { MaterialsView } from './lesson-plans/MaterialsView';
import { SavedPlansView } from './lesson-plans/SavedPlansView';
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
  const [aiLanguage, setAiLanguage] = useState<'English' | 'Kinyarwanda' | 'French' | 'Kiswahili'>('English');
  const [aiFocus, setAiFocus] = useState('');
  const { confirm, notify } = useTeacherFeedback();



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

  // The workspace can mount before the asynchronous resource request returns.
  // Select the first saved plan once it arrives, without replacing an active
  // draft or a teacher's current selection on later resource updates.
  useEffect(() => {
    if (!selectedId && plans.length > 0) {
      selectPlan(plans[0]);
    }
  }, [plans, selectedId]);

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
      const requiredPhases = ['Introduction', 'Development', 'Conclusion'] as const;
      const steps = draft.steps ?? [];
      const missingPhases = requiredPhases.filter(phase => !steps.some(step => step.phase === phase));
      const incompleteRows = steps.flatMap(step => {
        const missing = [
          !step.teacherActivities?.trim() && !step.activityDescription?.trim() ? "Teacher's activities" : '',
          !step.learnerActivities?.trim() ? "Learner's activities" : '',
          !step.genericCompetences?.trim() ? 'Generic competences / cross-cutting issues' : ''
        ].filter(Boolean);
        return missing.length ? [`${step.label || step.phase}: ${missing.join(', ')}`] : [];
      });
      if (steps.length === 0 || missingPhases.length > 0 || incompleteRows.length > 0) {
        const details = [
          ...missingPhases.map(phase => `Add a ${phase} activity row.`),
          ...incompleteRows
        ];
        const message = details.length
          ? `Complete the REB activity matrix before marking this plan ready: ${details.join(' · ')}`
          : 'Add Introduction, Development and Conclusion activity rows before marking this plan ready.';
        setFeedback({ kind: 'error', text: message });
        notify('Complete all teacher activities, learner activities and generic competences before marking the plan ready.', 'warning');
        return;
      }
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

  const deletePlan = async (target: LessonPlan = draft) => {
    const ok = await confirm({
      title: `Do you want to delete "${target.title || 'this lesson plan'}"?`,
      message: 'This action cannot be undone.',
      confirmLabel: 'Yes, delete',
      tone: 'danger'
    });
    if (!ok) return;
    const deletedTitle = target.title || 'Lesson plan';
    const nextList = plans.filter((p) => p.id !== target.id);
    setBusy(true);
    try {
      await onSavePlans(nextList);
      if (target.id === selectedId && nextList[0]) selectPlan(nextList[0]);
      else if (target.id === selectedId) {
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

  const exportPlanWord = (plan: LessonPlan = draft) => {
    const esc = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch] || ch));
    const cell = (label: string, value: unknown) => '<tr><th>' + esc(label) + '</th><td>' + (esc(value) || '—') + '</td></tr>';
    const paragraph = (value: unknown) => esc(value).replace(/\r?\n/g, '<br/>') || '—';
    const sen = (plan.senSummary ?? []).map(item => esc(item.category) + ': ' + esc(item.count)).join(' · ') || '—';
    const steps = (plan.steps ?? []).map(step =>
      '<tr><th>' + esc(step.phase + ' · ' + step.label) + '<br/>' + esc(step.timingMinutes) + ' min</th>' +
      '<td>' + paragraph(step.teacherActivities || step.activityDescription) + '</td>' +
      '<td>' + paragraph(step.learnerActivities) + '</td>' +
      '<td>' + paragraph(step.genericCompetences) + '</td></tr>'
    ).join('');
    const fallbackSteps = [
      ['Introduction', plan.introduction],
      ['Development', plan.development],
      ['Conclusion', plan.conclusion]
    ].map(([label, value]) => '<tr><th>' + esc(label) + '</th><td>' + paragraph(value) + '</td><td>—</td><td>—</td></tr>').join('');
    const interactive = plan.interactiveMaterials;
    const materialRows = (items: string) => items || '<tr><td colspan="3">—</td></tr>';
    const interactiveSection = interactive ? (
      '<h2>Interactive Teaching and Learning Materials</h2>' +
      '<h3>Flashcards</h3><table><tr><th>Front</th><th>Back</th><th>Hint</th></tr>' +
      materialRows(interactive.flashcards.map(card => '<tr><td>' + paragraph(card.front) + '</td><td>' + paragraph(card.back) + '</td><td>' + paragraph(card.hint) + '</td></tr>').join('')) + '</table>' +
      '<h3>Lesson Quiz</h3><table><tr><th>Question</th><th>Options</th><th>Answer / Explanation</th></tr>' +
      materialRows(interactive.quiz.map(question => '<tr><td>' + paragraph(question.question) + '</td><td>' + paragraph(question.options.map((option, index) => (index + 1) + '. ' + option).join('\n')) + '</td><td>' + paragraph(question.options[question.correctIndex] || '—') + '<br/>' + paragraph(question.explanation) + '</td></tr>').join('')) + '</table>' +
      '<h3>Concept Map</h3><table><tr><th>Concept</th><th>Summary</th><th>Example</th></tr>' +
      materialRows(interactive.conceptNodes.map(node => '<tr><td>' + paragraph(node.label) + '</td><td>' + paragraph(node.summary) + '</td><td>' + paragraph(node.example) + '</td></tr>').join('')) + '</table>' +
      '<h3>Group Tasks</h3><table><tr><th>Group / Role</th><th>Task</th><th>Time / Deliverable</th></tr>' +
      materialRows(interactive.groupTasks.map(task => '<tr><td>' + paragraph(task.groupName + ' · ' + task.role) + '</td><td>' + paragraph(task.prompt) + '</td><td>' + paragraph(task.minutes + ' min · ' + task.deliverable) + '</td></tr>').join('')) + '</table>' +
      '<h3>Board Summary</h3><p><strong>' + paragraph(interactive.boardSummary.heading) + '</strong></p><ul>' +
      interactive.boardSummary.keyPoints.map(point => '<li>' + paragraph(point) + '</li>').join('') +
      '</ul><p><strong>Formula / Rule:</strong> ' + paragraph(interactive.boardSummary.formulaOrRule) + '</p><p><strong>Homework:</strong> ' + paragraph(interactive.boardSummary.homework) + '</p>' +
      '<h3>Exit Ticket</h3><table><tr><th>Type</th><th>Prompt</th><th>Sample Answer</th></tr>' +
      materialRows(interactive.exitTicket.map(ticket => '<tr><td>' + paragraph(ticket.type) + '</td><td>' + paragraph(ticket.prompt) + '</td><td>' + paragraph(ticket.sampleAnswer) + '</td></tr>').join('')) + '</table>'
    ) : '';
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(plan.title) + '</title>' +
      '<style>body{font-family:Arial,sans-serif;color:#172033;font-size:10pt}h1{text-align:center;color:#102B63}h2{background:#eaf4fb;color:#102B63;padding:6px;font-size:12pt}table{width:100%;border-collapse:collapse;margin:8px 0 14px}th,td{border:1px solid #64748b;padding:6px;vertical-align:top}th{background:#f1f5f9;text-align:left}.activity th:first-child{width:15%}.activity td{width:28%}.muted{color:#475569}</style></head><body>' +
      '<h1>LESSON PLAN</h1>' +
      '<table>' + cell('School Name', plan.schoolName) + cell("Teacher's Name", plan.teacherName) +
      cell('Province / District', [plan.schoolProvince, plan.schoolDistrict].filter(Boolean).join(' / ')) +
      cell('Term', plan.term) + cell('Date', plan.date) + cell('Subject', plan.subject) + cell('Class', plan.classLevel) +
      cell('Unit No.', plan.unitNo) + cell('Lesson No.', plan.lessonNo) + cell('Duration', plan.durationMinutes + ' minutes') +
      cell('Class size', plan.classSize) + cell('Special Educational Needs — learners', sen) +
      cell('SEN accommodations', plan.senNote || plan.inclusionNotes) + cell('Unit title', plan.unitTitle || plan.unit) +
      cell('Key Unit Competence', plan.keyUnitCompetence) + cell('Title of the lesson', plan.title) +
      cell('Instructional Objective', plan.instructionalObjective || (plan.objectives || []).filter(Boolean).join('\n')) +
      cell('Plan for this Class (location)', plan.planLocation || 'Indoor (Classroom)') +
      cell('Learning Materials (for all learners)', plan.learningMaterials?.trim() || (plan.materials || []).join('\n')) +
      cell('References', plan.references) + '</table>' +
      '<h2>Teaching and Learning Activities</h2><table class="activity"><tr><th>Timing / Step</th><th>Teacher\'s Activities</th><th>Learner\'s Activities</th><th>Generic Competences and Cross-cutting Issues</th></tr>' +
      (steps || fallbackSteps) + '</table>' +
      '<h2>Assessment / Evaluation</h2><table>' + cell('Questions', plan.assessment) + cell('Expected Answers', plan.assessmentExpectedAnswers) + '</table>' +
      '<h2>Homework, Remedial & Extension Activities</h2><p>' + paragraph(plan.homeworkRemedialExtension || plan.homework) + '</p>' +
      '<h2>Teacher Self-evaluation</h2><p>' + paragraph(plan.teacherSelfEvaluation) + '</p>' +
      '<table><tr><td>Teacher\'s Name & Signature: ______________________________</td><td>Headteacher / DOS Stamp & Signature: ______________________________</td></tr></table>' +
      interactiveSection + '<p class="muted">Generated in ExamGuard · REB lesson preparation format</p></body></html>';
    const blob = new Blob([html], {type:'application/msword;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (plan.title || 'lesson-plan').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.doc';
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
      const aiSteps = Array.isArray(p.steps) ? p.steps.filter((step: any) =>
        step && ['Introduction', 'Development', 'Conclusion'].includes(step.phase) &&
        Number.isFinite(Number(step.timingMinutes)) && Number(step.timingMinutes) > 0
      ) : [];
      const requiredPhases = ['Introduction', 'Development', 'Conclusion'];
      const aiMatrixIssues = [
        ...requiredPhases.filter(phase => !aiSteps.some((step: any) => step.phase === phase)).map(phase => `Missing ${phase} activity row.`),
        ...aiSteps.flatMap((step: any) => {
          const missing = [
            !String(step.teacherActivities || step.activityDescription || '').trim() ? "Teacher's activities" : '',
            !String(step.learnerActivities || '').trim() ? "Learner's activities" : '',
            !String(step.genericCompetences || '').trim() ? 'Generic competences / cross-cutting issues' : ''
          ].filter(Boolean);
          return missing.length ? [`${String(step.label || step.phase)}: ${missing.join(', ')}.`] : [];
        }),
        ...(aiSteps.length && aiSteps.reduce((total: number, step: any) => total + Math.round(Number(step.timingMinutes)), 0) !== draft.durationMinutes
          ? [`Activity timings must total ${draft.durationMinutes} minutes.`] : []),
        ...(!aiSteps.length ? ['AI did not return a usable REB activity matrix.'] : [])
      ];
      setDraft({
        ...draft,
        title: String(p.title || draft.title),
        objectives: Array.isArray(p.objectives) ? p.objectives.map(String) : draft.objectives,
        materials: Array.isArray(p.materials) ? p.materials.map(String) : draft.materials,
        introduction: String(p.introduction ?? draft.introduction),
        development: String(p.development ?? draft.development),
        conclusion: String(p.conclusion ?? draft.conclusion),
        assessment: String(p.assessment ?? draft.assessment),
        homework: String(p.homework ?? draft.homework),
        inclusionNotes: String(p.inclusionNotes ?? draft.inclusionNotes),
        steps: (() => {
          const current = draft.steps ?? [];
          const validPhases = ['Introduction', 'Development', 'Conclusion'] as const;
          const generated = Array.isArray(p.steps) ? p.steps.filter((step: any) =>
            step && validPhases.includes(step.phase) &&
            Number.isFinite(Number(step.timingMinutes)) && Number(step.timingMinutes) > 0
          ) : [];
          if (generated.length) {
            return generated.map((step: any) => ({
              id: makeId('step'),
              phase: step.phase,
              label: String(step.label || step.phase),
              timingMinutes: Math.max(1, Math.round(Number(step.timingMinutes))),
              activityDescription: String(step.activityDescription || ''),
              teacherActivities: String(step.teacherActivities || ''),
              learnerActivities: String(step.learnerActivities || ''),
              genericCompetences: String(step.genericCompetences || '')
            }));
          }
          const phaseText = { Introduction: String(p.introduction || ''), Development: String(p.development || ''), Conclusion: String(p.conclusion || '') };
          const introMinutes = Math.max(1, Math.round(draft.durationMinutes * 0.15));
          const developmentMinutes = Math.max(1, Math.round(draft.durationMinutes * 0.7));
          const conclusionMinutes = Math.max(1, draft.durationMinutes - introMinutes - developmentMinutes);
          const phaseMinutes = { Introduction: introMinutes, Development: developmentMinutes, Conclusion: conclusionMinutes };
          return validPhases.flatMap((phase) => {
            const existing = current.filter((step) => step.phase === phase);
            const description = phaseText[phase];
            if (existing.length) {
              return existing.map((step, index) => index === 0
                ? { ...step, activityDescription: description || step.activityDescription, teacherActivities: description || step.teacherActivities }
                : step);
            }
            return [{
              id: makeId('step'), phase, label: phase, timingMinutes: phaseMinutes[phase],
              activityDescription: description, teacherActivities: description,
              learnerActivities: '', genericCompetences: ''
            }];
          });
        })()
      });
      if (aiMatrixIssues.length) {
        const message = `AI draft needs completion before it can be marked Ready: ${aiMatrixIssues.join(' ')}`;
        setFeedback({ kind: 'error', text: message });
        notify('AI draft created, but the REB activity matrix is incomplete.', 'warning');
      } else {
        setFeedback({ kind: 'success', text: 'Lesson plan drafted with a complete REB activity matrix.' });
        notify('Lesson plan drafted with a complete REB activity matrix', 'success');
      }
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
      <SavedPlansView
        plans={plans}
        activePlanId={selectedId}
        busy={busy}
        onNew={handleNew}
        onOpen={selectPlan}
        onDuplicate={(plan) => void duplicatePlan(plan)}
        onExportWord={(plan) => exportPlanWord(plan)}
        onExportPdf={(plan) => {
          selectPlan(plan);
          setView('print');
          window.setTimeout(() => window.print(), 250);
        }}
        onDelete={(plan) => void deletePlan(plan)}
      />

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
          <MaterialsView plan={draft} busy={busy} onSavePlan={() => void savePlan()} onSave={(materials) => setDraft(current => ({ ...current, interactiveMaterials: materials, updatedAt: new Date().toISOString() }))} onNotify={(message, tone) => notify(message, tone === "error" ? "error" : "success")} />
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
              <div className="tg-row-between"><button type="button" className="tg-btn tg-btn-outline" onClick={()=>{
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
            <table className="tg-reb-print-table">
              <tbody>
                <tr><th colSpan={4}>School Name: {draft.schoolName || '—'}</th><th colSpan={4}>Teacher's Name: {draft.teacherName || '—'}</th></tr>
                <tr>{['Term','Date','Subject','Class','Unit No.','Lesson No.','Duration','Class size'].map(label=><th key={label}>{label}</th>)}</tr>
                <tr><td>{draft.term || '—'}</td><td>{draft.date || '—'}</td><td>{draft.subject || '—'}</td><td>{draft.classLevel || '—'}</td><td>{draft.unitNo || '—'}</td><td>{draft.lessonNo || '—'}</td><td>{draft.durationMinutes} min</td><td>{draft.classSize || '—'}</td></tr>
                <tr><th colSpan={2}>Type of Special Educational Needs to be catered for and number of learners in each category</th><td colSpan={6}>{(draft.senSummary ?? []).map(x=>x.category+': '+x.count).join(' · ') || '—'}{draft.senNote || draft.inclusionNotes ? <p>{draft.senNote || draft.inclusionNotes}</p> : null}</td></tr>
                {[
                  ['Unit title',draft.unitTitle || draft.unit],
                  ['Key Unit Competence',draft.keyUnitCompetence],
                  ['Title of the lesson',draft.title],
                  ['Instructional Objective',draft.instructionalObjective || (draft.objectives || []).filter(Boolean).join('\n')],
                  ['Plan for this Class (location: in / outside)',draft.planLocation || 'Indoor (Classroom)'],
                  ['Learning Materials (for all learners) & References',[draft.learningMaterials?.trim() || (draft.materials || []).join('\n'),draft.references].filter(Boolean).join('\n')]
                ].map(([label,value])=><tr key={label}><th colSpan={2}>{label}</th><td colSpan={6} className="tg-reb-pre-wrap">{value || '—'}</td></tr>)}
              </tbody>
            </table>
            <table className="tg-reb-print-table tg-reb-activity-table">
              <thead><tr><th rowSpan={2}>Timing for each step</th><th colSpan={2}>Description of teaching and learning activity</th><th rowSpan={2}>Generic competences and cross-cutting issues to be addressed + a short explanation</th></tr><tr><th>Teacher's activities</th><th>Learner's activities</th></tr></thead>
              <tbody>
                {(['Introduction','Development','Conclusion'] as const).flatMap((phase,index)=>{
                  const phaseSteps=(draft.steps??[]).filter(step=>step.phase===phase);
                  return phaseSteps.length ? phaseSteps.map(step=><tr key={step.id}><th>{step.label || phase}<br/>({step.timingMinutes} min)</th><td className="tg-reb-pre-wrap">{step.teacherActivities || step.activityDescription || '—'}</td><td className="tg-reb-pre-wrap">{step.learnerActivities || '—'}</td><td className="tg-reb-pre-wrap">{step.genericCompetences || '—'}</td></tr>) : [<tr key={'fallback-'+phase}><th>{phase === 'Development' ? 'Development of the Lesson' : phase}<br/>({index===0?5:index===1?25:10} min)</th><td className="tg-reb-pre-wrap">{[draft.introduction,draft.development,draft.conclusion][index] || '—'}</td><td>—</td><td>—</td></tr>];
                })}
              </tbody>
            </table>
            <table className="tg-reb-print-table"><tbody>
              <tr><th>Assessment / Evaluation Questions</th><th>Expected Answers</th></tr>
              <tr><td className="tg-reb-pre-wrap">{draft.assessment || '—'}</td><td className="tg-reb-pre-wrap">{draft.assessmentExpectedAnswers || '—'}</td></tr>
              <tr><th colSpan={2}>Homework, Remedial & Extension Activities</th></tr>
              <tr><td colSpan={2} className="tg-reb-pre-wrap">{draft.homeworkRemedialExtension || draft.homework || '—'}</td></tr>
              <tr><th colSpan={2}>Teacher self-evaluation</th></tr>
              <tr><td colSpan={2} className="tg-reb-pre-wrap">{draft.teacherSelfEvaluation || '—'}</td></tr>
              <tr><td>Teacher's Name & Signature: ______________________________</td><td>Headteacher / DOS Stamp & Signature: ______________________________</td></tr>
            </tbody></table>
            {draft.interactiveMaterials && (
              <section className="tg-reb-print-materials">
                <h2>Interactive Teaching and Learning Materials</h2>
                <h3>Flashcards</h3>
                <table className="tg-reb-print-table"><thead><tr><th>Front</th><th>Back</th><th>Hint</th></tr></thead><tbody>
                  {draft.interactiveMaterials.flashcards.length ? draft.interactiveMaterials.flashcards.map(card => <tr key={card.id}><td className="tg-reb-pre-wrap">{card.front || '—'}</td><td className="tg-reb-pre-wrap">{card.back || '—'}</td><td className="tg-reb-pre-wrap">{card.hint || '—'}</td></tr>) : <tr><td colSpan={3}>—</td></tr>}
                </tbody></table>
                <h3>Lesson Quiz</h3>
                <table className="tg-reb-print-table"><thead><tr><th>Question</th><th>Options</th><th>Answer / Explanation</th></tr></thead><tbody>
                  {draft.interactiveMaterials.quiz.length ? draft.interactiveMaterials.quiz.map(question => <tr key={question.id}><td className="tg-reb-pre-wrap">{question.question || '—'}</td><td className="tg-reb-pre-wrap">{question.options.map((option,index)=>`${index+1}. ${option}`).join('\n') || '—'}</td><td className="tg-reb-pre-wrap">{question.options[question.correctIndex] || '—'}{question.explanation ? `\n${question.explanation}` : ''}</td></tr>) : <tr><td colSpan={3}>—</td></tr>}
                </tbody></table>
                <h3>Concept Map</h3>
                <table className="tg-reb-print-table"><thead><tr><th>Concept</th><th>Summary</th><th>Example</th></tr></thead><tbody>
                  {draft.interactiveMaterials.conceptNodes.length ? draft.interactiveMaterials.conceptNodes.map(node => <tr key={node.id}><td>{node.label || '—'}</td><td className="tg-reb-pre-wrap">{node.summary || '—'}</td><td className="tg-reb-pre-wrap">{node.example || '—'}</td></tr>) : <tr><td colSpan={3}>—</td></tr>}
                </tbody></table>
                <h3>Group Tasks</h3>
                <table className="tg-reb-print-table"><thead><tr><th>Group / Role</th><th>Task</th><th>Time / Deliverable</th></tr></thead><tbody>
                  {draft.interactiveMaterials.groupTasks.length ? draft.interactiveMaterials.groupTasks.map(task => <tr key={task.id}><td>{task.groupName || '—'} · {task.role || '—'}</td><td className="tg-reb-pre-wrap">{task.prompt || '—'}</td><td className="tg-reb-pre-wrap">{task.minutes} min · {task.deliverable || '—'}</td></tr>) : <tr><td colSpan={3}>—</td></tr>}
                </tbody></table>
                <h3>Board Summary</h3>
                <table className="tg-reb-print-table"><tbody>
                  <tr><th>Heading</th><td>{draft.interactiveMaterials.boardSummary.heading || '—'}</td></tr>
                  <tr><th>Key Points</th><td className="tg-reb-pre-wrap">{draft.interactiveMaterials.boardSummary.keyPoints.join('\n') || '—'}</td></tr>
                  <tr><th>Formula / Rule</th><td className="tg-reb-pre-wrap">{draft.interactiveMaterials.boardSummary.formulaOrRule || '—'}</td></tr>
                  <tr><th>Homework</th><td className="tg-reb-pre-wrap">{draft.interactiveMaterials.boardSummary.homework || '—'}</td></tr>
                </tbody></table>
                <h3>Exit Ticket</h3>
                <table className="tg-reb-print-table"><thead><tr><th>Type</th><th>Prompt</th><th>Sample Answer</th></tr></thead><tbody>
                  {draft.interactiveMaterials.exitTicket.length ? draft.interactiveMaterials.exitTicket.map(ticket => <tr key={ticket.id}><td>{ticket.type}</td><td className="tg-reb-pre-wrap">{ticket.prompt || '—'}</td><td className="tg-reb-pre-wrap">{ticket.sampleAnswer || '—'}</td></tr>) : <tr><td colSpan={3}>—</td></tr>}
                </tbody></table>
              </section>
            )}
          </article>
        )}
        <div className="tg-form-actions-footer tg-no-print">
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={handleNew}><Plus size={15} /> New blank</button>
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={loadSamplePlan}>Load sample</button>
          <button type="button" className="tg-btn tg-btn-outline" onClick={exportPlanJson}>Export JSON</button>
          <button type="button" className="tg-btn tg-btn-outline" onClick={() => exportPlanWord()}>Export Word</button>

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
