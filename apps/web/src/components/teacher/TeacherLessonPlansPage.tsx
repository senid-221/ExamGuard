import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { BookOpen, CheckCircle2, ClipboardList, Download, FileText, Plus, Printer, Save, Sparkles, Trash2 } from 'lucide-react';
import type { LessonPlan, LessonPlanMaterials } from '../../teacher/types';
import { makeId } from '../../teacher/utils';
import { studioPostJson } from '../../teacher/studioFetch';
import { MaterialsView } from './lesson-plans/MaterialsView';
import { SavedPlansView } from './lesson-plans/SavedPlansView';
import { useTeacherFeedback } from './TeacherFeedbackContext';
import { ClassLevelSelect } from './CurriculumSelects';
import { getSubjectGroupsForClass } from '../../teacher/curriculum';
import { loadTeguraProfile, loadTeguraSubjects, TeguraProfileSubjects, type TeguraCustomSubject } from './lesson-plans/TeguraProfileSubjects';

type PageTab = 'plan' | 'materials' | 'saved' | 'profile';
type Step = NonNullable<LessonPlan['steps']>[number];

function blankPlan(): LessonPlan {
  return {
    id: makeId('plan'), title: 'New Lesson Plan', subject: '', classLevel: 'S1',
    unit: '', topic: '', term: 'Term 1', date: new Date().toISOString().slice(0,10),
    durationMinutes: 40, objectives: [''], materials: [''], introduction: '',
    development: '', conclusion: '', assessment: '', homework: '', inclusionNotes: '',
    status: 'draft', updatedAt: new Date().toISOString(),
    schoolName: '', teacherName: '', schoolDistrict: '', schoolProvince: '',
    unitNo: '', lessonNo: '', classSize: '', senSummary: [
      {category:'Visual',count:0},{category:'Hearing',count:0},{category:'Physical',count:0},
      {category:'Intellectual',count:0},{category:'Speech / Language',count:0},{category:'Gifted',count:0}
    ],
    senNote: '', keyUnitCompetence: '', instructionalObjective: '', planLocation: '',
    learningMaterials: '', references: '', teacherSelfEvaluation: '',
    steps: [
      {id:makeId('step'),phase:'Introduction',label:'Introduction',timingMinutes:5,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''},
      {id:makeId('step'),phase:'Development',label:'Development',timingMinutes:25,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''},
      {id:makeId('step'),phase:'Conclusion',label:'Conclusion',timingMinutes:10,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''}
    ]
  };
}

function Field({label,value,onChange,placeholder,multiline=false}:{label:string;value:string|number;onChange:(value:string)=>void;placeholder?:string;multiline?:boolean}) {
  return <label className="tg-field"><span className="tg-label">{label}</span>{multiline
    ? <textarea className="tg-textarea" value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)} />
    : <input className="tg-input" value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)} />}</label>;
}

function comparablePlan(plan: LessonPlan) {
  const { updatedAt: _updatedAt, ...content } = plan;
  return content;
}

function safeText(value: unknown) {
  const replacements: Record<string,string> = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  return String(value ?? '').replace(/[&<>"']/g, ch => replacements[ch] || ch);
}

export function TeacherLessonPlansPage({accessToken,plans,onSavePlans,onOpenBookLibrary}:{accessToken:string;plans:LessonPlan[];onSavePlans:(next:LessonPlan[])=>Promise<void>;onOpenBookLibrary:()=>void}) {
  const [selectedId,setSelectedId]=useState(plans[0]?.id ?? '');
  const [customSubjects,setCustomSubjects]=useState<TeguraCustomSubject[]>(()=>loadTeguraSubjects());
  const handleSubjectsChange=useCallback((items:TeguraCustomSubject[])=>setCustomSubjects(items),[]);
  const [draft,setDraft]=useState<LessonPlan>(()=>plans[0] ?? blankPlan());
  // Keep the last clean version so every editable field is protected, including metadata and SEN counts.
  const cleanDraftRef=useRef(draft);
  const [tab,setTab]=useState<PageTab>('plan');
  const [busy,setBusy]=useState(false);
  const [aiLanguage,setAiLanguage]=useState('English');
  const [aiNotes,setAiNotes]=useState('');
  const {confirm,notify}=useTeacherFeedback();

  useEffect(()=>{if(!selectedId && plans.length){setSelectedId(plans[0].id);setDraft(plans[0]);}},[plans,selectedId]);

  const update=<K extends keyof LessonPlan>(key:K,value:LessonPlan[K])=>setDraft(current=>({...current,[key]:value,updatedAt:new Date().toISOString()}));
  const updateStep=(id:string,patch:Partial<Step>)=>update('steps',(draft.steps??[]).map(step=>step.id===id?{...step,...patch}:step));
  const totalMinutes=(draft.steps??[]).reduce((sum,step)=>sum+(Number(step.timingMinutes)||0),0);

  const savePlan=async(status?:'draft'|'ready')=>{
    if(!draft.subject.trim()||!draft.classLevel.trim()||!draft.topic.trim()){
      notify('Fill in Subject, Class and Lesson Title before saving.','warning');return;
    }
    if(status==='ready'){
      const steps=draft.steps??[];
      const phases=['Introduction','Development','Conclusion'] as const;
      const missing=phases.filter(phase=>!steps.some(step=>step.phase===phase));
      const incomplete=steps.filter(step=>!step.teacherActivities.trim()||!step.learnerActivities.trim()||!step.genericCompetences.trim());
      if(missing.length||incomplete.length||steps.length===0||totalMinutes!==draft.durationMinutes){
        notify('Complete all three REB phases, teacher and learner activities, generic competences, and match the lesson duration exactly before marking Ready.','warning');return;
      }
      const ok=await confirm({title:'Mark this lesson plan Ready?',message:'The completed REB lesson plan will be saved with Ready status.',confirmLabel:'Mark Ready'});
      if(!ok)return;
    }
    const next={...draft,status:status??draft.status,updatedAt:new Date().toISOString()};
    const list=plans.some(item=>item.id===next.id)?plans.map(item=>item.id===next.id?next:item):[next,...plans];
    setBusy(true);
    try{await onSavePlans(list);cleanDraftRef.current=next;setDraft(next);setSelectedId(next.id);notify(status==='ready'?'Lesson plan marked Ready.':'Lesson plan saved successfully.');}
    catch(error){notify(error instanceof Error?error.message:'Could not save the lesson plan.','error');}
    finally{setBusy(false);}
  };

  const hasUnsavedDraftChanges=()=>JSON.stringify(comparablePlan(draft))!==JSON.stringify(comparablePlan(cleanDraftRef.current));
  const confirmDiscardIfNeeded=async()=>{
    if(!hasUnsavedDraftChanges())return true;
    return confirm({title:'Discard unsaved lesson changes?',message:'The current lesson plan has changes that have not been saved. Save it before replacing this lesson, or discard those changes?',confirmLabel:'Discard changes',cancelLabel:'Keep editing',tone:'danger'});
  };
  const newPlan=async()=>{
    if(!await confirmDiscardIfNeeded())return;
    const next=blankPlan();
    const profile=loadTeguraProfile();
    next.schoolName=profile.schoolName;next.teacherName=profile.fullName;next.schoolProvince=profile.schoolProvince;next.schoolDistrict=profile.schoolDistrict;next.classLevel=profile.defaultClass;next.term=profile.defaultTerm;
    cleanDraftRef.current=next;setDraft(next);setSelectedId(next.id);setTab('plan');
  };
  const openPlan=async(plan:LessonPlan,skipDiscardCheck=false)=>{
    if(!skipDiscardCheck&&!await confirmDiscardIfNeeded())return;
    cleanDraftRef.current=plan;setDraft(plan);setSelectedId(plan.id);setTab('plan');
  };
  const duplicatePlan=async(plan:LessonPlan)=>{
    const copy={...plan,id:makeId('plan'),title:(plan.title||plan.topic||'Lesson Plan')+' (Copy)',status:'draft' as const,updatedAt:new Date().toISOString()};
    setBusy(true);try{await onSavePlans([copy,...plans]);await openPlan(copy);notify('Lesson plan duplicated.');}catch(error){notify(error instanceof Error?error.message:'Could not duplicate plan.','error');}finally{setBusy(false);}
  };
  const deletePlan=async(plan:LessonPlan)=>{
    const ok=await confirm({title:'Delete this lesson plan?',message:'This cannot be undone.',confirmLabel:'Delete',tone:'danger'});
    if(!ok)return;
    const next=plans.filter(item=>item.id!==plan.id);setBusy(true);
    try{await onSavePlans(next);if(plan.id===selectedId){if(next[0])await openPlan(next[0],true);else{const fresh=blankPlan();cleanDraftRef.current=fresh;setDraft(fresh);setSelectedId(fresh.id);}}notify('Lesson plan deleted.');}
    catch(error){notify(error instanceof Error?error.message:'Could not delete plan.','error');}finally{setBusy(false);}
  };

  const generateWithAi=async()=>{
    if(!draft.subject.trim()||!draft.classLevel.trim()||!(draft.topic||draft.title).trim()){notify('Enter Subject, Class and Lesson Topic before using AI.','warning');return;}
    setBusy(true);
    try{
      const result=await studioPostJson<{plan:Record<string,unknown>}>('/api/teacher-studio/generate-lesson-plan',accessToken,{
        subject:draft.subject,classLevel:draft.classLevel,unit:draft.unit||draft.unitTitle||'',topic:draft.topic||draft.title,
        durationMinutes:draft.durationMinutes,term:draft.term,language:aiLanguage,
        notes:[aiNotes,draft.keyUnitCompetence?('Key unit competence: '+draft.keyUnitCompetence):'',draft.senNote?('Learner inclusion: '+draft.senNote):''].filter(Boolean).join('\n').slice(0,1000)
      },'Could not generate a lesson plan.');
      const generated=result.plan??{};
      const rawSteps=Array.isArray(generated.steps)?generated.steps as Array<Record<string,unknown>>:[];
      const steps:Step[]=rawSteps.map((step,index)=>({
        id:makeId('step'),
        phase:step.phase==='Introduction'||step.phase==='Conclusion'?step.phase:'Development',
        label:String(step.label||step.phase||('Activity '+(index+1))),
        timingMinutes:Number(step.timingMinutes)||0,
        activityDescription:String(step.activityDescription||''),
        teacherActivities:String(step.teacherActivities||''),
        learnerActivities:String(step.learnerActivities||''),
        genericCompetences:String(step.genericCompetences||'')
      }));
      setDraft(current=>({...current,title:String(generated.title||current.title),objectives:Array.isArray(generated.objectives)?generated.objectives.map(String):current.objectives,
        materials:Array.isArray(generated.materials)?generated.materials.map(String):current.materials,
        introduction:String(generated.introduction||current.introduction),development:String(generated.development||current.development),
        conclusion:String(generated.conclusion||current.conclusion),assessment:String(generated.assessment||current.assessment),
        assessmentExpectedAnswers:String(generated.assessmentExpectedAnswers||current.assessmentExpectedAnswers||''),
        homework:String(generated.homework||current.homework),
        homeworkRemedialExtension:String(generated.homeworkRemedialExtension||current.homeworkRemedialExtension||''),
        inclusionNotes:String(generated.inclusionNotes||current.inclusionNotes),
        instructionalObjective:Array.isArray(generated.objectives)?generated.objectives.map(String).join('\n'):current.instructionalObjective,
        steps,updatedAt:new Date().toISOString()}));
      notify('AI lesson plan generated. Review the activities and timings before saving.');
    }catch(error){notify(error instanceof Error?error.message:'AI generation failed.','error');}
    finally{setBusy(false);}
  };

  const exportJson=(plan:LessonPlan)=>{
    const blob=new Blob([JSON.stringify(plan,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
    a.download=(plan.title||plan.topic||'lesson-plan').replace(/[^a-z0-9-_]+/gi,'-')+'.json';a.click();URL.revokeObjectURL(url);
  };
  const importJson=async(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];if(!file)return;
    try{
      const parsed=JSON.parse(await file.text()) as Partial<LessonPlan>;
      if(!parsed||typeof parsed!=='object'||typeof parsed.subject!=='string'||typeof parsed.classLevel!=='string'||!(typeof parsed.topic==='string'||typeof parsed.title==='string')) throw new Error('This file is not a valid Tegura lesson plan JSON.');
      if(!await confirmDiscardIfNeeded())return;
      const next:LessonPlan={...blankPlan(),...parsed,id:makeId('plan'),updatedAt:new Date().toISOString(),status:'draft'};
      setDraft(next);setSelectedId(next.id);setTab('plan');notify('Lesson plan imported. Review it and save it to your ExamGuard account.');
    }catch(error){notify(error instanceof Error?error.message:'Could not import this lesson plan.','error');}
    finally{event.target.value='';}
  };
  const loadSamplePlan=async()=>{
    if(!await confirmDiscardIfNeeded())return;
    const next:LessonPlan={...blankPlan(),title:'Factors Affecting Photosynthesis',topic:'Factors Affecting the Rate of Photosynthesis',subject:'Biology and Health Sciences',classLevel:'S2',unit:'Nutrition in Plants (Photosynthesis)',unitTitle:'Nutrition in Plants (Photosynthesis)',unitNo:'4',lessonNo:'2 of 6',durationMinutes:40,classSize:'42',objectives:['Identify light intensity, carbon dioxide concentration and temperature as limiting factors.','Explain how each factor affects the rate of photosynthesis.'],materials:['Potted green plant','Photosynthesis rate graphs','Scenario cards','Learner textbooks'],keyUnitCompetence:'Explain photosynthesis and factors affecting its rate.',steps:[
      {id:makeId('step'),phase:'Introduction',label:'Introduction',timingMinutes:5,activityDescription:'Activate prior knowledge using a real plant.',teacherActivities:'Display a green plant and ask learners why crops grow differently in sunny and shaded areas.',learnerActivities:'Observe the plant, recall photosynthesis and share prior ideas.',genericCompetences:'Communication; environment and sustainability.'},
      {id:makeId('step'),phase:'Development',label:'Discovery and consolidation',timingMinutes:27,activityDescription:'Investigate light, CO2 and temperature using data cards.',teacherActivities:'Organise mixed groups, distribute scenarios and guide learners as they interpret graphs.',learnerActivities:'Discuss scenarios, sketch trends and present findings.',genericCompetences:'Critical thinking; cooperation; problem solving.'},
      {id:makeId('step'),phase:'Conclusion',label:'Summary and evaluation',timingMinutes:8,activityDescription:'Summarise limiting factors and complete an exit check.',teacherActivities:'Review the three factors, ask short assessment questions and assign homework.',learnerActivities:'Answer exit questions and record homework.',genericCompetences:'Lifelong learning; communication.'}
    ],assessment:'Explain two factors that affect the rate of photosynthesis.',homework:'Draw and explain one graph showing how light intensity affects photosynthesis.'};
    setDraft(next);setSelectedId(next.id);setTab('plan');notify('Tegura sample lesson loaded. Save it to keep it in your ExamGuard account.');
  };
  const refineStep=async(step:Step)=>{
    if(!draft.subject.trim()||!(draft.topic||draft.title).trim()){notify('Enter subject and lesson topic first.','warning');return;}
    setBusy(true);
    try{
      const result=await studioPostJson<{plan:Record<string,unknown>}>('/api/teacher-studio/generate-lesson-plan',accessToken,{
        subject:draft.subject,classLevel:draft.classLevel,unit:draft.unit||draft.unitTitle||'',topic:draft.topic||draft.title,
        durationMinutes:draft.durationMinutes,term:draft.term,language:aiLanguage,
        notes:['Refine only this REB activity while preserving its phase and purpose.',`Phase: ${step.phase}`,`Activity label: ${step.label}`,`Current teacher activity: ${step.teacherActivities}`,`Current learner activity: ${step.learnerActivities}`,`Current competence: ${step.genericCompetences}`,aiNotes].filter(Boolean).join('\\n').slice(0,1000)
      },'Could not refine this lesson activity.');
      const candidates=Array.isArray(result.plan?.steps)?result.plan.steps as Array<Record<string,unknown>>:[];
      const match=candidates.find(item=>item.phase===step.phase)??candidates[0];
      if(!match)throw new Error('The AI did not return a refined activity.');
      updateStep(step.id,{activityDescription:String(match.activityDescription||step.activityDescription),teacherActivities:String(match.teacherActivities||step.teacherActivities),learnerActivities:String(match.learnerActivities||step.learnerActivities),genericCompetences:String(match.genericCompetences||step.genericCompetences)});
      notify('Activity refined. Review the changes before saving.');
    }catch(error){notify(error instanceof Error?error.message:'Could not refine this activity.','error');}
    finally{setBusy(false);}
  };
  const exportDetailsHtml=(plan:LessonPlan)=>{
    const sen=(plan.senSummary??[]).filter(item=>item.count>0).map(item=>'<li>'+safeText(item.category)+': '+item.count+'</li>').join('');
    return '<section><h2>Curriculum and lesson details</h2><p><strong>Unit:</strong> '+safeText(plan.unitTitle||plan.unit)+' · <strong>Unit No:</strong> '+safeText(plan.unitNo)+' · <strong>Lesson No:</strong> '+safeText(plan.lessonNo)+'</p><p><strong>Key unit competence:</strong> '+safeText(plan.keyUnitCompetence)+'</p><p><strong>Instructional objective:</strong> '+safeText(plan.instructionalObjective||plan.objectives.join('; '))+'</p><p><strong>Lesson location:</strong> '+safeText(plan.planLocation)+'</p><p><strong>Learning materials:</strong> '+safeText(plan.learningMaterials||plan.materials.join(', '))+'</p><p><strong>References:</strong> '+safeText(plan.references)+'</p>'+(sen?'<p><strong>SEN learner counts</strong></p><ul>'+sen+'</ul>':'')+'<p><strong>Inclusive education / SEN support:</strong> '+safeText(plan.senNote||plan.inclusionNotes)+'</p><p><strong>Assessment / evaluation questions:</strong> '+safeText(plan.assessment)+'</p><p><strong>Expected answers / marking guidance:</strong> '+safeText(plan.assessmentExpectedAnswers)+'</p><p><strong>Homework:</strong> '+safeText(plan.homework)+'</p><p><strong>Remedial and extension activities:</strong> '+safeText(plan.homeworkRemedialExtension)+'</p><p><strong>Teacher self-evaluation:</strong> '+safeText(plan.teacherSelfEvaluation)+'</p></section>';
  };
  const exportWord=(plan:LessonPlan)=>{
    const rows=(plan.steps??[]).map(step=>'<tr><th>'+safeText(step.phase+' · '+step.label)+' ('+step.timingMinutes+' min)</th><td>'+safeText(step.teacherActivities)+'</td><td>'+safeText(step.learnerActivities)+'</td><td>'+safeText(step.genericCompetences)+'</td></tr>').join('');
    const html='<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial;color:#102B63}table{width:100%;border-collapse:collapse}th,td{border:1px solid #9aa8bb;padding:7px;text-align:left;vertical-align:top}h1{color:#102B63}</style></head><body><h1>'+safeText(plan.title||plan.topic)+'</h1><p>'+safeText(plan.schoolName)+' · '+safeText(plan.teacherName)+'</p><p>'+safeText(plan.subject)+' · '+safeText(plan.classLevel)+' · '+safeText(plan.term)+' · '+safeText(plan.date)+' · '+plan.durationMinutes+' min</p>'+exportDetailsHtml(plan)+'<h2>REB Activity Matrix</h2><table><tr><th>Phase</th><th>Teacher activities</th><th>Learner activities</th><th>Competences</th></tr>'+rows+'</table><h2>Assessment / Evaluation Questions</h2><p>'+safeText(plan.assessment)+'</p><h3>Expected Answers / Marking Guidance</h3><p>'+safeText(plan.assessmentExpectedAnswers)+'</p><h2>Homework</h2><p>'+safeText(plan.homework)+'</p><h3>Remedial and Extension Activities</h3><p>'+safeText(plan.homeworkRemedialExtension)+'</p></body></html>';
    const blob=new Blob([html],{type:'application/msword'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=(plan.title||'lesson-plan').replace(/[^a-z0-9-_]+/gi,'-')+'.doc';a.click();URL.revokeObjectURL(url);
  };
  const printPlan=(plan:LessonPlan)=>{
    const rows=(plan.steps??[]).map(step=>'<tr><th>'+safeText(step.phase+' · '+step.label)+'<br>'+step.timingMinutes+' min</th><td>'+safeText(step.teacherActivities)+'</td><td>'+safeText(step.learnerActivities)+'</td><td>'+safeText(step.genericCompetences)+'</td></tr>').join('');
    const w=window.open('','_blank');if(!w){notify('Allow pop-ups to print the lesson plan.','warning');return;}
    w.document.write('<!doctype html><html><head><title>'+safeText(plan.title)+'</title><style>body{font-family:Arial;padding:20px;color:#102B63}table{width:100%;border-collapse:collapse}th,td{border:1px solid #667085;padding:8px;text-align:left;vertical-align:top}h1{text-align:center}</style></head><body><h1>LESSON PLAN</h1><h2>'+safeText(plan.title||plan.topic)+'</h2><p>'+safeText(plan.schoolName)+' · '+safeText(plan.teacherName)+'</p><p>'+safeText(plan.subject)+' · '+safeText(plan.classLevel)+' · '+safeText(plan.term)+' · '+safeText(plan.date)+' · '+plan.durationMinutes+' min</p>'+exportDetailsHtml(plan)+'<table><tr><th>Phase</th><th>Teacher activities</th><th>Learner activities</th><th>Competences</th></tr>'+rows+'</table><h3>Assessment / Evaluation Questions</h3><p>'+safeText(plan.assessment)+'</p><h4>Expected Answers / Marking Guidance</h4><p>'+safeText(plan.assessmentExpectedAnswers)+'</p><h3>Homework</h3><p>'+safeText(plan.homework)+'</p><h4>Remedial and Extension Activities</h4><p>'+safeText(plan.homeworkRemedialExtension)+'</p></body></html>');
    w.document.close();w.focus();w.print();
  };

  const setMaterial=(materials:LessonPlanMaterials)=>setDraft(current=>({...current,interactiveMaterials:materials,updatedAt:new Date().toISOString()}));
  const input=(label:string,key:keyof LessonPlan,placeholder='')=><Field label={label} value={String(draft[key]??'')} placeholder={placeholder} onChange={value=>update(key,value as never)}/>;
  const area=(label:string,key:keyof LessonPlan,placeholder='')=><Field label={label} value={String(draft[key]??'')} placeholder={placeholder} multiline onChange={value=>update(key,value as never)}/>;

  return <div className="tg-content" style={{maxWidth:1440}}>
    <div className="tg-row-between" style={{marginBottom:18}}>
      <div><div className="tg-eyebrow">TEACHER WORKSPACE</div><h1 className="tg-page-title">Lesson Plans</h1><p className="tg-page-subtitle">Prepare, review, save and print REB-aligned lesson plans.</p></div>
      <button type="button" className="tg-btn tg-btn-primary" onClick={newPlan}><Plus size={15}/> New Lesson Plan</button>
    </div>
    <div className="tg-tabs tg-no-print" style={{marginBottom:16}}>
      <button type="button" className={'tg-tab '+(tab==='plan'?'active':'')} onClick={()=>setTab('plan')}><BookOpen size={14}/> Lesson Plan</button>
      <button type="button" className={'tg-tab '+(tab==='materials'?'active':'')} onClick={()=>setTab('materials')}><ClipboardList size={14}/> Teaching Materials</button>
      <button type="button" className={'tg-tab '+(tab==='saved'?'active':'')} onClick={()=>setTab('saved')}><FileText size={14}/> Saved Plans ({plans.length})</button>
      <button type="button" className={'tg-tab '+(tab==='profile'?'active':'')} onClick={()=>setTab('profile')}><BookOpen size={14}/> Profile & Subjects ({customSubjects.length})</button>
    </div>
    {tab==='plan' && <div className="tg-grid-main">
      <main className="tg-stack">
        <section className="tg-card tg-stack">
          <div className="tg-row-between"><div><h2 className="tg-section-title">Lesson information</h2><span className="tg-meta">REB lesson plan details and curriculum context</span></div><span className={'tg-status '+(draft.status==='ready'?'ready':'draft')}>{draft.status==='ready'?'Ready':'Draft'}</span></div>
          <div className="tg-grid-3">
            {input('School name','schoolName','School / institution')}
            {input("Teacher's name",'teacherName','Full name')}
            {input('District','schoolDistrict','District')}
            {input('Province','schoolProvince','Province')}
            <label className="tg-field"><span className="tg-label">Term</span><select className="tg-select" value={draft.term} onChange={e=>update('term',e.target.value)}>{['Term 1','Term 2','Term 3'].map(v=><option key={v}>{v}</option>)}</select></label>
            <label className="tg-field"><span className="tg-label">Date</span><input className="tg-input" type="date" value={draft.date} onChange={e=>update('date',e.target.value)}/></label>
            <label className="tg-field"><span className="tg-label">Subject</span><select className="tg-select" value={draft.subject} onChange={e=>{const value=e.target.value;update('subject',value);const match=customSubjects.find(s=>s.name.toLocaleLowerCase()===value.toLocaleLowerCase());if(match){update('classLevel',match.classLevel);update('unitTitle',match.unitTitle);update('unitNo',match.unitNo);update('keyUnitCompetence',match.keyCompetence);update('topic',match.lessonTitle||match.topics);update('learningMaterials',match.defaultMaterials);update('references',match.bookTitle+' · '+match.publisher+' · pp. '+match.pages);}}}><option value="">Select subject…</option>{getSubjectGroupsForClass(draft.classLevel).map(group=><optgroup key={group.group} label={group.group}>{group.subjects.map(subject=><option key={subject} value={subject}>{subject}</option>)}</optgroup>)}{customSubjects.length>0&&<optgroup label="My Custom Subjects">{customSubjects.map(subject=><option key={subject.id} value={subject.name}>{subject.name} ({subject.classLevel})</option>)}</optgroup>}</select></label>
            <label className="tg-field"><span className="tg-label">Class / Grade</span><ClassLevelSelect value={draft.classLevel} onChange={value=>update('classLevel',value)} ariaLabel="Class / Grade"/></label>
            {input('Class size','classSize','Number of learners')}
            {input('Unit number','unitNo','e.g. 4')}
            {input('Lesson number','lessonNo','e.g. 2 of 6')}
            {input('Unit title','unitTitle','Curriculum unit')}
            {input('Lesson plan title','title','Name this lesson plan')}{input('Lesson topic','topic','What will learners study?')}
            <label className="tg-field"><span className="tg-label">Duration (minutes)</span><input className="tg-input" type="number" min="20" max="240" value={draft.durationMinutes} onChange={e=>update('durationMinutes',Math.max(20,Math.min(240,Number(e.target.value)||20)))}/></label>
          </div>
          <div className="tg-grid-2">
            <label className="tg-field"><span className="tg-label">Learning objectives (one per line)</span><textarea className="tg-textarea" value={draft.objectives.join('\n')} onChange={e=>update('objectives',e.target.value.split('\n'))}/></label>
            <label className="tg-field"><span className="tg-label">Teaching / learning materials (one per line)</span><textarea className="tg-textarea" value={draft.materials.join('\n')} onChange={e=>update('materials',e.target.value.split('\n'))}/></label>
          </div>
          <section className="tg-card tg-stack" style={{background:'#f8fafc'}}>
            <strong className="tg-section-title">Special Educational Needs (SEN)</strong>
            <div className="tg-grid-3">{(draft.senSummary??[]).map(entry=><label className="tg-field" key={entry.category}><span className="tg-label">{entry.category}</span><input className="tg-input" type="number" min="0" max="99" value={entry.count} onChange={e=>update('senSummary',(draft.senSummary??[]).map(item=>item.category===entry.category?{...item,count:Math.max(0,Math.min(99,Number(e.target.value)||0))}:item))}/></label>)}</div>
          </section>
          <div className="tg-grid-2">
            {area('Key unit competence','keyUnitCompetence')}
            {area('Instructional objective','instructionalObjective','What should learners be able to do?')}
            {area('Lesson location','planLocation','Classroom, laboratory, field…')}
            {area('Learning materials','learningMaterials','Books, charts, equipment…')}
            {area('References','references','REB books, pages and other sources')}
          </div>
        </section>
        <section className="tg-card tg-stack">
          <div className="tg-row-between"><div><h2 className="tg-section-title">REB teaching and learning activity matrix</h2><span className="tg-meta">Complete teacher activities, learner activities and competences for every phase.</span></div><span className="tg-meta">Time: {totalMinutes}/{draft.durationMinutes} min</span></div>
          {(draft.steps??[]).map((step,index)=><article className="tg-step-card tg-stack" key={step.id}>
            <div className="tg-row-between"><strong>{step.phase} · {step.label}</strong><div className="tg-row"><label className="tg-inline-field">Minutes <input className="tg-input" type="number" min="1" max="240" value={step.timingMinutes} onChange={e=>updateStep(step.id,{timingMinutes:Number(e.target.value)||0})}/></label><button type="button" className="tg-btn tg-btn-ghost" disabled={busy} onClick={()=>refineStep(step)} title="Refine this activity with AI"><Sparkles size={14}/> Refine</button><button type="button" className="tg-icon-btn danger" aria-label="Remove activity row" onClick={()=>update('steps',(draft.steps??[]).filter(item=>item.id!==step.id))}><Trash2 size={15}/></button></div></div>
            <div className="tg-grid-2">
              <Field label="Activity / learning experience" value={step.activityDescription} multiline onChange={v=>updateStep(step.id,{activityDescription:v})}/>
              <Field label="Teacher's activities" value={step.teacherActivities} multiline onChange={v=>updateStep(step.id,{teacherActivities:v})}/>
              <Field label="Learner's activities" value={step.learnerActivities} multiline onChange={v=>updateStep(step.id,{learnerActivities:v})}/>
              <Field label="Generic competences / cross-cutting issues" value={step.genericCompetences} multiline onChange={v=>updateStep(step.id,{genericCompetences:v})}/>
            </div>
          </article>)}
          <div className="tg-row">
            <button type="button" className="tg-btn tg-btn-outline" onClick={()=>update('steps',[...(draft.steps??[]),{id:makeId('step'),phase:'Development',label:'Development activity',timingMinutes:5,activityDescription:'',teacherActivities:'',learnerActivities:'',genericCompetences:''}])}><Plus size={14}/> Add activity row</button>
            <span className="tg-meta">Introduction, Development and Conclusion are all required for Ready status.</span>
          </div>
        </section>
        <section className="tg-card tg-stack">
          <h2 className="tg-section-title">Lesson summary and assessment</h2>
          <div className="tg-grid-2">{area('Introduction summary','introduction')}{area('Development summary','development')}{area('Conclusion summary','conclusion')}{area('Assessment / evaluation questions','assessment','Add the questions or tasks used to evaluate learning.')}{area('Expected answers / marking guidance','assessmentExpectedAnswers','Expected answers, criteria or marking guidance for each assessment question.')}{area('Homework','homework')}{area('Remedial and extension activities','homeworkRemedialExtension','Support for learners who need more practice and extension for learners ready for a challenge.')}{area('Inclusive education / SEN support','senNote')}</div>
          {area('Teacher self-evaluation','teacherSelfEvaluation','What worked well? What should be improved?')}
        </section>
        <section className="tg-card tg-stack">
          <div className="tg-row-between"><h2 className="tg-section-title">AI lesson plan assistant</h2><span className="tg-meta">Uses ExamGuard AI and your existing teacher login.</span></div>
          <div className="tg-grid-2">
            <label className="tg-field"><span className="tg-label">Generation language</span><select className="tg-select" value={aiLanguage} onChange={e=>setAiLanguage(e.target.value)}>{['English','Kinyarwanda','French','Kiswahili'].map(v=><option key={v}>{v}</option>)}</select></label>
            <Field label="Extra teacher guidance" value={aiNotes} onChange={setAiNotes} placeholder="Differentiation, local examples, learner needs…"/>
          </div>
          <div className="tg-row"><button type="button" className="tg-btn tg-btn-accent" disabled={busy} onClick={generateWithAi}><Sparkles size={15}/>{busy?'Generating…':'Generate with AI'}</button><span className="tg-meta">AI output is a draft. Review every activity and timing before saving.</span></div>
        </section>
        <div className="tg-row-between tg-no-print">
          <button type="button" className="tg-btn tg-btn-outline" onClick={()=>printPlan(draft)}><Printer size={15}/> Print / PDF</button>
          <div className="tg-row"><button type="button" className="tg-btn tg-btn-outline" onClick={()=>exportWord(draft)}><Download size={15}/> Word</button><button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={()=>savePlan('draft')}><Save size={15}/> Save Draft</button><button type="button" className="tg-btn tg-btn-primary" disabled={busy} onClick={()=>savePlan('ready')}><CheckCircle2 size={15}/> Mark Ready</button></div>
        </div>
      </main>
      <aside className="tg-card tg-stack tg-no-print">
        <div><strong>Lesson overview</strong><p className="tg-meta">Current plan status and quick actions.</p></div>
        <div className="tg-stat-row"><span>Activities</span><strong>{(draft.steps??[]).length}</strong></div>
        <div className="tg-stat-row"><span>Planned time</span><strong>{totalMinutes} / {draft.durationMinutes} min</strong></div>
        <div className="tg-stat-row"><span>Objectives</span><strong>{draft.objectives.filter(Boolean).length}</strong></div>
        <button type="button" className="tg-btn tg-btn-outline" onClick={()=>setTab('materials')}><ClipboardList size={14}/> Teaching materials</button>
        <button type="button" className="tg-btn tg-btn-outline" onClick={()=>setTab('saved')}><FileText size={14}/> Browse saved plans</button>
        <button type="button" className="tg-btn tg-btn-outline" onClick={()=>printPlan(draft)}><Printer size={14}/> Print current plan</button>
        <button type="button" className="tg-btn tg-btn-outline" onClick={loadSamplePlan}><BookOpen size={14}/> Load Tegura sample</button>
        <button type="button" className="tg-btn tg-btn-outline" onClick={()=>exportJson(draft)}><Download size={14}/> Export JSON</button>
        <label className="tg-btn tg-btn-outline" style={{cursor:"pointer"}}><FileText size={14}/> Import JSON<input type="file" accept="application/json,.json" onChange={importJson} style={{display:"none"}}/></label>
      </aside>
    </div>}
    {tab==='materials' && <MaterialsView plan={draft} accessToken={accessToken} onOpenBookLibrary={onOpenBookLibrary} onSave={setMaterial} onSavePlan={()=>savePlan('draft')} busy={busy} onNotify={notify}/>}
    {tab==='profile' && <TeguraProfileSubjects onOpenBookLibrary={onOpenBookLibrary} onSubjectsChange={handleSubjectsChange}/>}
    {tab==='saved' && <SavedPlansView plans={plans} activePlanId={selectedId} busy={busy} onNew={newPlan} onOpen={openPlan} onDuplicate={duplicatePlan} onExportPdf={printPlan} onExportWord={exportWord} onDelete={deletePlan}/>}
  </div>;
}
