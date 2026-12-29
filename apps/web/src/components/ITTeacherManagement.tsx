import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { SectionLoader } from './AppLoadingScreen';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  Folder,
  GraduationCap,
  LoaderCircle,
  Plus,
  Search,
  RefreshCw,
  Upload,
  UserPlus,
  UserRound
} from 'lucide-react';
import { RoleDashboardShell } from './RoleDashboardShell';
import { GentelellaStatGrid } from './GentelellaStatGrid';
import { useTeacherFeedback } from './teacher/TeacherFeedbackContext';

type ClassItem = {
  id: string;
  name: string;
  grade: number;
  section: string | null;
  parentId: string | null;
  studentCount: number;
};

type Student = {
  id: string;
  sdmsCode: string;
  fullName: string;
  classId: string;
  className?: string;
  hasIdentityPhoto: boolean;
  photoCapturedAt?: string | null;
  isActive: boolean;
  createdAt: string;
};

type Props = {
  accessToken: string;
  fullName: string;
  pathname: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
};

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function ITTeacherManagement({
  accessToken,
  fullName,
  pathname,
  onNavigate,
  onLogout
}: Props) {
  const { notify } = useTeacherFeedback();
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [staff, setStaff] = useState<Array<{ id: string; fullName: string; email: string }>>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sections, setSections] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [credentials, setCredentials] = useState<any[]>([]);
  const [failures, setFailures] = useState<any[]>([]);
  const [chosen, setChosen] = useState<ClassItem | null>(null);
  const [selected, setSelected] = useState<Student | null>(null);
  const [query, setQuery] = useState('');
  const [staffQuery, setStaffQuery] = useState('');
  const [subjectQuery, setSubjectQuery] = useState('');
  // Keep create-student and existing-student update uploads fully independent.
  const [newStudentPhoto, setNewStudentPhoto] = useState('');
  const [newStudentConsent, setNewStudentConsent] = useState(false);
  const [updateStudentPhoto, setUpdateStudentPhoto] = useState('');
  const [updateStudentConsent, setUpdateStudentConsent] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualName, setManualName] = useState('');
  const [singleCredential, setSingleCredential] = useState<{
    sdmsCode: string;
    fullName: string;
    temporaryPassword: string;
  } | null>(null);
  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [singleTeacherCredential, setSingleTeacherCredential] = useState<{
    fullName: string;
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [subjects, setSubjects] = useState<
    Array<{ id: string; name: string; code: string | null }>
  >([]);
  const [subjectName, setSubjectName] = useState('');
  const [subjectCode, setSubjectCode] = useState('');

  const teachers = pathname.endsWith('/staff');
  const subjectsPage = pathname.endsWith('/subjects');
  const roots = useMemo(() => classes.filter((c) => !c.parentId), [classes]);

  async function api(path: string, method = 'GET', body?: unknown) {
    const r = await fetch(API + '/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + accessToken
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || d.error || 'Request failed.');
    return d;
  }

  async function load() {
    setLoading(true);
    try {
      const d = await api('/classes');
      setClasses(d.classes || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load classes.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [accessToken]);

  async function loadStaff() {
    setLoading(true);
    setError('');
    try {
      const d = await api('/staff');
      setStaff(d.staff || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load teachers.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function loadSubjects() {
    setLoading(true);
    setError('');
    try {
      const d = await api('/classes/subjects');
      setSubjects(d.subjects || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load subjects.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (teachers) void loadStaff();
  }, [teachers, accessToken]);

  useEffect(() => {
    if (subjectsPage) void loadSubjects();
  }, [subjectsPage, accessToken]);

  async function refreshCurrent() {
    if (teachers) return loadStaff();
    if (subjectsPage) return loadSubjects();
    if (chosen) return loadStudents(chosen);
    return load();
  }

  async function addSubject(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const name = subjectName.trim();
      await api('/classes/subjects', 'POST', {
        name,
        code: subjectCode.trim()
      });
      setNotice(`${name} added.`);
      notify(`${name} added`, 'success');
      setSubjectName('');
      setSubjectCode('');
      await loadSubjects();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add subject.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function loadStudents(c: ClassItem) {
    setChosen(c);
    setSelected(null);
    setNewStudentPhoto('');
    setNewStudentConsent(false);
    setUpdateStudentPhoto('');
    setUpdateStudentConsent(false);
    setCredentials([]);
    setFailures([]);
    setQuery('');
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const d = await api('/students?classId=' + encodeURIComponent(c.id));
      setStudents(d.students || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load students.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function addSub(root: ClassItem) {
    const section = (sections[root.id] || '').trim().toUpperCase();
    if (!/^[A-Z]$/.test(section)) {
      setError('Select a letter (A–Z).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/classes/' + root.id + '/subclasses', 'POST', { section });
      const label = root.name + section;
      setNotice(`${label} added.`);
      notify(`${label} added`, 'success');
      setSections((x) => ({ ...x, [root.id]: '' }));
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not add sub-class.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function importFile() {
    if (busy) return;
    if (!file) {
      setError('Select an .xlsx file.');
      return;
    }
    if (!teachers && !chosen) {
      setError('Select a sub-class first.');
      return;
    }
    if (file.size === 0 || file.size > 1_500_000) {
      setError('File must be between 1 B and 1.5 MB.');
      return;
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setError('Only .xlsx files are supported.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('Importing…');
    setCredentials([]);
    setFailures([]);
    try {
      const b = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const encoded = result.includes(',') ? result.split(',')[1] : '';
          if (!encoded) reject(new Error('Could not read Excel file.'));
          else resolve(encoded);
        };
        reader.onerror = () => reject(new Error('Could not read Excel file.'));
        reader.readAsDataURL(file);
      });

      if (teachers) {
        const d = await api('/staff/import', 'POST', { fileBase64: b });
        setCredentials((d.credentials || []).map((x: any) => ({ ...x, sdmsCode: x.email })));
        setFailures(d.failures || []);
        const msg = `${d.imported ?? 0} added, ${d.failed ?? 0} failed.`;
        setNotice(msg);
        notify(msg, 'success');
        await loadStaff();
      } else {
        const d = await api('/students/import', 'POST', {
          classId: chosen!.id,
          fileBase64: b
        });
        setCredentials(d.credentials || []);
        setFailures(d.failures || []);
        const msg = `${d.imported ?? 0} added, ${d.failed ?? 0} failed.`;
        setNotice(msg);
        notify(msg, 'success');
        const refreshed = await api('/students?classId=' + encodeURIComponent(chosen!.id));
        setStudents(refreshed.students || []);
      }
      setFile(null);
    } catch (e) {
      setNotice('');
      const msg = e instanceof Error ? e.message : 'Import failed.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addSingleTeacher(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setSingleTeacherCredential(null);
    try {
      const d = await api('/staff', 'POST', {
        fullName: teacherName.trim(),
        email: teacherEmail.trim().toLowerCase()
      });
      setSingleTeacherCredential({
        fullName: d.staff.fullName,
        email: d.credentials.email,
        temporaryPassword: d.credentials.temporaryPassword
      });
      setTeacherName('');
      setTeacherEmail('');
      await loadStaff();
      setNotice('Teacher created.');
      notify('Teacher account created', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create teacher.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addSingleStudent(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    if (!newStudentPhoto || !newStudentConsent) {
      setError('Add the student’s clear face photo and confirm school authorization before creating the account.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    setSingleCredential(null);
    try {
      const d = await api('/students', 'POST', {
        classId: chosen.id,
        sdmsCode: manualCode.trim(),
        fullName: manualName.trim(),
        identityPhotoDataUrl: newStudentPhoto,
        identityConsent: true
      });
      setSingleCredential({
        sdmsCode: d.credentials.sdmsCode,
        fullName: d.student.full_name || manualName.trim(),
        temporaryPassword: d.credentials.temporaryPassword
      });
      setManualCode('');
      setManualName('');
      setNewStudentPhoto('');
      setNewStudentConsent(false);
      await loadStudents(chosen);
      setNotice('Student account and identity photo saved successfully.');
      notify('Student account and identity photo saved', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create student.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function readPhoto(f: File | undefined, target: 'new' | 'update') {
    if (!f) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type.toLowerCase())) {
      target === 'new' ? setNewStudentPhoto('') : setUpdateStudentPhoto('');
      target === 'new' ? setNewStudentConsent(false) : setUpdateStudentConsent(false);
      setError('Choose a JPEG, PNG or WebP image. If your phone saves HEIC, choose “Most compatible” in camera settings or convert it to JPEG.');
      return;
    }
    if (f.size === 0 || f.size > 20_000_000) {
      target === 'new' ? setNewStudentPhoto('') : setUpdateStudentPhoto('');
      target === 'new' ? setNewStudentConsent(false) : setUpdateStudentConsent(false);
      setError('Choose a valid photo smaller than 20 MB.');
      return;
    }

    let bitmap: ImageBitmap | null = null;
    let objectUrl = '';
    try {
      let width = 0;
      let height = 0;
      try {
        if (typeof createImageBitmap === 'function') {
          bitmap = await createImageBitmap(f);
          width = bitmap.width;
          height = bitmap.height;
        }
      } catch {
        bitmap = null;
      }
      if (!bitmap) {
        objectUrl = URL.createObjectURL(f);
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
          const element = new Image();
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('The selected image could not be opened. Choose another JPEG, PNG or WebP photo.'));
          element.src = objectUrl;
        });
        width = image.naturalWidth;
        height = image.naturalHeight;
        if (!width || !height) throw new Error('The selected photo has no readable image dimensions.');
        const maxDimension = 640;
        const scale = Math.min(1, maxDimension / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Photo processing is unavailable in this browser.');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        if (dataUrl.length > 1_900_000) throw new Error('Photo compression failed. Choose a smaller or clearer JPEG photo.');
        target === 'new' ? setNewStudentPhoto(dataUrl) : setUpdateStudentPhoto(dataUrl);
        target === 'new' ? setNewStudentConsent(false) : setUpdateStudentConsent(false);
        return;
      }

      const maxDimension = 640;
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo processing is unavailable in this browser.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let dataUrl = '';
      for (const quality of [0.82, 0.72, 0.62, 0.52]) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= 1_900_000) break;
      }
      if (!dataUrl || dataUrl.length > 1_900_000) throw new Error('Photo is still too large after compression. Choose another photo.');
      target === 'new' ? setNewStudentPhoto(dataUrl) : setUpdateStudentPhoto(dataUrl);
      target === 'new' ? setNewStudentConsent(false) : setUpdateStudentConsent(false);
    } catch (e) {
      target === 'new' ? setNewStudentPhoto('') : setUpdateStudentPhoto('');
      target === 'new' ? setNewStudentConsent(false) : setUpdateStudentConsent(false);
      setError(e instanceof Error ? e.message : 'Could not process photo. Please choose another image.');
    } finally {
      bitmap?.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  async function savePhoto(e: FormEvent) {
    e.preventDefault();
    if (!selected || !updateStudentPhoto || !updateStudentConsent) return;
    setBusy(true);
    setError('');
    try {
      await api('/students/' + selected.id + '/identity-photo', 'POST', {
        identityPhotoDataUrl: updateStudentPhoto,
        identityConsent: updateStudentConsent
      });
      setNotice('Photo saved.');
      notify('Photo saved', 'success');
      setUpdateStudentPhoto('');
      setUpdateStudentConsent(false);
      const d = await api('/students?classId=' + encodeURIComponent(chosen!.id));
      setStudents(d.students || []);
      const detail = await api('/students/' + selected.id);
      setSelected(detail.student);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save photo.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  const visibleStudents = students.filter((s) =>
    (s.fullName + ' ' + s.sdmsCode).toLowerCase().includes(query.toLowerCase())
  );
  const visibleStaff = staff.filter((person) =>
    (person.fullName + ' ' + person.email).toLowerCase().includes(staffQuery.trim().toLowerCase())
  );
  const visibleSubjects = subjects.filter((subject) =>
    (subject.name + ' ' + (subject.code || '')).toLowerCase().includes(subjectQuery.trim().toLowerCase())
  );
  const sectionCount = classes.filter((c) => Boolean(c.parentId)).length;
  const totalStudents = sectionCount
    ? classes
        .filter((c) => Boolean(c.parentId))
        .reduce((sum, c) => sum + Number(c.studentCount || 0), 0)
    : roots.reduce((sum, c) => sum + Number(c.studentCount || 0), 0);

  const summaryItems = teachers
    ? [{ label: 'Teachers', value: staff.length, icon: <GraduationCap size={18} /> }]
    : subjectsPage
    ? [{ label: 'Subjects', value: subjects.length, icon: <BookOpen size={18} /> }]
    : [
        { label: 'Classes', value: roots.length, icon: <Folder size={18} /> },
        { label: 'Sub-classes', value: sectionCount, icon: <BookOpen size={18} /> },
        { label: 'Students', value: totalStudents, icon: <UserRound size={18} /> }
      ];

  return (
    <div className="it-management eg-gentelella-dashboard">
      <RoleDashboardShell
        roleLabel="IT Teacher"
        fullName={fullName}
        title={teachers ? 'Teachers' : subjectsPage ? 'Subjects' : 'Classes'}
        navigation={[
          { id: 'classes', label: 'Classes & Students', icon: Folder },
          { id: 'subjects', label: 'Subjects', icon: BookOpen },
          { id: 'teachers', label: 'Teacher Accounts', icon: GraduationCap }
        ]}
        activeItem={teachers ? 'teachers' : subjectsPage ? 'subjects' : 'classes'}
        onNavigate={(id) => {
          if (id === 'classes') {
            setChosen(null);
            setSelected(null);
            onNavigate('/it-teacher/dashboard');
          } else {
            onNavigate(id === 'subjects' ? '/it-teacher/subjects' : '/it-teacher/staff');
          }
        }}
        onLogout={onLogout}
      >
      <div className="it-management-main">
        <div className="it-dashboard-toolbar">
          <span>{teachers ? 'Manage teacher accounts' : subjectsPage ? 'Manage school subjects' : chosen ? 'Manage class learners' : 'Manage classes and student records'}</span>
          <button type="button" className="it-primary" onClick={() => void refreshCurrent()} disabled={loading}>
            {loading ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={15} />}
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <GentelellaStatGrid
          items={summaryItems}
          loading={loading}
        />

        {error && <div className="it-alert error">{error}</div>}
        {notice && <div className="it-alert success">{notice}</div>}

        {subjectsPage ? (
          <section className="it-panel">
            <h2>Add Subject</h2>
            <section className="it-manual-student">
              <form onSubmit={addSubject}>
                <label>
                  Name
                  <input
                    value={subjectName}
                    onChange={(e) => setSubjectName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder="Mathematics"
                  />
                </label>
                <label>
                  Code
                  <input
                    value={subjectCode}
                    onChange={(e) => setSubjectCode(e.target.value)}
                    maxLength={30}
                    placeholder="MAT"
                  />
                </label>
                <button className="it-primary" disabled={busy || !subjectName.trim()}>
                  {busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
                  Add
                </button>
              </form>
            </section>
            <div className="it-staff-list">
              <h3>Subjects ({subjects.length})</h3>
              <label className="it-search">
                <Search size={16} />
                <input value={subjectQuery} onChange={(e) => setSubjectQuery(e.target.value)} placeholder="Search subjects…" />
              </label>
              {visibleSubjects.map((subject) => (
                <div key={subject.id}>
                  <b>{subject.name}</b>
                  <span>{subject.code || '—'}</span>
                </div>
              ))}
              {visibleSubjects.length === 0 && <p>{subjects.length ? 'No matching subjects.' : 'No subjects yet.'}</p>}
            </div>
          </section>
        ) : teachers ? (
          <section className="it-panel">
            <h2>Add Teacher</h2>
            <section className="it-manual-student">
              <form onSubmit={addSingleTeacher}>
                <label>
                  Full name
                  <input
                    value={teacherName}
                    onChange={(e) => setTeacherName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={160}
                    placeholder="Full name"
                  />
                </label>
                <label>
                  Email
                  <input
                    type="email"
                    value={teacherEmail}
                    onChange={(e) => setTeacherEmail(e.target.value)}
                    required
                    maxLength={254}
                    placeholder="teacher@school.rw"
                  />
                </label>
                <button
                  className="it-primary"
                  disabled={busy || !teacherName.trim() || !teacherEmail.trim()}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <UserPlus size={16} />
                  )}
                  Add
                </button>
              </form>
            </section>

            {singleTeacherCredential && (
              <div className="it-results">
                <div className="it-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Password</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{singleTeacherCredential.fullName}</td>
                        <td>{singleTeacherCredential.email}</td>
                        <td>{singleTeacherCredential.temporaryPassword}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `${singleTeacherCredential.fullName} | ${singleTeacherCredential.email} | ${singleTeacherCredential.temporaryPassword}`
                    );
                    notify('Copied credentials', 'info');
                  }}
                >
                  Copy
                </button>
              </div>
            )}

            <label className="it-file-drop">
              <Upload size={20} />
              <b>{file ? file.name : 'Import Excel (.xlsx): Full Name, Email'}</b>
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const next = e.target.files?.[0] || null;
                  setFile(next);
                  setError('');
                  setCredentials([]);
                  setFailures([]);
                }}
              />
            </label>
            <button
              type="button"
              className="it-primary"
              disabled={busy || !file}
              onClick={() => void importFile()}
            >
              {busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <FileSpreadsheet size={16} />
              )}
              Import
            </button>

            {credentials.length > 0 && (
              <div className="it-results">
                <div className="it-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Password</th>
                      </tr>
                    </thead>
                    <tbody>
                      {credentials.map((item: any) => (
                        <tr key={item.email}>
                          <td>{item.fullName}</td>
                          <td>{item.email}</td>
                          <td>{item.temporaryPassword}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      credentials
                        .map(
                          (item: any) =>
                            `${item.fullName} | ${item.email} | ${item.temporaryPassword}`
                        )
                        .join('\n')
                    );
                    notify('Copied credentials', 'info');
                  }}
                >
                  Copy all
                </button>
              </div>
            )}

            <div className="it-staff-list">
              <h3>Teachers ({staff.length})</h3>
              <label className="it-search">
                <Search size={16} />
                <input value={staffQuery} onChange={(e) => setStaffQuery(e.target.value)} placeholder="Search teachers…" />
              </label>
              {visibleStaff.map((t) => (
                <div key={t.id}>
                  <b>{t.fullName}</b>
                  <span>{t.email}</span>
                </div>
              ))}
              {visibleStaff.length === 0 && <p>{staff.length ? 'No matching teachers.' : 'No teachers yet.'}</p>}
            </div>
          </section>
        ) : !chosen ? (
          <section className="it-classes">
            {loading ? (
              <SectionLoader label="Loading classes…" />
            ) : (
              roots.map((root) => {
                const children = classes.filter((c) => c.parentId === root.id);
                return (
                  <article className="it-class-card" key={root.id}>
                    <h2>
                      <Folder size={17} /> {root.name}
                    </h2>
                    {children.map((c) => (
                      <div className="it-subclass-row" key={c.id}>
                        <span>
                          <b>{c.name}</b>
                          <small>{c.studentCount} students</small>
                        </span>
                        <button onClick={() => void loadStudents(c)}>
                          <UserPlus size={15} /> Students
                        </button>
                      </div>
                    ))}
                    {!children.length && <p>No sub-classes.</p>}
                    <div className="it-add-subclass">
                      <select
                        aria-label={`Sub-class letter for ${root.name}`}
                        value={sections[root.id] || ''}
                        onChange={(e) =>
                          setSections((x) => ({ ...x, [root.id]: e.target.value }))
                        }
                      >
                        <option value="">Letter</option>
                        {Array.from({ length: 26 }, (_, i) =>
                          String.fromCharCode(65 + i)
                        )
                          .filter(
                            (letter) => !children.some((child) => child.section === letter)
                          )
                          .map((letter) => (
                            <option key={letter} value={letter}>
                              {root.name + letter}
                            </option>
                          ))}
                      </select>
                      <button disabled={busy} onClick={() => void addSub(root)}>
                        <Plus size={15} /> Add
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        ) : (
          <>
            <button
              className="it-back"
              onClick={() => {
                setChosen(null);
                setSelected(null);
                setCredentials([]);
                setFailures([]);
              }}
            >
              <ArrowLeft size={15} /> Back
            </button>

            <section className="it-panel">
              <div className="it-class-title">
                <h2>{chosen.name}</h2>
                <span>{students.length} students</span>
              </div>

              <div className="it-import-box">
                <label className="it-file-drop compact">
                  <Upload size={18} />
                  <b>{file ? file.name : 'Excel (.xlsx): SDMS Code, Full Name'}</b>
                  <input
                    type="file"
                    accept=".xlsx"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  className="it-primary"
                  disabled={busy || !file}
                  onClick={() => void importFile()}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Upload size={16} />
                  )}
                  Import
                </button>
              </div>

              <section className="it-manual-student">
                <h3>Add new student</h3>
                <p>Create a new student account and register its first identity photo. This does not edit existing students.</p>
                <form onSubmit={addSingleStudent}>
                  <label>
                    SDMS code
                    <input
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      required
                      minLength={2}
                      maxLength={40}
                      pattern="[A-Za-z0-9._/-]+"
                      placeholder="SDMS Code"
                    />
                  </label>
                  <label>
                    Full name
                    <input
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      required
                      minLength={2}
                      maxLength={160}
                      placeholder="Full name"
                    />
                  </label>
                  <label>
                    Student identity photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="user"
                      onChange={(e) => void readPhoto(e.target.files?.[0], 'new')}
                      required
                    />
                    <small>Use a clear, front-facing photo. This encrypted photo is the reference used during exam identity verification.</small>
                  </label>
                  {newStudentPhoto && (
                    <div className="it-photo-upload">
                      <div className="it-photo-placeholder"><img src={newStudentPhoto} alt="New student identity photo preview" /></div>
                      <label className="it-consent">
                        <input
                          type="checkbox"
                          checked={newStudentConsent}
                          onChange={(e) => setNewStudentConsent(e.target.checked)}
                        />
                        I confirm the school is authorized to use this photo for exam identity verification.
                      </label>
                    </div>
                  )}
                  <button
                    className="it-primary"
                    disabled={busy || !manualCode.trim() || !manualName.trim() || !newStudentPhoto || !newStudentConsent}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" size={16} />
                    ) : (
                      <UserPlus size={16} />
                    )}
                    Add
                  </button>
                </form>
              </section>

              {singleCredential && (
                <div className="it-results">
                  <div className="it-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>SDMS</th>
                          <th>Name</th>
                          <th>Password</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>{singleCredential.sdmsCode}</td>
                          <td>{singleCredential.fullName}</td>
                          <td>{singleCredential.temporaryPassword}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${singleCredential.sdmsCode} | ${singleCredential.fullName} | ${singleCredential.temporaryPassword}`
                      );
                      notify('Copied credentials', 'info');
                    }}
                  >
                    Copy
                  </button>
                </div>
              )}

              {credentials.length > 0 && (
                <div className="it-results">
                  <div className="it-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>SDMS</th>
                          <th>Name</th>
                          <th>Password</th>
                        </tr>
                      </thead>
                      <tbody>
                        {credentials.map((c) => (
                          <tr key={c.sdmsCode}>
                            <td>{c.sdmsCode}</td>
                            <td>{c.fullName}</td>
                            <td>{c.temporaryPassword}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        credentials
                          .map(
                            (c) => `${c.sdmsCode} | ${c.fullName} | ${c.temporaryPassword}`
                          )
                          .join('\n')
                      );
                      notify('Copied credentials', 'info');
                    }}
                  >
                    Copy all
                  </button>
                </div>
              )}

              {failures.map((f) => (
                <p key={f.row}>
                  Row {f.row} ({f.sdmsCode}): {f.reason}
                </p>
              ))}

              <label className="it-search">
                <Search size={16} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search students…"
                />
              </label>

              <div className="it-student-list">
                {loading ? (
                  <SectionLoader label="Loading students…" />
                ) : (
                  visibleStudents.map((s) => (
                    <button
                      className={'it-student-row ' + (selected?.id === s.id ? 'selected' : '')}
                      key={s.id}
                      onClick={() => {
                        setSelected(s);
                        setUpdateStudentPhoto('');
                        setUpdateStudentConsent(false);
                        setError('');
                        void api('/students/' + s.id)
                          .then((d) => setSelected(d.student))
                          .catch((e) => setError(e.message));
                      }}
                    >
                      <span className="it-student-avatar">
                        <UserRound size={16} />
                      </span>
                      <span className="it-student-meta">
                        <b>{s.fullName}</b>
                        <small>{s.sdmsCode}</small>
                      </span>
                      <span
                        className={
                          s.hasIdentityPhoto ? 'it-photo-status done' : 'it-photo-status'
                        }
                      >
                        {s.hasIdentityPhoto ? (
                          <>
                            <CheckCircle2 size={14} /> Photo
                          </>
                        ) : (
                          <>
                            <Camera size={14} /> Add photo
                          </>
                        )}
                      </span>
                    </button>
                  ))
                )}
                {!loading && !visibleStudents.length && <p>No students.</p>}
              </div>
            </section>

            {selected && (
              <section className="it-panel it-student-details" style={{ marginTop: 14 }}>
                <div className="it-class-title">
                  <div>
                    <h2>Update existing student</h2>
                    <p>Change the identity photo for this registered student only.</p>
                    <h3>{selected.fullName}</h3>
                    <span>{selected.sdmsCode}</span>
                  </div>
                  <span
                    className={
                      selected.hasIdentityPhoto ? 'it-photo-status done' : 'it-photo-status'
                    }
                  >
                    {selected.hasIdentityPhoto ? 'Photo saved' : 'No photo'}
                  </span>
                </div>
                <div className="it-photo-upload" style={{ marginTop: 14 }}>
                  <div className="it-photo-placeholder">
                    {updateStudentPhoto ? (
                      <img src={updateStudentPhoto} alt="Updated identity photo preview" />
                    ) : (
                      <Camera size={32} />
                    )}
                  </div>
                  <form onSubmit={savePhoto} style={{ display: 'grid', gap: 10 }}>
                    <label className="it-file-button">
                      <Upload size={15} /> Choose photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="user"
                        onChange={(e) => void readPhoto(e.target.files?.[0], 'update')}
                      />
                    </label>
                    {updateStudentPhoto && (
                      <label className="it-consent">
                        <input
                          type="checkbox"
                          checked={updateStudentConsent}
                          onChange={(e) => setUpdateStudentConsent(e.target.checked)}
                        />
                        Authorized by school
                      </label>
                    )}
                    <button
                      className="it-primary"
                      disabled={busy || !updateStudentPhoto || !updateStudentConsent}
                    >
                      {busy ? 'Saving…' : 'Save photo'}
                    </button>
                  </form>
                </div>
              </section>
            )}
          </>
        )}
      </div>
      </RoleDashboardShell>
    </div>
  );
}
