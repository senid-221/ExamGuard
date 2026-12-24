import { useEffect, useState } from 'react';
import { BookOpen, BrainCircuit, Send, Sparkles, RefreshCw, CheckCircle2 } from 'lucide-react';

type ReferenceDocument = { id: string; subjectId: string; fileName: string; title?: string; gradeLevel?: string; subjectName?: string };
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type ExamDraft = { questions: Array<{ type: string; question: string; options?: string[]; correctAnswer?: unknown; modelAnswer?: string; markingPoints?: string[]; sourceReference?: string; points?: number }>; sourceNotes?: string[] };

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function TeacherAIExamChat({ accessToken, onUseDraft }: {
  accessToken: string;
  onUseDraft: (draft: ExamDraft) => void;
}) {
  const [documents, setDocuments] = useState<ReferenceDocument[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<ExamDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sources, setSources] = useState<string[]>([]);

  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };

  useEffect(() => {
    fetch(API + '/api/teacher-library/documents', { headers })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load reference books.');
        const rows = data.documents ?? [];
        setDocuments(rows);
        if (rows.length) setSelectedIds([rows[0].id]);
      })
      .catch(e => setError(e instanceof Error ? e.message : 'Could not load reference books.'));
  }, [accessToken]);

  async function sendMessage() {
    const text = message.trim();
    if (!text || busy) return;
    if (!selectedIds.length) {
      setError('Select at least one book from the shared Textbook Library.');
      return;
    }
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setMessage('');
    setError('');
    setBusy(true);
    setDraft(null);
    try {
      const response = await fetch(API + '/api/teacher-library/exam-chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({ documentIds: selectedIds, messages: nextMessages })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || data.status || 'The AI assistant could not respond.');
      setMessages([...nextMessages, { role: 'assistant', content: data.reply }]);
      setSources(data.groundedIn ?? []);
      if (data.ready && data.draft) setDraft(data.draft);
    } catch (e) {
      setMessages(messages);
      setMessage(text);
      setError(e instanceof Error ? e.message : 'The AI assistant could not respond.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="teacher-ai-exam-chat">
    <div className="teacher-ai-chat-heading">
      <span className="teacher-ai-chat-icon"><BrainCircuit size={20}/></span>
      <div><h3>AI Exam Assistant</h3><p>Prepare an exam through a conversation grounded in your selected textbooks.</p></div>
    </div>

    <div className="teacher-ai-reference-picker">
      <div><b><BookOpen size={16}/> Reference textbooks</b><small>Select up to five approved books from the shared ExamGuard catalog. Select books for one subject only.</small></div>
      {documents.length ? <div className="teacher-ai-reference-list">
        {documents.map(doc => <label key={doc.id}>
          <input type="checkbox" checked={selectedIds.includes(doc.id)} disabled={!selectedIds.includes(doc.id) && selectedIds.length >= 5} onChange={e => setSelectedIds(old => e.target.checked ? [...old, doc.id] : old.filter(id => id !== doc.id))}/>
          <span><b>{doc.title || doc.fileName}</b><small>{doc.subjectName || 'Reference book'}{doc.gradeLevel ? ' · ' + doc.gradeLevel : ''}</small></span>
        </label>)}
      </div> : <p className="teacher-ai-empty-books">No approved textbooks are available yet. Contact your Platform Admin to add books to the central library.</p>}
    </div>

    <div className="teacher-ai-chat-window" aria-live="polite">
      {!messages.length && <div className="teacher-ai-welcome">
        <Sparkles size={22}/>
        <b>Let's prepare your exam.</b>
        <p>Tell me what you need. I will ask for the subject, topic, unit, and textbook page range if any details are missing.</p>
        <small>You can provide a page range such as 25–40 or ask me to use the whole book.</small>
      </div>}
      {messages.map((item, index) => <div className={'teacher-ai-message ' + item.role} key={index}>
        <span>{item.role === 'assistant' ? 'AI Assistant' : 'You'}</span>
        <p>{item.content}</p>
      </div>)}
      {busy && <div className="teacher-ai-message assistant"><span>AI Assistant</span><p><RefreshCw size={14} className="teacher-ai-spin"/> Reviewing your request and reference textbook…</p></div>}
    </div>

    {error && <div className="error">{error}</div>}
    <div className="teacher-ai-chat-compose">
      <textarea rows={3} value={message} onChange={e => setMessage(e.target.value)} placeholder="Reply to the AI assistant…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }}/>
      <button type="button" className="primary" disabled={busy || !message.trim() || !selectedIds.length} onClick={() => void sendMessage()}>{busy ? <RefreshCw size={16}/> : <Send size={16}/>} Send</button>
    </div>

    {draft && <div className="teacher-ai-draft-ready">
      <div><CheckCircle2 size={19}/><b>Exam draft is ready for review</b></div>
      <p>Generated {draft.questions.length} questions using: {sources.join(', ')}. Review and edit every question before saving or publishing.</p>
      {draft.sourceNotes?.length ? <ul>{draft.sourceNotes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
      <button type="button" className="primary" onClick={() => onUseDraft(draft)}>Use this draft in Exam Builder</button>
    </div>}
  </section>;
}
