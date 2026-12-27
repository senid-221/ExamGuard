import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BookOpen, CalendarDays, CheckCircle2, ClipboardList, GraduationCap, Users, Sparkles, Plus } from 'lucide-react';

type SchoolClass = { id: string; name: string; grade: number; section: string | null; parentId: string | null; studentCount: number };
type Exam = { id: string; title: string; status: string; durationMinutes: number; totalPoints: number; assignedStudents: number; questionCount: number };

export function TeacherDashboardHome({ accessToken, fullName, onNavigate }: {
  accessToken: string;
  fullName?: string;
  onNavigate: (path: string) => void;
}) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = { Authorization: 'Bearer ' + accessToken };
      const [classResponse, examResponse] = await Promise.all([
        fetch(API + '/api/teacher-workspace/options', { headers }),
        fetch(API + '/api/teacher-exams', { headers })
      ]);
      const [classData, examData] = await Promise.all([
        classResponse.json().catch(() => ({})),
        examResponse.json().catch(() => ({}))
      ]);
      if (!classResponse.ok) throw new Error(classData.message || classData.error || 'Could not load your classes.');
      if (!examResponse.ok) throw new Error(examData.message || examData.error || 'Could not load your examinations.');
      setClasses(Array.isArray(classData.classes) ? classData.classes : []);
      setExams(Array.isArray(examData.exams) ? examData.exams : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the teacher dashboard.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, API]);

  useEffect(() => { void load(); }, [load]);

  const classRows = useMemo(() => classes
    .filter(item => !item.parentId)
    .map(parent => {
      const sections = classes.filter(item => item.parentId === parent.id);
      return {
        ...parent,
        sections: sections.length,
        students: sections.length ? sections.reduce((total, section) => total + Number(section.studentCount || 0), 0) : Number(parent.studentCount || 0)
      };
    }), [classes]);

  const totalStudents = useMemo(
    () => classes.filter(item => !item.parentId).reduce((total, parent) => {
      const sections = classes.filter(item => item.parentId === parent.id);
      return total + (sections.length
        ? sections.reduce((sum, section) => sum + Number(section.studentCount || 0), 0)
        : Number(parent.studentCount || 0));
    }, 0),
    [classes]
  );
  const published = exams.filter(exam => exam.status === 'published').length;
  const drafts = exams.filter(exam => exam.status === 'draft').length;
  const metrics = [
    { label: 'Students', value: totalStudents, detail: 'Across your classes', Icon: Users, tone: 'blue' },
    { label: 'Classes', value: classRows.length, detail: 'Assigned to you', Icon: GraduationCap, tone: 'violet' },
    { label: 'Examinations', value: exams.length, detail: 'Created by you', Icon: ClipboardList, tone: 'navy' },
    { label: 'Published', value: published, detail: drafts + ' drafts to review', Icon: CheckCircle2, tone: 'green' }
  ];

  return (
    <div className="teacher-dashboard-overview teacher-dashboard-animated eg-teacher-home">
      <header className="eg-teacher-welcome">
        <div className="eg-teacher-welcome-copy">
          <span className="eg-teacher-eyebrow">TEACHER WORKSPACE</span>
          <h1>{fullName ? 'Good morning, ' + fullName.split(' ')[0] : 'Welcome to your dashboard'}</h1>
          <p>Manage your lessons, classes and examinations from one place.</p>
        </div>
        <div className="eg-teacher-welcome-actions">
          <button type="button" className="eg-teacher-btn secondary" onClick={() => void load()} disabled={loading}><CalendarDays size={16}/>{loading ? 'Refreshing…' : 'Refresh'}</button>
          <button type="button" className="eg-teacher-btn primary" onClick={() => onNavigate('/teacher/exams')}><Plus size={17}/>New exam</button>
        </div>
      </header>

      {error && <div className="teacher-dashboard-error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}>Try again</button></div>}

      <section className="eg-teacher-metrics" aria-label="Teaching overview">
        {metrics.map(metric => (
          <article className={`eg-teacher-metric ${metric.tone}`} key={metric.label}>
            <div className="eg-teacher-metric-top"><span>{metric.label}</span><span className="eg-teacher-metric-icon"><metric.Icon size={18}/></span></div>
            <strong>{loading ? '—' : metric.value.toLocaleString()}</strong>
            <small>{loading ? 'Loading your data…' : metric.detail}</small>
          </article>
        ))}
      </section>

      <section className="eg-teacher-ai-callout">
        <div className="eg-teacher-ai-icon"><Sparkles size={22}/></div>
        <div className="eg-teacher-ai-copy"><span>EXAMGUARD AI</span><h2>Plan smarter with AI Studio</h2><p>Create lesson plans, quizzes, research briefs and exam drafts, then send exam drafts to Exam Editor.</p></div>
        <button type="button" onClick={() => onNavigate('/teacher/ai-studio')}>Open AI Studio <ArrowUpRight size={16}/></button>
      </section>

      <div className="eg-teacher-content-grid">
        <section className="eg-teacher-panel">
          <div className="eg-teacher-panel-head"><div><h2>Classes & learners</h2><p>Your assigned class groups and student totals.</p></div><span>{loading ? '—' : classRows.length}</span></div>
          {loading ? <div className="teacher-dashboard-empty">Loading classes…</div> :
            classRows.length ? <div className="eg-teacher-class-list">{classRows.slice(0, 6).map(item => (
              <div className="eg-teacher-class-row" key={item.id}>
                <span className="eg-teacher-class-icon"><BookOpen size={17}/></span>
                <span className="eg-teacher-class-copy"><b>{item.name}</b><small>{item.sections} {item.sections === 1 ? 'section' : 'sections'}</small></span>
                <strong>{item.students.toLocaleString()} <small>students</small></strong>
              </div>
            ))}</div> : <div className="teacher-dashboard-empty"><Users size={22}/><b>No classes assigned</b><span>Ask your IT Teacher to set up your classes and student records.</span></div>}
        </section>

        <section className="eg-teacher-panel">
          <div className="eg-teacher-panel-head"><div><h2>Recent examinations</h2><p>Continue working on your latest exam drafts.</p></div><button type="button" onClick={() => onNavigate('/teacher/my-exams')}>View all <ArrowUpRight size={15}/></button></div>
          {loading ? <div className="teacher-dashboard-empty">Loading examinations…</div> :
            exams.length ? <div className="eg-teacher-exam-list">{exams.slice(0, 6).map(exam => (
              <div className="eg-teacher-exam-row" key={exam.id}>
                <span className="eg-teacher-exam-icon"><ClipboardList size={17}/></span>
                <span className="eg-teacher-exam-copy"><b>{exam.title}</b><small>{exam.questionCount} questions · {exam.assignedStudents} students · {exam.durationMinutes} min</small></span>
                <span className={`eg-teacher-status ${exam.status === 'published' ? 'published' : 'draft'}`}>{exam.status === 'published' ? 'Published' : 'Draft'}</span>
              </div>
            ))}</div> : <div className="teacher-dashboard-empty"><ClipboardList size={22}/><b>No examinations yet</b><span>Create your first examination with the AI Exam Assistant.</span><button type="button" className="eg-teacher-inline-link" onClick={() => onNavigate('/teacher/ai-studio')}>Start with AI Studio <ArrowUpRight size={14}/></button></div>}
        </section>
      </div>
    </div>
  );
}
