import { useState } from 'react';
import { Bot, Send, UserRound, Sparkles, RefreshCw, AlertCircle, BookOpen, ClipboardList, Microscope } from 'lucide-react';

type Message = { role: 'user' | 'assistant'; content: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function TeacherAIGeneralChat({ accessToken }: { accessToken: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState('');

  async function send(text = value) {
    const prompt = text.trim();
    if (!prompt || busy) return;
    const next = [...messages, { role: 'user' as const, content: prompt }];
    setMessages(next); setValue(''); setBusy(true); setError(''); setRetry('');
    try {
      const response = await fetch(API + '/api/teacher-library/workspace/chat', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next, language: 'English' })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'ExamGuard AI could not respond. Please try again.');
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The AI returned an empty response. Please retry.');
      setMessages([...next, { role: 'assistant', content: data.reply }]);
    } catch (e) {
      setRetry(prompt); setError(e instanceof Error ? e.message : 'ExamGuard AI could not respond.');
    } finally { setBusy(false); }
  }

  return <section className="teacher-ai-exam-chat aiws-general-chat">
    <header className="teacher-ai-studio-heading">
      <div className="teacher-ai-studio-brand"><Bot size={28}/><span className="teacher-ai-studio-divider"/></div>
      <div className="teacher-ai-studio-copy"><span className="teacher-ai-eyebrow"><Sparkles size={13}/> EXAMGUARD AI STUDIO</span><h3>Chat with your AI teaching assistant</h3><p>Ask questions, explore ideas, plan lessons, improve teaching materials or get help with research and assessment.</p></div>
      <span className="teacher-ai-studio-status"><i/> AI assistant</span>
    </header>
    <div className="teacher-ai-chat-window" aria-live="polite">
      {!messages.length && <div className="teacher-ai-welcome"><span className="aiws-general-welcome-icon"><Sparkles size={24}/></span><b>What can I help you teach today?</b><p>Start a conversation or choose an example below. Use Quiz Maker, Lesson Planner or Exam Creator when you need a structured file.</p>
        <div className="aiws-general-starters">
          <button type="button" onClick={() => void send('Help me create an engaging 5E lesson plan about photosynthesis for S2 Biology.')}><BookOpen size={16}/> Plan a lesson</button>
          <button type="button" onClick={() => void send('Give me 5 formative quiz questions about fractions for S1 Mathematics, with answers.')}><ClipboardList size={16}/> Create quiz questions</button>
          <button type="button" onClick={() => void send('Help me develop research questions and a research outline about the impact of formative assessment on student learning.')}><Microscope size={16}/> Start research</button>
        </div>
      </div>}
      {messages.map((m,i)=><article className={'teacher-ai-message '+m.role} key={i}><span className="teacher-ai-message-avatar">{m.role==='assistant'?<Bot size={15}/>:<UserRound size={15}/>}<b>{m.role==='assistant'?'ExamGuard AI':'You'}</b></span><p>{m.content}</p></article>)}
      {busy && <div className="teacher-ai-loading-card"><span className="teacher-ai-loading-orbit"><Bot size={20}/></span><div><b>ExamGuard AI is thinking</b><p>Preparing a helpful response for your teaching task…</p><div className="teacher-ai-progress-track"><span/></div></div></div>}
    </div>
    {error && <div className="teacher-ai-error"><span><AlertCircle size={15}/> {error}</span>{retry && <button type="button" className="text-button" onClick={() => void send(retry)}><RefreshCw size={14}/> Retry</button>}</div>}
    <div className="teacher-ai-compose-shell"><div className="teacher-ai-chat-compose"><textarea rows={3} value={value} onChange={e=>setValue(e.target.value)} placeholder="Ask ExamGuard AI about teaching, lessons, quizzes or research…" onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void send();}}}/><button type="button" className="primary" disabled={busy||!value.trim()} onClick={()=>void send()}>{busy?<RefreshCw size={16} className="teacher-ai-spin"/>:<Send size={16}/>}<span>Send</span></button></div><div className="teacher-ai-compose-meta"><span>Enter to send <i/> Shift + Enter for a new line</span><span>Review AI-generated information before using it.</span></div></div>
  </section>;
}
