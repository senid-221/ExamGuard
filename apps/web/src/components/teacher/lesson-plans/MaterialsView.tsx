import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Brain, Save, CheckCircle2, ClipboardList, Copy, FileText, GitBranch, Layers, Plus, RefreshCw, TicketCheck, Users, X } from 'lucide-react';
import type { LessonPlan, LessonPlanMaterials } from '../../../teacher/types';
import { studioPostJson } from '../../../teacher/studioFetch';

type MaterialTool = 'flashcards' | 'quiz' | 'concept' | 'groups' | 'board' | 'exit';
type Tool = MaterialTool | 'overview' | 'pdf';
const tools: Array<{id:MaterialTool; title:string; description:string; icon: typeof BookOpen}> = [
  {id:'quiz',title:'Quick Quiz',description:'Formative multiple-choice questions',icon:Brain},
  {id:'flashcards',title:'Flashcards',description:'Key terms and definitions',icon:Layers},
  {id:'concept',title:'Concept Map',description:'Sequence the main ideas',icon:GitBranch},
  {id:'groups',title:'Group Tasks',description:'Collaborative activities and roles',icon:Users},
  {id:'board',title:'Board Summary',description:'Key points, rules and homework',icon:ClipboardList},
  {id:'exit',title:'Exit Ticket',description:'End-of-lesson checks',icon:TicketCheck}
];
const makeId = () => globalThis.crypto?.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2);

function buildMaterials(plan: LessonPlan): LessonPlanMaterials {
  const objectives = (plan.objectives || []).filter(Boolean);
  const topic = plan.topic || plan.title;
  const keyPoints = objectives.length ? objectives : [plan.development || topic].filter(Boolean);
  return {
    generatedAt: new Date().toISOString(),
    flashcards: keyPoints.slice(0,8).map((point,i)=>({id:makeId(),front:i===0?topic:`Key idea ${i+1}`,back:point,hint:'Explain this idea in your own words.'})),
    quiz: keyPoints.slice(0,8).map((point,i)=>({id:makeId(),question:`Which statement best explains: ${point}?`,options:[point,'An unrelated idea','The opposite of the lesson objective','None of the above'],correctIndex:0,explanation:'Use the lesson objective and class discussion to justify the answer.'})),
    conceptNodes: keyPoints.map((point,i)=>({id:makeId(),label:`Step ${i+1}`,summary:point,example:''})),
    groupTasks: [1,2,3].map(i=>({id:makeId(),groupName:`Group ${i}`,role:'Discuss, record and report',prompt:`Explore ${topic}: ${keyPoints[(i-1)%Math.max(1,keyPoints.length)] || 'identify the main ideas'}.`,minutes:10,deliverable:'A short group presentation.'})),
    boardSummary:{heading:topic,keyPoints,formulaOrRule:'',homework:plan.homework || 'Write a short summary of the lesson.'},
    exitTicket:[{id:makeId(),type:'Check',prompt:`State one important idea you learned about ${topic}.`,sampleAnswer:keyPoints[0] || ''},{id:makeId(),type:'Apply',prompt:'Give one real-life example related to this lesson.',sampleAnswer:''},{id:makeId(),type:'Reflect',prompt:'What would you like to understand better?',sampleAnswer:''}]
  };
}

export function MaterialsView({plan,accessToken,onSave,onSavePlan,busy,onNotify}:{plan:LessonPlan;accessToken:string;onSave:(next:LessonPlanMaterials)=>void;onSavePlan:()=>void;busy:boolean;onNotify:(message:string,tone?:'success'|'error')=>void}) {
  const [tool,setTool]=useState<Tool>('overview');
  const [materialsState,setMaterialsState]=useState<{planId:string;value:LessonPlanMaterials|null}>(()=>({planId:plan.id,value:plan.interactiveMaterials ?? null}));
  // Keep each lesson's materials isolated when the teacher switches between saved plans.
  const materials=materialsState.planId===plan.id?materialsState.value:(plan.interactiveMaterials ?? null);
  const setMaterials=(next:LessonPlanMaterials|null)=>setMaterialsState({planId:plan.id,value:next});
  const [activeCard,setActiveCard]=useState(0);
  const [flipped,setFlipped]=useState(false);
  const [answers,setAnswers]=useState<Record<string,number>>({});
  const [revealed,setRevealed]=useState<Record<string,boolean>>({});
  const [groupSize,setGroupSize]=useState(6);
  const [classSize,setClassSize]=useState(Math.max(1,Number(plan.classSize)||40));
  const [seconds,setSeconds]=useState(600);
  const [timerRunning,setTimerRunning]=useState(false);
  const [newQuizQuestion,setNewQuizQuestion]=useState('');
  const [newFront,setNewFront]=useState('');
  const [newBack,setNewBack]=useState('');
  const [pdfFile,setPdfFile]=useState<File|null>(null);
  const [pdfUrl,setPdfUrl]=useState('');
  const current = materials;
  useEffect(()=>{
    setTool('overview');
    setActiveCard(0);
    setFlipped(false);
    setAnswers({});
    setRevealed({});
    setClassSize(Math.max(1,Number(plan.classSize)||40));
    setGroupSize(6);
    setNewQuizQuestion('');
    setNewFront('');
    setNewBack('');
    setPdfFile(null);
    setSeconds(600);
    setTimerRunning(false);
  },[plan.id]);
  // Removing the currently selected final flashcard must not leave the preview
  // pointing at an out-of-range index.
  useEffect(()=>{
    if(!current?.flashcards.length){setActiveCard(0);setFlipped(false);return;}
    setActiveCard(index=>Math.min(index,current.flashcards.length-1));
  },[current?.flashcards.length]);
  useEffect(()=>{if(!pdfFile){setPdfUrl('');return;}const url=URL.createObjectURL(pdfFile);setPdfUrl(url);return()=>URL.revokeObjectURL(url);},[pdfFile]);
  useEffect(()=>{if(!timerRunning||seconds<=0){if(seconds<=0)setTimerRunning(false);return;}const timer=window.setInterval(()=>setSeconds(value=>Math.max(0,value-1)),1000);return()=>window.clearInterval(timer);},[timerRunning,seconds]);
  const score = useMemo(()=>current?.quiz.filter(q=>answers[q.id]===q.correctIndex).length ?? 0,[current,answers]);
  const generate = async () => {
    if(!plan.subject.trim()||!(plan.topic||plan.title).trim()){
      onNotify('Add a subject and lesson topic before generating materials.','error');return;
    }
    try {
      const next=buildMaterials(plan);
      const response=await studioPostJson<{quiz?:{questions?:Array<Record<string,unknown>>}}>('/api/teacher-studio/generate-quiz',accessToken,{
        subject:plan.subject,classLevel:plan.classLevel,topic:plan.topic||plan.title,
        questionCount:Math.max(2,Math.min(25,(plan.objectives||[]).filter(Boolean).length+3)),
        difficulty:'Balanced',language:'English'
      },'Could not generate AI quiz questions.');
      const questions=(response.quiz?.questions||[]).filter(q=>typeof q.prompt==='string'&&Array.isArray(q.options)&&q.options.length>=2);
      if(questions.length){
        next.quiz=questions.map(q=>{
          const options=(q.options as unknown[]).map(String);
          const answer=String(q.correctAnswer??'');
          let correctIndex=options.findIndex(option=>option.trim().toLowerCase()===answer.trim().toLowerCase());
          if(correctIndex<0&&/^[A-D]$/i.test(answer))correctIndex=answer.toUpperCase().charCodeAt(0)-65;
          return {id:makeId(),question:String(q.prompt),options,correctIndex:Math.max(0,Math.min(options.length-1,correctIndex)),explanation:String(q.rubric||'Review the lesson objectives and supporting evidence.')};
        });
      }
      setMaterials(next);onSave(next);setTool('overview');
      onNotify(questions.length?'AI-generated lesson materials created.':'Lesson materials created; AI quiz was unavailable, so a starter quiz was added.');
    } catch(error) {
      const next=buildMaterials(plan);setMaterials(next);onSave(next);setTool('overview');
      onNotify(error instanceof Error?error.message+' Starter materials were created locally.':'AI generation failed. Starter materials were created locally.','error');
    }
  };
  const save = (next:LessonPlanMaterials) => {setMaterials(next);onSave(next);};
  const addCard = () => {
    if(!newFront.trim()||!newBack.trim()||!current)return;
    save({...current,flashcards:[...current.flashcards,{id:makeId(),front:newFront.trim(),back:newBack.trim(),hint:''}]});
    setNewFront('');setNewBack('');
  };
  const title=plan.title||plan.topic||'Lesson';
  return <section className="tg-stack">
    <div className="tg-card tg-stack">
      <div className="tg-row-between" style={{flexWrap:'wrap'}}>
        <div><strong>Interactive Lesson Materials</strong><div className="tg-meta">{title} · {plan.subject} · {plan.classLevel}</div></div>
        <div className="tg-row">
          <button type="button" className="tg-btn tg-btn-outline" disabled={busy} onClick={onSavePlan}><Save size={14}/> {busy?'Saving…':'Save lesson plan'}</button>
          <button type="button" className="tg-btn tg-btn-accent" onClick={generate}><RefreshCw size={14}/> {current?'Rebuild from plan':'Create materials'}</button>
        </div>
      </div>
      {!current && <p className="tg-meta">Create a starter set from this lesson's objectives and topic. You can edit every item before using it in class. This uses the existing saved lesson plan and does not call a new API.</p>}
      <div className="tg-grid-3">
        {tools.map(item=>{const Icon=item.icon;const count=current?({quiz:current.quiz.length,flashcards:current.flashcards.length,concept:current.conceptNodes.length,groups:current.groupTasks.length,board:current.boardSummary.keyPoints.length,exit:current.exitTicket.length}[item.id]):0;return <button type="button" key={item.id} className="tg-card tg-stack" style={{textAlign:'left',borderColor:tool===item.id?'#079FD2':undefined}} onClick={()=>setTool(item.id)}><span className="tg-row"><Icon size={18}/><strong>{item.title}</strong></span><span className="tg-meta">{item.description}</span><span className="tg-meta">{current?count+' items':'Not created yet'}</span></button>})}
        <button type="button" className="tg-card tg-stack" style={{textAlign:'left',borderColor:tool==='pdf'?'#079FD2':undefined}} onClick={()=>setTool('pdf')}><span className="tg-row"><FileText size={18}/><strong>PDF Book Preview</strong></span><span className="tg-meta">Open a lesson reference PDF in the workspace</span><span className="tg-meta">{pdfFile?pdfFile.name:'No PDF selected'}</span></button>
      </div>
    </div>
    {tool==='pdf' && <div className="tg-card tg-stack">
      <div className="tg-row-between"><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setTool('overview')}>← All materials</button><strong>PDF Book Preview</strong></div>
      <p className="tg-meta">Select a PDF up to 50 MB to preview it while preparing this lesson. This is a temporary browser preview; it does not upload or save the file. For persistent storage and AI grounding, use the existing ExamGuard AI Textbook Library.</p>
      <label className="tg-field">Choose PDF reference<input className="tg-input" type="file" accept="application/pdf,.pdf" onChange={event=>{const file=event.target.files?.[0];if(!file)return;if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf')){onNotify('Please select a PDF file.','error');event.target.value='';return;}if(file.size>50*1024*1024){onNotify('The PDF must be 50 MB or smaller.','error');event.target.value='';return;}setPdfFile(file);event.currentTarget.value='';}}/></label>
      {pdfFile && <div className="tg-row-between"><span className="tg-meta">{pdfFile.name} · {(pdfFile.size/1024/1024).toFixed(1)} MB</span><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setPdfFile(null)}><X size={14}/> Close PDF</button></div>}
      {pdfUrl ? <iframe title={'PDF preview: '+pdfFile?.name} src={pdfUrl} style={{width:'100%',height:'min(72vh,760px)',minHeight:420,border:'1px solid #d7deea',borderRadius:10,background:'#fff'}} /> : <div className="tg-empty" style={{padding:32}}><FileText size={28}/><span className="tg-meta">Choose a PDF to preview it here.</span></div>}
    </div>}
    {tool!=='overview' && tool!=='pdf' && <div className="tg-card tg-stack">
      <div className="tg-row-between"><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setTool('overview')}>← All materials</button><strong>{tools.find(x=>x.id===tool)?.title}</strong></div>
      {!current ? <p className="tg-meta">Create the starter materials first.</p> : null}
      {current && tool==='flashcards' && <div className="tg-stack">
        {current.flashcards.length>0 ? <><button type="button" className="tg-card" aria-label={flipped?'Show flashcard question':'Show flashcard answer'} style={{width:'100%',minHeight:150,display:'grid',placeItems:'center',textAlign:'center',cursor:'pointer',color:'inherit',font:'inherit'}} onClick={()=>setFlipped(value=>!value)}><span><span className="tg-meta">{flipped?'ANSWER':'QUESTION'} · {activeCard+1}/{current.flashcards.length}</span><h3>{flipped?current.flashcards[activeCard]?.back:current.flashcards[activeCard]?.front}</h3><span className="tg-meta">Tap or press Enter to flip</span></span></button><div className="tg-row-between"><button className="tg-btn" type="button" onClick={()=>{setActiveCard(Math.max(0,activeCard-1));setFlipped(false)}} disabled={activeCard===0}>Previous</button><button className="tg-btn tg-btn-primary" type="button" onClick={()=>{setActiveCard(Math.min(current.flashcards.length-1,activeCard+1));setFlipped(false)}} disabled={activeCard===current.flashcards.length-1}>Next</button></div></>:<p className="tg-meta">No flashcards yet.</p>}
        <div className="tg-grid-2"><input className="tg-input" placeholder="Term / question" value={newFront} onChange={e=>setNewFront(e.target.value)}/><input className="tg-input" placeholder="Definition / answer" value={newBack} onChange={e=>setNewBack(e.target.value)}/></div><button type="button" className="tg-btn tg-btn-primary" onClick={addCard}><Plus size={14}/> Add flashcard</button>
        {current.flashcards.map((c,i)=><div className="tg-card tg-stack" key={c.id}><strong>Flashcard {i+1}</strong><input className="tg-input" aria-label={"Flashcard term "+(i+1)} value={c.front} onChange={e=>save({...current,flashcards:current.flashcards.map(item=>item.id===c.id?{...item,front:e.target.value}:item)})}/><textarea className="tg-textarea" rows={2} aria-label={"Flashcard definition "+(i+1)} value={c.back} onChange={e=>save({...current,flashcards:current.flashcards.map(item=>item.id===c.id?{...item,back:e.target.value}:item)})}/><input className="tg-input" aria-label={"Flashcard hint "+(i+1)} placeholder="Hint (optional)" value={c.hint} onChange={e=>save({...current,flashcards:current.flashcards.map(item=>item.id===c.id?{...item,hint:e.target.value}:item)})}/><button className="tg-btn tg-btn-ghost" type="button" onClick={()=>save({...current,flashcards:current.flashcards.filter(x=>x.id!==c.id)})}>Remove flashcard</button></div>)}
      </div>}
      {current && tool==='quiz' && <div className="tg-stack"><div className="tg-row-between"><span className="tg-meta">Score: {score}/{current.quiz.length}</span><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setAnswers({})}>Reset quiz</button></div><div className="tg-row"><input className="tg-input" aria-label="New quiz question" placeholder="Add a question based on this lesson" value={newQuizQuestion} onChange={e=>setNewQuizQuestion(e.target.value)}/><button type="button" className="tg-btn tg-btn-primary" disabled={!newQuizQuestion.trim()} onClick={()=>{save({...current,quiz:[...current.quiz,{id:makeId(),question:newQuizQuestion.trim(),options:['Correct answer','Alternative answer A','Alternative answer B','Alternative answer C'],correctIndex:0,explanation:'Edit the answer choices and explanation with your class.'}]});setNewQuizQuestion('');}}>Add question</button></div>{current.quiz.map((q,i)=><div className="tg-field tg-card" key={q.id}><div className="tg-row-between"><strong>{i+1}. {q.question}</strong><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>save({...current,quiz:current.quiz.filter(item=>item.id!==q.id)})}>Remove</button></div><input className="tg-input" aria-label={'Edit question '+(i+1)} value={q.question} onChange={e=>save({...current,quiz:current.quiz.map(item=>item.id===q.id?{...item,question:e.target.value}:item)})}/>{q.options.map((o,j)=><label key={j} style={{display:'flex',gap:8,alignItems:'center'}}><input type="radio" name={q.id+"-response"} aria-label={"Select response option "+(j+1)} checked={answers[q.id]===j} onChange={()=>setAnswers({...answers,[q.id]:j})}/><input className="tg-input" aria-label={'Answer option '+(j+1)} value={o} onChange={e=>save({...current,quiz:current.quiz.map(item=>item.id===q.id?{...item,options:item.options.map((option,index)=>index===j?e.target.value:option)}:item)})}/><input type="radio" name={q.id+"-correct"} aria-label={"Mark option "+(j+1)+" as correct answer"} checked={q.correctIndex===j} onChange={()=>save({...current,quiz:current.quiz.map(item=>item.id===q.id?{...item,correctIndex:j}:item)})}/><span className="tg-meta">Correct answer</span></label>)}<label className="tg-field">Explanation<textarea className="tg-textarea" rows={2} value={q.explanation} onChange={e=>save({...current,quiz:current.quiz.map(item=>item.id===q.id?{...item,explanation:e.target.value}:item)})}/></label>{answers[q.id]!==undefined&&<p className="tg-meta">{answers[q.id]===q.correctIndex?'Correct. ':'Review: '}{q.explanation}</p>}</div>)}</div>}
      {current && tool==='concept' && <div className="tg-stack"><p className="tg-meta">Edit the sequence and examples so the concept map follows your teaching approach.</p>{current.conceptNodes.map((n,i)=><div className="tg-card tg-stack" key={n.id}><strong>Concept {i+1}</strong><input className="tg-input" aria-label={'Concept label '+(i+1)} value={n.label} onChange={e=>save({...current,conceptNodes:current.conceptNodes.map(item=>item.id===n.id?{...item,label:e.target.value}:item)})}/><textarea className="tg-textarea" rows={3} aria-label={'Concept summary '+(i+1)} value={n.summary} onChange={e=>save({...current,conceptNodes:current.conceptNodes.map(item=>item.id===n.id?{...item,summary:e.target.value}:item)})}/><input className="tg-input" placeholder="Example (optional)" value={n.example} onChange={e=>save({...current,conceptNodes:current.conceptNodes.map(item=>item.id===n.id?{...item,example:e.target.value}:item)})}/><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>save({...current,conceptNodes:current.conceptNodes.filter(item=>item.id!==n.id)})}>Remove concept</button></div>)}<button type="button" className="tg-btn tg-btn-primary" onClick={()=>save({...current,conceptNodes:[...current.conceptNodes,{id:makeId(),label:'New concept',summary:'Add the key idea learners should understand.',example:''}]})}><Plus size={14}/> Add concept</button></div>}
      {current && tool==='groups' && <div className="tg-stack"><div className="tg-grid-2"><label className="tg-field">Learners in class<input className="tg-input" type="number" min="1" value={classSize} onChange={e=>setClassSize(Math.max(1,Number(e.target.value)||1))}/></label><label className="tg-field">Learners per group<input className="tg-input" type="number" min="1" value={groupSize} onChange={e=>setGroupSize(Math.max(1,Number(e.target.value)||1))}/></label></div><p><strong>{Math.ceil(classSize/groupSize)} groups</strong> · {classSize%groupSize?classSize%groupSize+' learners in final group':'equal group sizes'}</p>{current.groupTasks.map((g,i)=><div className="tg-card tg-stack" key={g.id}><div className="tg-row-between"><strong>{g.groupName}</strong><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>save({...current,groupTasks:current.groupTasks.filter(item=>item.id!==g.id)})}>Remove task</button></div><input className="tg-input" aria-label={"Group name "+(i+1)} value={g.groupName} onChange={e=>save({...current,groupTasks:current.groupTasks.map(item=>item.id===g.id?{...item,groupName:e.target.value}:item)})}/><label className="tg-field">Task prompt<textarea className="tg-textarea" rows={3} value={g.prompt} onChange={e=>save({...current,groupTasks:current.groupTasks.map(item=>item.id===g.id?{...item,prompt:e.target.value}:item)})}/></label><label className="tg-field">Roles<input className="tg-input" value={g.role} onChange={e=>save({...current,groupTasks:current.groupTasks.map(item=>item.id===g.id?{...item,role:e.target.value}:item)})}/></label><label className="tg-field">Duration (minutes)<input className="tg-input" type="number" min="1" value={g.minutes} onChange={e=>save({...current,groupTasks:current.groupTasks.map(item=>item.id===g.id?{...item,minutes:Math.max(1,Number(e.target.value)||1)}:item)})}/></label><label className="tg-field">Deliverable<input className="tg-input" value={g.deliverable} onChange={e=>save({...current,groupTasks:current.groupTasks.map(item=>item.id===g.id?{...item,deliverable:e.target.value}:item)})}/></label></div>)}<button type="button" className="tg-btn tg-btn-primary" onClick={()=>save({...current,groupTasks:[...current.groupTasks,{id:makeId(),groupName:"New group task",role:"Discuss, record and report",prompt:"Add the task instructions.",minutes:10,deliverable:"A short group presentation."}]})}><Plus size={14}/> Add group task</button><div className="tg-row"><button type="button" className="tg-btn" onClick={()=>{setSeconds(600);setTimerRunning(false);}}>Reset 10 min</button><strong aria-live="polite">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</strong><button type="button" className="tg-btn tg-btn-primary" onClick={()=>setTimerRunning(value=>!value)} disabled={seconds===0}>{timerRunning?'Pause':'Start'} timer</button></div></div>}
      {current && tool==='board' && <div className="tg-stack"><label className="tg-field">Board heading<input className="tg-input" value={current.boardSummary.heading} onChange={e=>save({...current,boardSummary:{...current.boardSummary,heading:e.target.value}})}/></label><label className="tg-field">Key points<textarea className="tg-textarea" rows={5} value={current.boardSummary.keyPoints.join('\n')} onChange={e=>save({...current,boardSummary:{...current.boardSummary,keyPoints:e.target.value.split('\n')}})}/></label><label className="tg-field">Formula / rule<input className="tg-input" value={current.boardSummary.formulaOrRule} onChange={e=>save({...current,boardSummary:{...current.boardSummary,formulaOrRule:e.target.value}})}/></label><label className="tg-field">Homework<textarea className="tg-textarea" value={current.boardSummary.homework} onChange={e=>save({...current,boardSummary:{...current.boardSummary,homework:e.target.value}})}/></label></div>}
      {current && tool==='exit' && <div className="tg-stack">{current.exitTicket.map((item,i)=><div className="tg-card tg-stack" key={item.id}><div className="tg-row-between"><strong>Exit question {i+1}</strong><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>save({...current,exitTicket:current.exitTicket.filter(entry=>entry.id!==item.id)})}>Remove</button></div><select className="tg-input" aria-label={"Exit question type "+(i+1)} value={item.type} onChange={e=>save({...current,exitTicket:current.exitTicket.map(entry=>entry.id===item.id?{...entry,type:e.target.value as typeof item.type}:entry)})}><option value="Check">Check</option><option value="Apply">Apply</option><option value="Reflect">Reflect</option></select><textarea className="tg-textarea" rows={2} aria-label={"Exit question prompt "+(i+1)} value={item.prompt} onChange={e=>save({...current,exitTicket:current.exitTicket.map(entry=>entry.id===item.id?{...entry,prompt:e.target.value}:entry)})}/><textarea className="tg-textarea" rows={2} aria-label={"Sample answer "+(i+1)} placeholder="Sample answer" value={item.sampleAnswer} onChange={e=>save({...current,exitTicket:current.exitTicket.map(entry=>entry.id===item.id?{...entry,sampleAnswer:e.target.value}:entry)})}/><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setRevealed({...revealed,[item.id]:!revealed[item.id]})}>{revealed[item.id]?'Hide learner preview':'Preview sample answer'}</button>{revealed[item.id]&&<p className="tg-meta">{item.sampleAnswer||'Teacher response / discussion.'}</p>}</div>)}<button type="button" className="tg-btn tg-btn-primary" onClick={()=>save({...current,exitTicket:[...current.exitTicket,{id:makeId(),type:'Check',prompt:'Add an exit question.',sampleAnswer:''}]})}><Plus size={14}/> Add exit question</button></div>}
    </div>}
  </section>;
}
