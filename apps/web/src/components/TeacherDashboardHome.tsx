import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ArrowRight, BookOpen, CalendarCheck, ClipboardList, FilePlus2, GraduationCap, RefreshCw, Users } from 'lucide-react';
type SchoolClass={id:string;name:string;grade:number;section:string|null;parentId:string|null;studentCount:number};
type Exam={id:string;title:string;status:string;durationMinutes:number;totalPoints:number;assignedStudents:number;questionCount:number};
export function TeacherDashboardHome({accessToken,onNavigate}:{accessToken:string;onNavigate:(path:string)=>void}){
 const [classes,setClasses]=useState<SchoolClass[]>([]),[exams,setExams]=useState<Exam[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const API=(import.meta.env.VITE_API_URL||'').replace(/\/$/,'');
 const load=useCallback(async()=>{setLoading(true);setError('');try{
  const headers={Authorization:'Bearer '+accessToken};
  const [cr,er]=await Promise.all([fetch(API+'/api/teacher-workspace/options',{headers}),fetch(API+'/api/teacher-exams',{headers})]);
  const [cd,ed]=await Promise.all([cr.json().catch(()=>({})),er.json().catch(()=>({}))]);
  if(!cr.ok)throw new Error(cd.message||cd.error||'Could not load classes.');
  if(!er.ok)throw new Error(ed.message||ed.error||'Could not load examinations.');
  setClasses(Array.isArray(cd.classes)?cd.classes:[]);setExams(Array.isArray(ed.exams)?ed.exams:[]);
 }catch(e){setError(e instanceof Error?e.message:'Could not load dashboard.');}finally{setLoading(false);}},[accessToken]);
 useEffect(()=>{void load();},[load]);
 const metrics=useMemo(()=>[
  {label:'Students',value:classes.reduce((n,c)=>n+Number(c.studentCount||0),0),detail:'Across your classes',Icon:Users,tone:'blue'},
  {label:'Classes',value:classes.filter(c=>!c.parentId).length,detail:classes.length+' class groups and sections',Icon:GraduationCap,tone:'violet'},
  {label:'Examinations',value:exams.length,detail:exams.filter(e=>e.status==='draft').length+' saved drafts',Icon:ClipboardList,tone:'cyan'},
  {label:'Published exams',value:exams.filter(e=>e.status==='published').length,detail:'Assigned to students',Icon:CalendarCheck,tone:'green'}
 ],[classes,exams]);
 const classRows=useMemo(()=>classes.filter(c=>!c.parentId).map(parent=>{const children=classes.filter(c=>c.parentId===parent.id);return {...parent,sections:children.length,students:children.reduce((n,c)=>n+Number(c.studentCount||0),Number(parent.studentCount||0))};}),[classes]);
 return <div className="teacher-dashboard-overview">
  <div className="teacher-dashboard-welcome"><div><span className="teacher-dashboard-eyebrow">OVERVIEW</span><h2>Your teaching workspace</h2><p>See your classes, students and examinations in one place.</p></div><button className="teacher-dashboard-refresh" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>{loading?'Refreshing…':'Refresh'}</button></div>
  {error&&<div className="error teacher-dashboard-error" role="alert"><span>{error}</span><button onClick={()=>void load()}>Try again</button></div>}
  <div className="teacher-dashboard-stat-grid">{metrics.map(m=><article className="teacher-dashboard-stat" key={m.label}><div className={'teacher-dashboard-stat-icon '+m.tone}><m.Icon size={19}/></div><div className="teacher-dashboard-stat-copy"><span>{m.label}</span><strong>{loading?'—':m.value.toLocaleString()}</strong><small>{m.detail}</small></div></article>)}</div>
  <div className="teacher-dashboard-quick-actions"><div><b>Quick actions</b><small>Continue with your teaching tasks</small></div>
   <button className="teacher-dashboard-action" onClick={()=>onNavigate('/teacher/exams')}><FilePlus2 size={17}/><span><b>Create examination</b><small>Use AI assistant or manual editor</small></span><ArrowRight size={16}/></button>
   <button className="teacher-dashboard-action" onClick={()=>onNavigate('/teacher/marks-export')}><Activity size={17}/><span><b>View and export marks</b><small>Prepare student results in Excel</small></span><ArrowRight size={16}/></button>
   <button className="teacher-dashboard-action" onClick={()=>onNavigate('/teacher/identity-review')}><Users size={17}/><span><b>Review student identity</b><small>Check pending identity decisions</small></span><ArrowRight size={16}/></button>
  </div>
  <div className="teacher-dashboard-data-grid">
   <section className="teacher-dashboard-panel"><div className="teacher-dashboard-panel-head"><div><h3>Classes overview</h3><p>Student totals grouped by S1–S6.</p></div></div>
    {loading?<div className="teacher-dashboard-empty">Loading classes…</div>:classRows.length?<div className="teacher-dashboard-class-list">{classRows.map(c=><div className="teacher-dashboard-class-row" key={c.id}><span className="teacher-dashboard-class-avatar"><BookOpen size={16}/></span><span className="teacher-dashboard-class-name"><b>{c.name}</b><small>{c.sections} section{c.sections===1?'':'s'}</small></span><strong>{c.students.toLocaleString()} <small>students</small></strong></div>)}</div>:<div className="teacher-dashboard-empty">No classes are available yet. Ask your IT Teacher to set up classes and student records.</div>}
   </section>
   <section className="teacher-dashboard-panel"><div className="teacher-dashboard-panel-head"><div><h3>Your examinations</h3><p>Saved and published examinations.</p></div><button onClick={()=>onNavigate('/teacher/exams')}>Open builder <ArrowRight size={14}/></button></div>
    {loading?<div className="teacher-dashboard-empty">Loading examinations…</div>:exams.length?<div className="teacher-dashboard-exam-list">{exams.slice(0,6).map(e=><div className="teacher-dashboard-exam-row" key={e.id}><span className="teacher-dashboard-exam-icon"><ClipboardList size={16}/></span><span className="teacher-dashboard-exam-name"><b>{e.title}</b><small>{e.questionCount} questions · {e.assignedStudents} students · {e.durationMinutes} min</small></span><span className={'teacher-dashboard-status '+(e.status==='published'?'published':'draft')}>{e.status==='published'?'Published':'Draft'}</span></div>)}</div>:<div className="teacher-dashboard-empty">You have not created an examination yet. Start with the AI Exam Assistant.</div>}
   </section>
  </div>
 </div>;
}
