import { useState } from 'react';
import { BrainCircuit, Send, Sparkles, RefreshCw, CheckCircle2, BookOpen } from 'lucide-react';

type ChatMessage = { role: 'user' | 'assistant'; content: string };
type ExamDraft = { questions: Array<{ type: string; question: string; options?: string[]; correctAnswer?: unknown; modelAnswer?: string; markingPoints?: string[]; sourceReference?: string; points?: number }>; sourceNotes?: string[] };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function TeacherAIExamChat({ accessToken, onUseDraft }: {
  accessToken: string;
  onUseDraft: (draft: ExamDraft) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<ExamDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const [examSpec, setExamSpec] = useState<{subject?:string;gradeLevel?:string;topic?:string;unit?:string;pageRange?:string}|null>(null);

  async function sendMessage() {
    const text = message.trim();
    if (!text || busy) return;
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setMessage('');
    setError('');
    setBusy(true);
    setDraft(null);
    try {
      const response = await fetch(API + '/api/teacher-library/exam-chat', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || data.status || 'The AI assistant could not respond.');
      setMessages([...nextMessages, { role: 'assistant', content: data.reply }]);
      setSources(data.groundedIn ?? []);
      setExamSpec(data.examSpec ?? null);
      if (data.ready && data.draft) setDraft(data.draft);
    } catch (e) {
      setMessages(messages);
      setMessage(text);
      setError(e instanceof Error ? e.message : 'The AI assistant could not respond.');
    } finally { setBusy(false); }
  }

  return <section className="teacher-ai-exam-chat">
    <div className="teacher-ai-chat-heading">
      <span className="teacher-ai-chat-icon"><BrainCircuit size={20}/></span>
      <div><h3>AI Exam Assistant</h3><p>Tell AI what exam you need. It automatically finds the matching approved textbook using subject, grade, unit and topic classification.</p></div>
    </div>
    <div className="teacher-ai-reference-picker">
      <div><b><BookOpen size={16}/> Automatic textbook matching</b><small>You do not need to search for or select books. ExamGuard AI selects matching official curriculum resources from the central catalog.</small></div>
    </div>
    {examSpec && <div className="teacher-ai-exam-spec">
      <b>Exam requirements identified</b>
      <p>{[examSpec.subject,examSpec.gradeLevel,examSpec.topic,examSpec.unit].filter(Boolean).join(' · ')}</p>
      {examSpec.pageRange && <small>Pages: {examSpec.pageRange}</small>}
      {!examSpec.pageRange && <small>AI will use the relevant pages for the selected unit and topic.</small>}
    </div>}
    <div className="teacher-ai-chat-window" aria-live="polite">
      {!messages.length && <div className="teacher-ai-welcome">
        <Sparkles size={22}/>
        <b>Let's prepare your exam.</b>
        <p>Tell me what you need. I will ask for the subject, class/grade, topic and unit, then find the right official textbook automatically.</p>
        <small>Page numbers are optional. You can specify a range or let AI use the relevant pages for the unit.</small>
      </div>}
      {messages.map((item, index) => <div className={'teacher-ai-message ' + item.role} key={index}>
        <span>{item.role === 'assistant' ? 'AI Assistant' : 'You'}</span><p>{item.content}</p>
      </div>)}
      {busy && <div className="teacher-ai-message assistant"><span>AI Assistant</span><p><RefreshCw size={14} className="teacher-ai-spin"/> Checking curriculum classification and matching textbooks…</p></div>}
    </div>
    {error && <div className="error">{error}</div>}
    <div className="teacher-ai-chat-compose">
      <textarea rows={3} value={message} onChange={e => setMessage(e.target.value)} placeholder="Describe the exam you want to prepare…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }}/>
      <button type="button" className="primary" disabled={busy || !message.trim()} onClick={() => void sendMessage()}>{busy ? <RefreshCw size={16}/> : <Send size={16}/>} Send</button>
    </div>
    {draft && <div className="teacher-ai-draft-ready">
      <div><CheckCircle2 size={19}/><b>Exam draft is ready for review</b></div>
      <p>Generated {draft.questions.length} questions using: {sources.join(', ')}. Review and edit every question before saving or publishing.</p>
      {draft.sourceNotes?.length ? <ul>{draft.sourceNotes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
      <button type="button" className="primary" onClick={() => onUseDraft(draft)}>Use this draft in Exam Builder</button>
    </div>}
  </section>;
}
