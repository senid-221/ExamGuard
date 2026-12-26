import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarDays, CheckCircle2, ClipboardList, GraduationCap, Users, CircleHelp } from 'lucide-react';
import { GentelellaAnalytics } from './GentelellaAnalytics';

type SchoolClass = { id: string; name: string; grade: number; section: string | null; parentId: string | null; studentCount: number };
type Exam = { id: string; title: string; status: string; durationMinutes: number; totalPoints: number; assignedStudents: number; questionCount: number };

export function TeacherDashboardHome({ accessToken, fullName }: {
  accessToken: string;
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
    { label: 'Total students', value: totalStudents, note: '', Icon: Users },
    { label: 'Class groups', value: classRows.length, note: classes.length + ' ', Icon: GraduationCap },
    { label: 'Examinations', value: exams.length, note: drafts + ' ', Icon: ClipboardList },
    { label: 'Published exams', value: published, note: '', Icon: CheckCircle2 }
  ];

  return (
    <div className="teacher-dashboard-overview teacher-dashboard-animated">
      <div className="teacher-dashboard-page-head">
        <h1>{fullName ? 'Welcome back, ' + fullName.split(' ')[0] : 'Teacher dashboard'}</h1>
      </div>

      {error && <div className="teacher-dashboard-error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}>Try again</button></div>}

      <section className="teacher-dashboard-metrics eg-dashboard-reveal" aria-label="Teaching overview">
        {metrics.map(metric => (
          <article className="teacher-dashboard-metric-card card" key={metric.label}>
            <div className="teacher-dashboard-metric-top"><span>{metric.label}</span><metric.Icon size={17} /></div>
            <strong>{loading ? '—' : metric.value.toLocaleString()}</strong>
          </article>
        ))}
      </section>

      <GentelellaAnalytics classes={classRows.map(item => ({ name: item.name, students: item.students }))} published={published} drafts={drafts} loading={loading} />

      <div className="teacher-dashboard-content-grid eg-dashboard-reveal">
        <section className="teacher-dashboard-panel teacher-dashboard-classes-panel card">
          <div className="teacher-dashboard-panel-head">
            <div><h2>Classes overview</h2></div>
            <span className="teacher-dashboard-count">{loading ? '—' : classRows.length}</span>
          </div>
          {loading ? <div className="teacher-dashboard-empty">Loading classes…</div> :
            classRows.length ? (
              <div className="teacher-dashboard-table-wrap">
                <table className="teacher-dashboard-table">
                  <thead><tr><th>CLASS GROUP</th><th>SECTIONS</th><th>STUDENTS</th></tr></thead>
                  <tbody>{classRows.map(item => (
                    <tr key={item.id}>
                      <td><span className="teacher-dashboard-table-title"><span className="teacher-dashboard-table-icon"><BookOpen size={16}/></span><b>{item.name}</b></span></td>
                      <td>{item.sections}</td>
                      <td><strong>{item.students.toLocaleString()}</strong></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <div className="teacher-dashboard-empty"><CircleHelp size={22}/><b>No classes assigned</b><span>Ask your IT Teacher to set up your classes and student records.</span></div>}
        </section>

        <section className="teacher-dashboard-panel teacher-dashboard-exams-panel card">
          <div className="teacher-dashboard-panel-head">
            <div><h2>Recent examinations</h2></div>
          </div>
          {loading ? <div className="teacher-dashboard-empty">Loading examinations…</div> :
            exams.length ? (
              <div className="teacher-dashboard-recent-list">
                {exams.slice(0, 6).map(exam => (
                  <div className="teacher-dashboard-recent-item" key={exam.id}>
                    <span className="teacher-dashboard-recent-icon"><CalendarDays size={16}/></span>
                    <span className="teacher-dashboard-recent-copy"><b>{exam.title}</b><small>{exam.questionCount} questions <i>·</i> {exam.assignedStudents} students <i>·</i> {exam.durationMinutes} min</small></span>
                    <span className={'teacher-dashboard-status ' + (exam.status === 'published' ? 'published' : 'draft')}>{exam.status === 'published' ? 'Published' : 'Draft'}</span>
                  </div>
                ))}
              </div>
            ) : <div className="teacher-dashboard-empty"><ClipboardList size={22}/><b>No examinations yet</b><span>Create your first examination with the AI Exam Assistant.</span></div>}
        </section>
      </div>
    </div>
  );
}
