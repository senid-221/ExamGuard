import { useCallback, useEffect, useState } from 'react';
import { BookOpen, GraduationCap, RefreshCw, Search, Users, UserRound, X } from 'lucide-react';

type SchoolClass = {
  id: string;
  name: string;
  grade: number;
  section: string | null;
  parentId: string | null;
  studentCount: number;
};

export function TeacherClassesWorkspace({ accessToken }: { accessToken: string }) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentRows, setStudentRows] = useState<any[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentProfile, setStudentProfile] = useState<any | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API}/api/teacher-workspace/options`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Could not load classes.');
      }
      setClasses(Array.isArray(data.classes) ? data.classes : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load classes.');
    } finally {
      setLoading(false);
    }
  }, [API, accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadStudents = useCallback(async () => {
    setStudentsLoading(true);
    try {
      const response = await fetch(`${API}/api/teacher-workspace/students?q=${encodeURIComponent(studentQuery)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load students.');
      setStudentRows(Array.isArray(data.students) ? data.students : []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load students.'); }
    finally { setStudentsLoading(false); }
  }, [API, accessToken, studentQuery]);

  const openStudent = useCallback(async (studentId: string) => {
    setProfileLoading(true); setStudentProfile({ loading: true });
    try {
      const response = await fetch(`${API}/api/teacher-workspace/students/${studentId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load student profile.');
      setStudentProfile(data);
    } catch (e) { setStudentProfile(null); setError(e instanceof Error ? e.message : 'Could not load student profile.'); }
    finally { setProfileLoading(false); }
  }, [API, accessToken]);

  useEffect(() => { void loadStudents(); }, [loadStudents]);

  const rows = classes
    .filter((x) => !x.parentId)
    .map((parent) => {
      const sections = classes.filter((x) => x.parentId === parent.id);
      const learners = sections.length
        ? sections.reduce((n, s) => n + Number(s.studentCount || 0), 0)
        : Number(parent.studentCount || 0);
      return { ...parent, sections, learners };
    })
    .filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()));

  const totalLearners = rows.reduce((n, x) => n + x.learners, 0);
  const totalSections = rows.reduce((n, x) => n + x.sections.length, 0);

  return (
    <div className="tg-classes-page">
      <div className="tg-classes-toolbar">
        <div className="tg-classes-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search classes…"
            aria-label="Search classes"
          />
        </div>
        <button
          type="button"
          className="tg-btn tg-btn-outline"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'tg-spin' : ''} />
          {loading ? 'Refreshing' : 'Refresh'}
        </button>
      </div>

      <section className="tg-classes-stats" aria-label="Classes summary">
        <article className="tg-classes-stat">
          <span className="tg-classes-stat-icon" aria-hidden="true">
            <Users size={18} />
          </span>
          <div>
            <span>Classes</span>
            <strong>{loading ? '—' : rows.length}</strong>
          </div>
        </article>
        <article className="tg-classes-stat">
          <span className="tg-classes-stat-icon" aria-hidden="true">
            <GraduationCap size={18} />
          </span>
          <div>
            <span>Learners</span>
            <strong>{loading ? '—' : totalLearners.toLocaleString()}</strong>
          </div>
        </article>
        <article className="tg-classes-stat">
          <span className="tg-classes-stat-icon" aria-hidden="true">
            <BookOpen size={18} />
          </span>
          <div>
            <span>Sections</span>
            <strong>{loading ? '—' : totalSections}</strong>
          </div>
        </article>
      </section>

      <section className="tg-classes-panel">
        <div className="tg-classes-panel-head">
          <h2>My Classes</h2>
        </div>

        {error && (
          <div className="tg-classes-error" role="alert">
            <span>{error}</span>
            <button type="button" className="tg-btn tg-btn-outline" onClick={() => void load()}>
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="tg-classes-empty">
            <RefreshCw size={22} className="tg-spin" />
            <span>Loading classes…</span>
          </div>
        ) : rows.length > 0 ? (
          <div className="tg-classes-grid">
            {rows.map((item) => (
              <article className="tg-classes-card" key={item.id}>
                <div className="tg-classes-card-head">
                  <span className="tg-classes-card-icon" aria-hidden="true">
                    <GraduationCap size={20} />
                  </span>
                  <div className="tg-classes-card-title">
                    <h3>{item.name}</h3>
                    <span>
                      {item.sections.length}{' '}
                      {item.sections.length === 1 ? 'section' : 'sections'}
                    </span>
                  </div>
                  <div className="tg-classes-card-count">
                    <strong>{item.learners.toLocaleString()}</strong>
                    <small>learners</small>
                  </div>
                </div>

                {item.sections.length > 0 && (
                  <div className="tg-classes-sections">
                    {item.sections.map((section) => (
                      <div className="tg-classes-section-row" key={section.id}>
                        <span>{section.name}</span>
                        <b>{Number(section.studentCount || 0)}</b>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="tg-classes-empty">
            <Users size={26} />
            <b>No classes found</b>
          </div>
        )}
      </section>

      <section className="tg-classes-panel tg-student-directory">
        <div className="tg-classes-panel-head"><div><h2>Students</h2><p>Numbered student register. Select a student to open their full academic and exam profile.</p></div></div>
        <div className="tg-classes-toolbar"><div className="tg-classes-search"><Search size={16}/><input type="search" value={studentQuery} onChange={e => setStudentQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void loadStudents(); }} placeholder="Search by name or SDMS code…" aria-label="Search students"/></div><button type="button" className="tg-btn tg-btn-outline" onClick={() => void loadStudents()} disabled={studentsLoading}><RefreshCw size={15} className={studentsLoading ? 'tg-spin' : ''}/>{studentsLoading ? 'Loading' : 'Search students'}</button></div>
        {studentsLoading ? <div className="tg-classes-empty">Loading students…</div> : studentRows.length ? <div className="tg-student-table-wrap"><table className="tg-student-table"><thead><tr><th>No.</th><th>Student</th><th>SDMS Code</th><th>Class</th><th>Status</th><th>Details</th></tr></thead><tbody>{studentRows.map(student => <tr key={student.id}><td>{student.number}</td><td><b>{student.fullName}</b></td><td>{student.sdmsCode || '—'}</td><td>{student.className || '—'}</td><td>{student.isActive ? 'Active' : 'Inactive'}</td><td><button type="button" className="tg-btn tg-btn-outline" onClick={() => void openStudent(student.id)}><UserRound size={14}/> View profile</button></td></tr>)}</tbody></table></div> : <div className="tg-classes-empty"><Users size={24}/><b>No students loaded</b><span>Search to view the student register.</span></div>}
      </section>

      {studentProfile && <section className="tg-classes-panel tg-student-profile" role="dialog" aria-modal="true" aria-label="Student full profile">
        <div className="tg-classes-panel-head"><div><h2>Student full profile</h2><p>Personal account, examination history and integrity review.</p></div><button type="button" className="tg-btn tg-btn-outline" onClick={() => setStudentProfile(null)}><X size={15}/> Close</button></div>
        {profileLoading ? <div className="tg-classes-empty">Loading student profile…</div> : <>
          <div className="tg-student-profile-heading"><span className="tg-classes-card-icon"><UserRound size={24}/></span><div><h3>{studentProfile.student?.fullName}</h3><span>SDMS: {studentProfile.student?.sdmsCode || '—'} · {studentProfile.student?.className || 'No class'} {studentProfile.student?.section || ''}</span></div><b>{studentProfile.student?.isActive ? 'Active' : 'Inactive'}</b></div>
          <div className="tg-classes-stats"><article className="tg-classes-stat"><div><span>Assigned exams</span><strong>{studentProfile.summary?.assigned ?? 0}</strong></div></article><article className="tg-classes-stat"><div><span>Attempted</span><strong>{studentProfile.summary?.attempted ?? 0}</strong></div></article><article className="tg-classes-stat"><div><span>Submitted</span><strong>{studentProfile.summary?.submitted ?? 0}</strong></div></article><article className="tg-classes-stat"><div><span>Auto-submitted</span><strong>{studentProfile.summary?.auto_submitted ?? 0}</strong></div></article><article className="tg-classes-stat"><div><span>Missed exams</span><strong>{studentProfile.summary?.missed ?? 0}</strong></div></article><article className="tg-classes-stat"><div><span>Average score</span><strong>{Number(studentProfile.summary?.averagePercent || 0).toFixed(1)}%</strong></div></article></div>
          <h3>Account details</h3><div className="tg-student-details-grid"><div><b>Email</b><span>{studentProfile.student?.email || '—'}</span></div><div><b>Grade</b><span>{studentProfile.student?.grade ?? '—'}</span></div><div><b>Registered</b><span>{studentProfile.student?.createdAt ? new Date(studentProfile.student.createdAt).toLocaleDateString() : '—'}</span></div><div><b>Password change required</b><span>{studentProfile.student?.mustChangePassword ? 'Yes' : 'No'}</span></div></div>
          <h3>Examination history</h3><div className="tg-student-table-wrap"><table className="tg-student-table"><thead><tr><th>No.</th><th>Exam</th><th>Subject</th><th>Status</th><th>Score</th><th>Identity</th><th>Signals</th><th>Submitted</th></tr></thead><tbody>{(studentProfile.exams || []).map((exam: any, index: number) => <tr key={exam.examId}><td>{index + 1}</td><td>{exam.title}</td><td>{exam.subjectName || '—'}</td><td>{exam.status || 'Not started'}</td><td>{exam.score ?? '—'} / {exam.totalPoints}</td><td>{exam.identityReviewStatus || '—'} {exam.identityMatchResult ? '(' + exam.identityMatchResult + ')' : ''}</td><td>{exam.integritySignalCount}</td><td>{exam.submittedAt ? new Date(exam.submittedAt).toLocaleString() : '—'}</td></tr>)}</tbody></table></div>
          <h3>Proctoring / integrity events</h3>{studentProfile.integritySignals?.length ? studentProfile.integritySignals.map((signal: any, index: number) => <div className="tg-student-event" key={signal.id}><b>{index + 1}. {signal.eventType}</b><span>{signal.detail || 'No additional detail'} · confidence {signal.confidence} · {signal.reviewStatus}</span><small>{new Date(signal.createdAt).toLocaleString()}</small></div>) : <p>No recorded integrity events.</p>}
        </>}
      </section>}
    </div>
  );
}
