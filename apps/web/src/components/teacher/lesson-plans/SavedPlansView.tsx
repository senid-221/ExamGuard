import { useMemo, useState } from 'react';
import { Copy, FileDown, FolderOpen, Plus, Printer, Search, Trash2 } from 'lucide-react';
import type { LessonPlan } from '../../../teacher/types';

export function SavedPlansView({plans,activePlanId,busy,onNew,onOpen,onDuplicate,onExportPdf,onExportWord,onDelete}:{plans:LessonPlan[];activePlanId:string;busy:boolean;onNew:()=>void;onOpen:(plan:LessonPlan)=>void;onDuplicate:(plan:LessonPlan)=>void;onExportPdf:(plan:LessonPlan)=>void;onExportWord:(plan:LessonPlan)=>void;onDelete:(plan:LessonPlan)=>void}) {
  const [query,setQuery]=useState('');
  const filtered=useMemo(()=>{const q=query.trim().toLocaleLowerCase();return plans.filter(p=>!q||[p.title,p.subject,p.classLevel,p.schoolName??'',p.term].some(v=>String(v??'').toLocaleLowerCase().includes(q)));},[plans,query]);
  return <aside className="tg-list-panel tg-no-print" aria-label="Saved lesson plans">
    <div className="tg-list-head"><div><strong style={{fontSize:13.5}}>Saved Plans ({plans.length})</strong><div className="tg-meta">Search, reopen, duplicate or export</div></div><button type="button" className="tg-btn tg-btn-primary" style={{minHeight:32,padding:'4px 10px'}} onClick={onNew}><Plus size={14}/> New</button></div>
    <label className="tg-field"><span className="tg-meta">Find a lesson plan</span><div className="tg-row" style={{gap:6}}><Search size={15}/><input type="search" className="tg-input" aria-label="Search saved lesson plans" placeholder="Title, subject, class or school…" value={query} onChange={e=>setQuery(e.target.value)}/></div></label>
    {filtered.length===0?<div className="tg-empty" style={{padding:24}}><span className="tg-meta">{plans.length?'No plans match your search.':'No saved plans yet.'}</span></div>:filtered.map(plan=><article key={plan.id} className={activePlanId===plan.id?'tg-list-item active':'tg-list-item'} style={{display:'grid',gap:7}}>
      <button type="button" style={{display:'flex',flexDirection:'column',textAlign:'left',background:'transparent',border:0,color:'inherit',cursor:'pointer',minWidth:0}} onClick={()=>onOpen(plan)}><strong>{plan.title||'Untitled lesson plan'}</strong><span>{plan.subject} · {plan.classLevel} · {plan.durationMinutes} min</span><span className="tg-meta">{plan.term} · {plan.date} · {plan.status==='ready'?'Ready':'Draft'}</span></button>
      <div className="tg-row" style={{flexWrap:'wrap',gap:5}}>
        <button type="button" className="tg-btn tg-btn-ghost" onClick={()=>onOpen(plan)}><FolderOpen size={13}/> Open</button>
        <button type="button" className="tg-btn tg-btn-ghost" disabled={busy} onClick={()=>onDuplicate(plan)}><Copy size={13}/> Copy</button>
        <button type="button" className="tg-btn tg-btn-ghost" onClick={()=>onExportPdf(plan)} title="Print or save as PDF"><Printer size={13}/> PDF</button>
        <button type="button" className="tg-btn tg-btn-ghost" onClick={()=>onExportWord(plan)} title="Export Word"><FileDown size={13}/> Word</button>
        <button type="button" className="tg-btn tg-btn-ghost" disabled={busy} onClick={()=>onDelete(plan)} title="Delete lesson plan"><Trash2 size={13}/></button>
      </div>
    </article>)}
  </aside>;
}
