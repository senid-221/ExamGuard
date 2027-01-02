import { useEffect, useState } from 'react';
import { BookOpen, Plus, Save, Trash2, UserRound, X } from 'lucide-react';
import { RWANDA_PROVINCES, getRwandaDistricts } from './TeguraRwandaLocations';
import { useTeacherFeedback } from '../TeacherFeedbackContext';

export type TeguraTeacherProfile = {
  fullName: string; contact: string; schoolName: string; schoolProvince: string;
  schoolDistrict: string; schoolSector: string; defaultClass: string; defaultTerm: string;
};
export type TeguraCustomSubject = {
  id: string; name: string; classLevel: string; language: string; bookTitle: string;
  publisher: string; unitNo: string; unitTitle: string; keyCompetence: string;
  lessonNo: string; lessonTitle: string; topics: string; pages: string; defaultMaterials: string;
};
const PROFILE_KEY='examguard_tegura_teacher_profile_v1';
const SUBJECTS_KEY='examguard_tegura_custom_subjects_v1';
const defaultProfile:TeguraTeacherProfile={fullName:'',contact:'',schoolName:'',schoolProvince:'',schoolDistrict:'',schoolSector:'',defaultClass:'S1',defaultTerm:'Term 1'};
const readJson=<T,>(key:string,fallback:T):T=>{try{const value=localStorage.getItem(key);return value?JSON.parse(value) as T:fallback;}catch{return fallback;}};

export function loadTeguraProfile(){return readJson(PROFILE_KEY,defaultProfile);}
export function loadTeguraSubjects(){return readJson<TeguraCustomSubject[]>(SUBJECTS_KEY,[]);}

export function TeguraProfileSubjects({onOpenBookLibrary,onSubjectsChange}:{onOpenBookLibrary:()=>void;onSubjectsChange:(subjects:TeguraCustomSubject[])=>void}) {
  const [profile,setProfile]=useState<TeguraTeacherProfile>(()=>loadTeguraProfile());
  const [subjects,setSubjects]=useState<TeguraCustomSubject[]>(()=>loadTeguraSubjects());
  const [editing,setEditing]=useState<TeguraCustomSubject|null>(null);
  const [form,setForm]=useState<Omit<TeguraCustomSubject,'id'>>({name:'',classLevel:'S1',language:'English',bookTitle:'',publisher:'',unitNo:'',unitTitle:'',keyCompetence:'',lessonNo:'',lessonTitle:'',topics:'',pages:'',defaultMaterials:''});
  const [notice,setNotice]=useState('');
  const {confirm}=useTeacherFeedback();
  useEffect(()=>{onSubjectsChange(subjects);},[subjects,onSubjectsChange]);
  const saveProfile=()=>{try{localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));setNotice('Teacher profile saved on this device.');}catch{setNotice('Could not save profile in this browser. Check available storage and try again.');}};
  const saveSubject=()=>{if(!form.name.trim()){setNotice('Enter the custom subject name.');return;}if(subjects.some(s=>s.id!==editing?.id&&s.name.trim().toLocaleLowerCase()===form.name.trim().toLocaleLowerCase()&&s.classLevel===form.classLevel)){setNotice('A subject with this name already exists for this class.');return;}const next=editing?subjects.map(s=>s.id===editing.id?{...form,id:editing.id}:s):[{...form,id:globalThis.crypto?.randomUUID?.()??String(Date.now())},...subjects];try{localStorage.setItem(SUBJECTS_KEY,JSON.stringify(next));setSubjects(next);setEditing(null);setForm({name:'',classLevel:'S1',language:'English',bookTitle:'',publisher:'',unitNo:'',unitTitle:'',keyCompetence:'',lessonNo:'',lessonTitle:'',topics:'',pages:'',defaultMaterials:''});setNotice('Custom subject saved.');}catch{setNotice('Could not save custom subject in this browser. Check available storage and try again.');}};
  const editSubject=(s:TeguraCustomSubject)=>{setEditing(s);const {id,...rest}=s;setForm(rest);};
  const deleteSubject=async(id:string)=>{const subject=subjects.find(s=>s.id===id);const ok=await confirm({title:`Delete ${subject?.name||'this subject'}?`,message:'This custom subject will be removed from this browser. This action cannot be undone.',confirmLabel:'Yes, delete',cancelLabel:'Cancel',tone:'danger'});if(!ok)return;const next=subjects.filter(s=>s.id!==id);try{localStorage.setItem(SUBJECTS_KEY,JSON.stringify(next));setSubjects(next);if(editing?.id===id)setEditing(null);setNotice('Custom subject deleted.');}catch{setNotice('Could not delete this subject because browser storage is unavailable.');}};
  const profileField=(label:keyof TeguraTeacherProfile,title:string)=><label className="tg-field"><span className="tg-label">{title}</span><input className="tg-input" value={profile[label]} onChange={e=>setProfile(p=>({...p,[label]:e.target.value}))}/></label>;
  const field=(key:keyof Omit<TeguraCustomSubject,'id'>,label:string)=><label className="tg-field"><span className="tg-label">{label}</span><input className="tg-input" value={form[key]} onChange={e=>setForm(p=>({...p,[key]:e.target.value}))}/></label>;
  return <div className="tg-stack">
    <section className="tg-card tg-stack">
      <div className="tg-row-between"><div><h2 className="tg-section-title"><UserRound size={17}/> Teacher profile</h2><p className="tg-meta">Profile details used to prefill your lesson plans. Saved locally in this browser.</p></div><button className="tg-btn tg-btn-primary" type="button" onClick={saveProfile}><Save size={14}/> Save profile</button></div>
      <div className="tg-grid-3">{profileField('fullName','Teacher full name')}{profileField('contact','Contact')}{profileField('schoolName','School name')}
        <label className="tg-field"><span className="tg-label">Province</span><select className="tg-select" value={profile.schoolProvince} onChange={e=>setProfile(p=>({...p,schoolProvince:e.target.value,schoolDistrict:''}))}><option value="">Select province…</option>{RWANDA_PROVINCES.map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="tg-field"><span className="tg-label">District</span><select className="tg-select" value={profile.schoolDistrict} disabled={!profile.schoolProvince} onChange={e=>setProfile(p=>({...p,schoolDistrict:e.target.value}))}><option value="">Select district…</option>{getRwandaDistricts(profile.schoolProvince).map(x=><option key={x}>{x}</option>)}</select></label>{profileField('schoolSector','Sector')}
        <label className="tg-field"><span className="tg-label">Default class</span><select className="tg-select" value={profile.defaultClass} onChange={e=>setProfile(p=>({...p,defaultClass:e.target.value}))}>{['P1','P2','P3','P4','P5','P6','S1','S2','S3','S4','S5','S6'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="tg-field"><span className="tg-label">Default term</span><select className="tg-select" value={profile.defaultTerm} onChange={e=>setProfile(p=>({...p,defaultTerm:e.target.value}))}>{['Term 1','Term 2','Term 3'].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
    </section>
    <section className="tg-card tg-stack">
      <div className="tg-row-between"><div><h2 className="tg-section-title"><BookOpen size={17}/> My subjects and textbooks</h2><p className="tg-meta">Add custom curriculum subjects and their unit/topic references.</p></div><button type="button" className="tg-btn tg-btn-outline" onClick={onOpenBookLibrary}>Open ExamGuard Textbook Library</button></div>
      <div className="tg-grid-3">{field('name','Custom subject name')}<label className="tg-field"><span className="tg-label">Class / grade</span><select className="tg-select" value={form.classLevel} onChange={e=>setForm(p=>({...p,classLevel:e.target.value}))}>{['P1','P2','P3','P4','P5','P6','S1','S2','S3','S4','S5','S6'].map(x=><option key={x}>{x}</option>)}</select></label><label className="tg-field"><span className="tg-label">Language</span><select className="tg-select" value={form.language} onChange={e=>setForm(p=>({...p,language:e.target.value}))}>{['English','Kinyarwanda','French','Kiswahili'].map(x=><option key={x}>{x}</option>)}</select></label>{field('bookTitle','Book title')}{field('publisher','Publisher')}{field('unitNo','Unit number')}{field('unitTitle','Unit title')}{field('keyCompetence','Key unit competence')}{field('lessonNo','Lesson number')}{field('lessonTitle','Lesson title')}{field('topics','Topics')}{field('pages','Book pages')}{field('defaultMaterials','Default learning materials')}</div>
      <div className="tg-row"><button type="button" className="tg-btn tg-btn-primary" onClick={saveSubject}><Plus size={14}/>{editing?'Update subject':'Add custom subject'}</button>{editing&&<button type="button" className="tg-btn tg-btn-outline" onClick={()=>{setEditing(null);setForm({name:'',classLevel:'S1',language:'English',bookTitle:'',publisher:'',unitNo:'',unitTitle:'',keyCompetence:'',lessonNo:'',lessonTitle:'',topics:'',pages:'',defaultMaterials:''});}}><X size={14}/> Cancel</button>}</div>
      {notice&&<p className="tg-meta" role="status">{notice}</p>}
      {subjects.length===0?<p className="tg-empty">No custom subjects yet. Add a subject above.</p>:<div className="tg-stack">{subjects.map(s=><div key={s.id} className="tg-row-between tg-step-card"><div><strong>{s.name}</strong><div className="tg-meta">{s.classLevel} · {s.language} · {s.bookTitle||'No book title'} {s.unitTitle?'· '+s.unitTitle:''}</div></div><div className="tg-row"><button type="button" className="tg-btn tg-btn-ghost" onClick={()=>editSubject(s)}>Edit</button><button type="button" className="tg-icon-btn danger" aria-label={'Delete '+s.name} onClick={()=>deleteSubject(s.id)}><Trash2 size={14}/></button></div></div>)}</div>}
      <p className="tg-meta">Textbook PDF uploads, AI grounding and document management remain in ExamGuard’s existing Textbook Library. Custom subjects are stored in this browser because the current ExamGuard API does not expose a custom-subject resource type.</p>
    </section>
  </div>;
}
