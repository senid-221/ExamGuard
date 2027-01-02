import { useMemo, useState } from 'react';
import { BookOpen, Brain, CheckCircle2, ClipboardList, Copy, GitBranch, Layers, Plus, RefreshCw, TicketCheck, Users } from 'lucide-react';
import type { LessonPlan, LessonPlanMaterials } from '../../../teacher/types';

type MaterialTool = 'flashcards' | 'quiz' | 'concept' | 'groups' | 'board' | 'exit';
type Tool = MaterialTool | 'overview';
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

export function MaterialsView({plan,onSave,onNotify}:{plan:LessonPlan;onSave:(next:LessonPlanMaterials)=>void;onNotify:(message:string,tone?:'success'|'error')=>void}) {
  const [tool,setTool]=useState<Tool>('overview');
  const [materials,setMaterials]=useState<LessonPlanMaterials|null>(plan.interactiveMaterials ?? null);
  const [activeCard,setActiveCard]=useState(0);
  const [flipped,setFlipped]=useState(false);
  const [answers,setAnswers]=useState<Record<string,number>>({});
  const [revealed,setRevealed]=useState<Record<string,boolean>>({});
  const [groupSize,setGroupSize]=useState(6);
  const [classSize,setClassSize]=useState(Math.max(1,Number(plan.classSize)||40));
  const [seconds,setSeconds]=useState(600);
  const [boardEdit,setBoardEdit]=useState(false);
  const [newFront,setNewFront]=useState('');
  const [newBack,setNewBack]=useState('');
  const current = materials;
  const score = useMemo(()=>current?.quiz.filter(q=>answers[q.id]===q.correctIndex).length ?? 0,[current,answers]);
  const generate = () => {
    const next=buildMaterials(plan);setMaterials(next);onSave(next);setTool('overview');onNotify('Lesson materials created from the saved lesson plan.'); 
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
          <button type="button" className="tg-btn tg-btn-accent" onClick={generate}><RefreshCw size={14}/> {current?'Rebuild from plan':'Create materials'}</button>
        </div>
      </div>
      {!current && <p className="tg-meta">Create a starter set from this lesson's objectives and topic. You can edit every item before using it in class. This uses the existing saved lesson plan and does not call a new API.</p>}
      <div className="tg-grid-3">
        {tools.map(item=>{const Icon=item.icon;const count=current?({quiz:current.quiz.length,flashcards:current.flashcards.length,concept:current.conceptNodes.length,groups:current.groupTasks.length,board:current.boardSummary.keyPoints.length,exit:current.exitTicket.length}[item.id]):0;return <button type="button" key={item.id} className="tg-card tg-stack" style={{textAlign:'left',borderColor:tool===item.id?'#079FD2':undefined}} onClick={()=>setTool(item.id)}><span className="tg-row"><Icon size={18}/><strong>{item.title}</strong></span><span className="tg-meta">{item.description}</span><span className="tg-meta">{current?count+' items':'Not created yet'}</span></button>})}
      </div>
    </div>
    {tool!=='overview' && <div className="tg-card tg-stack">
      <div className="tg-row-between"><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setTool('overview')}>← All materials</button><strong>{tools.find(x=>x.id===tool)?.title}</strong></div>
      {!current ? <p className="tg-meta">Create the starter materials first.</p> : null}
      {current && tool==='flashcards' && <div className="tg-stack">
        {current.flashcards.length>0 ? <><div className="tg-card" style={{minHeight:150,display:'grid',placeItems:'center',textAlign:'center',cursor:'pointer'}} onClick={()=>setFlipped(!flipped)}><div><span className="tg-meta">{flipped?'ANSWER':'QUESTION'} · {activeCard+1}/{current.flashcards.length}</span><h3>{flipped?current.flashcards[activeCard]?.back:current.flashcards[activeCard]?.front}</h3><span className="tg-meta">Tap to flip</span></div></div><div className="tg-row-between"><button className="tg-btn" type="button" onClick={()=>{setActiveCard(Math.max(0,activeCard-1));setFlipped(false)}} disabled={activeCard===0}>Previous</button><button className="tg-btn tg-btn-primary" type="button" onClick={()=>{setActiveCard(Math.min(current.flashcards.length-1,activeCard+1));setFlipped(false)}} disabled={activeCard===current.flashcards.length-1}>Next</button></div></>:<p className="tg-meta">No flashcards yet.</p>}
        <div className="tg-grid-2"><input className="tg-input" placeholder="Term / question" value={newFront} onChange={e=>setNewFront(e.target.value)}/><input className="tg-input" placeholder="Definition / answer" value={newBack} onChange={e=>setNewBack(e.target.value)}/></div><button type="button" className="tg-btn tg-btn-primary" onClick={addCard}><Plus size={14}/> Add flashcard</button>
        {current.flashcards.map((c,i)=><div className="tg-row-between tg-list-item" key={c.id}><span><strong>{c.front}</strong><span className="tg-meta"> — {c.back}</span></span><button className="tg-btn tg-btn-ghost" type="button" onClick={()=>save({...current,flashcards:current.flashcards.filter(x=>x.id!==c.id)})}>Remove</button></div>)}
      </div>}
      {current && tool==='quiz' && <div className="tg-stack"><div className="tg-row-between"><span className="tg-meta">Score: {score}/{current.quiz.length}</span><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setAnswers({})}>Reset quiz</button></div>{current.quiz.map((q,i)=><div className="tg-field tg-card" key={q.id}><strong>{i+1}. {q.question}</strong>{q.options.map((o,j)=><label key={j} style={{display:'flex',gap:8,alignItems:'center'}}><input type="radio" name={q.id} checked={answers[q.id]===j} onChange={()=>setAnswers({...answers,[q.id]:j})}/>{o}</label>)}{answers[q.id]!==undefined&&<p className="tg-meta">{answers[q.id]===q.correctIndex?'Correct. ':'Review: '}{q.explanation}</p>}</div>)}</div>}
      {current && tool==='concept' && <ol className="tg-stack">{current.conceptNodes.map((n,i)=><li className="tg-card" key={n.id}><strong>{i+1}. {n.label}</strong><p>{n.summary}</p>{n.example&&<p className="tg-meta">Example: {n.example}</p>}</li>)}</ol>}
      {current && tool==='groups' && <div className="tg-stack"><div className="tg-grid-2"><label className="tg-field">Learners in class<input className="tg-input" type="number" min="1" value={classSize} onChange={e=>setClassSize(Math.max(1,Number(e.target.value)||1))}/></label><label className="tg-field">Learners per group<input className="tg-input" type="number" min="1" value={groupSize} onChange={e=>setGroupSize(Math.max(1,Number(e.target.value)||1))}/></label></div><p><strong>{Math.ceil(classSize/groupSize)} groups</strong> · {classSize%groupSize?classSize%groupSize+' learners in final group':'equal group sizes'}</p>{current.groupTasks.map(g=><div className="tg-card" key={g.id}><strong>{g.groupName}</strong><p>{g.prompt}</p><p className="tg-meta">{g.role} · {g.minutes} minutes · {g.deliverable}</p></div>)}<div className="tg-row"><button type="button" className="tg-btn" onClick={()=>setSeconds(600)}>Reset 10 min timer</button><strong>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</strong><button type="button" className="tg-btn tg-btn-primary" onClick={()=>setSeconds(s=>Math.max(0,s-60))}>-1 min</button></div></div>}
      {current && tool==='board' && <div className="tg-stack"><label className="tg-field">Board heading<input className="tg-input" value={current.boardSummary.heading} onChange={e=>save({...current,boardSummary:{...current.boardSummary,heading:e.target.value}})}/></label><label className="tg-field">Key points<textarea className="tg-textarea" rows={5} value={current.boardSummary.keyPoints.join('\n')} onChange={e=>save({...current,boardSummary:{...current.boardSummary,keyPoints:e.target.value.split('\n')}})}/></label><label className="tg-field">Formula / rule<input className="tg-input" value={current.boardSummary.formulaOrRule} onChange={e=>save({...current,boardSummary:{...current.boardSummary,formulaOrRule:e.target.value}})}/></label><label className="tg-field">Homework<textarea className="tg-textarea" value={current.boardSummary.homework} onChange={e=>save({...current,boardSummary:{...current.boardSummary,homework:e.target.value}})}/></label></div>}
      {current && tool==='exit' && <div className="tg-stack">{current.exitTicket.map((item,i)=><div className="tg-card" key={item.id}><div className="tg-row-between"><strong>{i+1}. {item.type}</strong><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>setRevealed({...revealed,[item.id]:!revealed[item.id]})}>{revealed[item.id]?'Hide answer':'Reveal sample answer'}</button></div><p>{item.prompt}</p>{revealed[item.id]&&<p className="tg-meta">{item.sampleAnswer||'Teacher response / discussion.'}</p>}</div>)}</div>}
    </div>}
  </section>;
}
