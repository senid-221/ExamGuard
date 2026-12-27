import { useCallback, useEffect, useState } from 'react';
import { Users, GraduationCap, Search, RefreshCw, BookOpen } from 'lucide-react';

type SchoolClass = { id:string; name:string; grade:number; section:string|null; parentId:string|null; studentCount:number };
export function TeacherClassesWorkspace({ accessToken }: { accessToken:string }) {
  const [classes,setClasses]=useState<SchoolClass[]>([]);
  const [query,setQuery]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const API=(import.meta.env.VITE_API_URL||'').replace(/\/$/,'');
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const response=await fetch(API+'/api/teacher-workspace/options',{headers:{Authorization:'Bearer '+accessToken}});
      const data=await response.json().catch(()=>({}));
      if(!response.ok) throw new Error(data.message||data.error||'Could not load your classes.');
      setClasses(Array.isArray(data.classes)?data.classes:[]);
    }catch(e){setError(e instanceof Error?e.message:'Could not load classes.');}
    finally{setLoading(false);}
  },[API,accessToken]);
  useEffect(()=>{void load();},[load]);
  const rows=classes.filter(x=>!x.parentId).map(parent=>{
    const sections=classes.filter(x=>x.parentId===parent.id);
    return {...parent,sections,learners:sections.length?sections.reduce((n,s)=>n+Number(s.studentCount||0),0):Number(parent.studentCount||0)};
  }).filter(x=>x.name.toLowerCase().includes(query.toLowerCase()));
  const learners=rows.reduce((n,x)=>n+x.learners,0);
  return <div className="edu-classes-page">
    <div className="edu-classes-intro"><div><span className="edu-kicker">YOUR TEACHING GROUPS</span><h2>Classes & Learners</h2><p>View the classes assigned to you and the number of learners in each group.</p></div><button className="edu-button edu-button-light" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>{loading?'Refreshing':'Refresh'}</button></div>
    <div className="edu-class-summary"><div><Users/><span>Classes</span><b>{loading?'—':rows.length}</b></div><div><GraduationCap/><span>Learners</span><b>{loading?'—':learners.toLocaleString()}</b></div><div><BookOpen/><span>Sections</span><b>{loading?'—':rows.reduce((n,x)=>n+x.sections.length,0)}</b></div></div>
    <div className="edu-panel edu-class-directory"><div className="edu-panel-heading"><div><h2>My classes</h2><p>Choose a class to review its structure.</p></div><label className="edu-search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search classes"/></label></div>
    {error&&<div className="edu-error" role="alert">{error}<button onClick={()=>void load()}>Try again</button></div>}
    {loading?<div className="edu-loading"><span className="edu-spinner"/>Loading your classes…</div>:rows.length?<div className="edu-directory-grid">{rows.map(item=><article className="edu-directory-card" key={item.id}><div className="edu-directory-icon"><GraduationCap size={21}/></div><div className="edu-directory-title"><h3>{item.name}</h3><span>{item.sections.length} {item.sections.length===1?'section':'sections'}</span></div><strong>{item.learners.toLocaleString()} <small>learners</small></strong>{item.sections.length>0&&<div className="edu-section-list">{item.sections.map(section=><span key={section.id}>{section.name}<b>{Number(section.studentCount||0)} learners</b></span>)}</div>}</article>)}</div>:<div className="edu-empty"><Users size={24}/><b>No classes found</b><span>{query?'Try another search.':'Your IT Teacher has not assigned classes to you yet.'}</span></div>}
    </div>
  </div>;
}
