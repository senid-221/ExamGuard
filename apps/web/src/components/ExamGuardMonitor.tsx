import { useCallback, useEffect, useRef, useState } from 'react';

type ViolationEvent = 'tab_hidden' | 'window_blur' | 'fullscreen_exit';
type Props = {
  attemptId: string;
  accessToken: string;
  startedAt: string;
  durationMinutes: number;
  apiBaseUrl?: string;
  onFinished: (status: 'submitted' | 'auto_submitted' | 'voided') => void;
};

export function ExamGuardMonitor({ attemptId, accessToken, startedAt, durationMinutes, apiBaseUrl = '', onFinished }: Props) {
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(0, Math.ceil((new Date(startedAt).getTime() + durationMinutes * 60_000 - Date.now()) / 1000)));
  const [warning, setWarning] = useState('');
  const [violations, setViolations] = useState(0);
  const busy = useRef(false);
  const ended = useRef(false);
  const focused = useRef(true);

  const api = apiBaseUrl.replace(/\/$/, '');
  const finish = useCallback(async () => {
    if (busy.current || ended.current) return;
    busy.current = true;
    try {
      const response = await fetch(`${api}/api/exam-security/attempts/${attemptId}/submit`, {
        method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
      });
      const data = await response.json();
      if (response.ok) { ended.current = true; onFinished(data.status); }
    } finally { busy.current = false; }
  }, [api, attemptId, accessToken, onFinished]);

  const reportViolation = useCallback(async (event: ViolationEvent) => {
    if (busy.current || ended.current) return;
    busy.current = true;
    try {
      const response = await fetch(`${api}/api/exam-security/attempts/${attemptId}/violations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ event })
      });
      const data = await response.json();
      if (!response.ok) return;
      setViolations(data.violations ?? 0);
      if (data.warning) setWarning(data.message || 'Warning: do not leave the examination page.');
      if (data.finished) { ended.current = true; onFinished(data.status); }
    } finally { busy.current = false; }
  }, [api, attemptId, accessToken, onFinished]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((new Date(startedAt).getTime() + durationMinutes * 60_000 - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) void finish();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, durationMinutes, finish]);

  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      if (hidden && focused.current) { focused.current = false; void reportViolation('tab_hidden'); }
      if (!hidden) focused.current = true;
    };
    const onBlur = () => {
      if (focused.current) { focused.current = false; void reportViolation('window_blur'); }
    };
    const onFocus = () => { focused.current = true; };
    const onFullscreen = () => {
      if (!document.fullscreenElement) void reportViolation('fullscreen_exit');
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [reportViolation]);

  const mm = Math.floor(secondsLeft / 60).toString().padStart(2, '0');
  const ss = (secondsLeft % 60).toString().padStart(2, '0');
  return <div className="examguard-monitor" role="status" aria-live="polite">
    <strong>Time remaining: {mm}:{ss}</strong>
    <span>Integrity warnings: {violations}/2</span>
    {warning && <p className="examguard-warning">⚠️ {warning}</p>}
  </div>;
}
