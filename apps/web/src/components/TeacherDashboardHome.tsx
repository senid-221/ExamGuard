import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ArrowRight, BookOpen, CalendarCheck, ClipboardList, FilePlus2, GraduationCap, RefreshCw, Users } from 'lucide-react';

type SchoolClass = { id: string; name: string; grade: number; section: string | null; parentId: string | null; studentCount: number };
type Exam = { id: string; title: string; status: string; durationMinutes: number; totalPoints: number; assignedStudents: number; questionCount: number };

export function TeacherDashboardHome({ accessToken, onNavigate, fullName }: {
  accessToken: string;
  onNavigate: (path: string) => void;
  fullName?: string;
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
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  const classRows = useMemo(() => classes
    .filter(item => !item.parentId)
    .map(parent => {
      const sections = classes.filter(item => item.parentId === parent.id);
      return {
        ...parent,
        sections: sections.length,
        students: Number(parent.studentCount || 0) + sections.reduce((total, section) => total + Number(section.studentCount || 0), 0)
      };
    }), [classes]);

  const totalStudents = useMemo(
    () => classes.reduce((total, item) => total + Number(item.studentCount || 0), 0),
    [classes]
  );
  const published = exams.filter(exam => exam.status === 'published').length;
  const drafts = exams.filter(exam => exam.status === 'draft').length;
  const metrics = [
    { label: 'Students', value: totalStudents, note: 'In your assigned classes', Icon: Users, tone: 'blue' },
    { label: 'Class groups', value: classRows.length, note: classes.length + ' groups and sections', Icon: GraduationCap, tone: 'violet' },
    { label: 'Examinations', value: exams.length, note: drafts + ' saved drafts', Icon: ClipboardList, tone: 'cyan' },
    { label: 'Published exams', value: published, note: 'Available to assigned students', Icon: CalendarCheck, tone: 'green' }
  ];

  return (
    <div className="teacher-dashboard-overview">
      <div className="teacher-dashboard-welcome">
        <div className="teacher-dashboard-welcome-copy">
          <span className="teacher-dashboard-eyebrow">TEACHER WORKSPACE</span>
          <h2>{fullName ? 'Welcome back, ' + fullName.split(' ')[0] : 'Your teaching workspace'}</h2>
          <p>Track your classes, prepare examinations and follow student activity from one place.</p>
        </div>
        <button type="button" className="teacher-dashboard-refresh" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'teacher-dashboard-spin' : ''} />
          {loading ? 'Updating' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="teacher-dashboard-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>Try again</button>
        </div>
      )}

      <div className="teacher-dashboard-stat-grid">
        {metrics.map(metric => (
          <article className="teacher-dashboard-stat" key={metric.label}>
            <div className={'teacher-dashboard-stat-icon ' + metric.tone}><metric.Icon size={20} /></div>
            <div className="teacher-dashboard-stat-copy">
              <span>{metric.label}</span>
              <strong>{loading ? '—' : metric.value.toLocaleString()}</strong>
              <small>{metric.note}</small>
            </div>
          </article>
        ))}
      </div>

      <section className="teacher-dashboard-quick-section" aria-labelledby="teacher-quick-actions-title">
        <div className="teacher-dashboard-section-heading">
          <div><h3 id="teacher-quick-actions-title">Quick actions</h3><p>Go straight to the task you need.</p></div>
        </div>
        <div className="teacher-dashboard-quick-actions">
          <button type="button" className="teacher-dashboard-action primary-action" onClick={() => onNavigate('/teacher/exams')}>
            <span className="teacher-dashboard-action-icon"><FilePlus2 size={19} /></span>
            <span><b>Create examination</b><small>Use the AI assistant or manual editor</small></span>
            <ArrowRight size={17} />
          </button>
          <button type="button" className="teacher-dashboard-action" onClick={() => onNavigate('/teacher/marks-export')}>
            <span className="teacher-dashboard-action-icon"><Activity size={19} /></span>
            <span><b>View and export marks</b><small>Review results and prepare Excel reports</small></span>
            <ArrowRight size={17} />
          </button>
          <button type="button" className="teacher-dashboard-action" onClick={() => onNavigate('/teacher/identity-review')}>
            <span className="teacher-dashboard-action-icon"><Users size={19} /></span>
            <span><b>Review student identity</b><small>Resolve pending identity checks</small></span>
            <ArrowRight size={17} />
          </button>
        </div>
      </section>

      <div className="teacher-dashboard-data-grid">
        <section className="teacher-dashboard-panel">
          <div className="teacher-dashboard-panel-head">
            <div><h3>Classes overview</h3><p>Your S1–S6 class groups and registered students.</p></div>
            <span className="teacher-dashboard-count">{loading ? '—' : classRows.length}</span>
          </div>
          {loading ? <div className="teacher-dashboard-empty">Loading classes…</div> :
            classRows.length ? (
              <div className="teacher-dashboard-class-list">
                {classRows.map(item => (
                  <div className="teacher-dashboard-class-row" key={item.id}>
                    <span className="teacher-dashboard-class-avatar"><BookOpen size={18} /></span>
                    <span className="teacher-dashboard-class-name"><b>{item.name}</b><small>{item.sections} section{item.sections === 1 ? '' : 's'}</small></span>
                    <strong>{item.students.toLocaleString()} <small>students</small></strong>
                  </div>
                ))}
              </div>
            ) : <div className="teacher-dashboard-empty">No classes are assigned yet. Ask your IT Teacher to set up classes and student records.</div>}
        </section>

        <section className="teacher-dashboard-panel">
          <div className="teacher-dashboard-panel-head">
            <div><h3>Your examinations</h3><p>Recently created examinations and their status.</p></div>
            <button type="button" onClick={() => onNavigate('/teacher/exams')}>Open builder <ArrowRight size={15} /></button>
          </div>
          {loading ? <div className="teacher-dashboard-empty">Loading examinations…</div> :
            exams.length ? (
              <div className="teacher-dashboard-exam-list">
                {exams.slice(0, 6).map(exam => (
                  <div className="teacher-dashboard-exam-row" key={exam.id}>
                    <span className="teacher-dashboard-exam-icon"><ClipboardList size={18} /></span>
                    <span className="teacher-dashboard-exam-name"><b>{exam.title}</b><small>{exam.questionCount} questions <i>·</i> {exam.assignedStudents} students <i>·</i> {exam.durationMinutes} min</small></span>
                    <span className={'teacher-dashboard-status ' + (exam.status === 'published' ? 'published' : 'draft')}>{exam.status === 'published' ? 'Published' : 'Draft'}</span>
                  </div>
                ))}
              </div>
            ) : <div className="teacher-dashboard-empty">You have not created an examination yet. Start with the AI Exam Assistant.</div>}
        </section>
      </div>
    </div>
  );
}
