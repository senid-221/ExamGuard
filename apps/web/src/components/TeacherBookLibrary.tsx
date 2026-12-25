import { useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';

type Document = {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  createdAt: string;
  subjectName?: string;
  title?: string;
  gradeLevel?: string;
  publisher?: string;
  edition?: string;
  sourcePlatform?: string;
  sourceUrl?: string;
  curriculumVersion?: string;
  unitTopics?: string;
};

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const REB_S1_FOLDER_URL = 'https://elearning.reb.rw/mod/folder/view.php?id=17480';

function getOfficialSourceUrl(doc: Document): string {
  const sourceUrl = (doc.sourceUrl || '').trim();
  if (sourceUrl && !sourceUrl.includes('...')) return sourceUrl;
  if ((doc.gradeLevel || '').toUpperCase() === 'S1' && doc.sourcePlatform === 'REB e-Learning') {
    return REB_S1_FOLDER_URL;
  }
  return '';
}

export function TeacherBookLibrary({ accessToken }: { accessToken: string }) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const headers = {
    Authorization: 'Bearer ' + accessToken,
    'Content-Type': 'application/json',
  };

  async function refresh() {
    setBusy(true);
    setError('');

    try {
      const response = await fetch(API + '/api/teacher-library/documents', { headers });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Could not load the shared textbook catalog.');
      }

      setDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load textbooks.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [accessToken]);

  return (
    <section className="dashboard-module teacher-book-library">
      <div className="module-heading">
        <span className="module-icon"><BookOpen size={19} /></span>
        <div className="module-heading-copy">
          <h2>Official Textbook Library</h2>
          <p>
            Approved Rwanda curriculum resources are classified centrally. AI Exam Assistant
            automatically selects the relevant book for your subject, class, topic and unit.
          </p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={() => void refresh()}
          disabled={busy}
          aria-label="Refresh textbook library"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      {busy ? (
        <p className="muted">Loading approved textbook catalog…</p>
      ) : documents.length ? (
        <div className="teacher-book-list">
          {documents.map((doc) => (
            <div className="teacher-book-row" key={doc.id}>
              <BookOpen size={17} />
              <span>
                <b>{doc.title || doc.fileName}</b>
                <small>
                  {doc.subjectName || 'Subject not classified'}
                  {doc.gradeLevel ? ' · ' + doc.gradeLevel : ''}
                  {' · ' + (doc.sourcePlatform || 'Approved source')}
                  {' · ' + (doc.fileSizeBytes / 1024 / 1024).toFixed(1) + ' MB'}
                </small>
                {doc.unitTopics && <small>Units/topics: {doc.unitTopics}</small>}
                {getOfficialSourceUrl(doc) && (
                  <small>
                    <a href={getOfficialSourceUrl(doc)} target="_blank" rel="noopener noreferrer">
                      View official source
                    </a>
                  </small>
                )}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">
          No approved textbooks have been classified for your institution yet. The Platform Admin
          is responsible for adding official resources.
        </p>
      )}

      <p className="muted">
        You do not need to select or upload a textbook here. Start a conversation in AI Exam
        Assistant and it will find the matching resource automatically.
      </p>
    </section>
  );
}
