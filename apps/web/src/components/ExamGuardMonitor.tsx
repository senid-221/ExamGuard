import { useCallback, useEffect, useRef, useState } from 'react';

type ViolationEvent = 'tab_hidden' | 'window_blur' | 'fullscreen_exit' | 'new_tab_shortcut' | 'navigation_attempt' | 'reload_attempt' | 'print_attempt' | 'page_exit_attempt';
type Props = {
  attemptId: string;
  accessToken: string;
  startedAt: string;
  durationMinutes: number;
  apiBaseUrl?: string;
  onFinished: (status: 'submitted' | 'auto_submitted' | 'voided') => void;
};

const INCIDENT_DEBOUNCE_MS = 2_000;

export function ExamGuardMonitor({ attemptId, accessToken, startedAt, durationMinutes, apiBaseUrl = '', onFinished }: Props) {
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(0, Math.ceil((new Date(startedAt).getTime() + durationMinutes * 60_000 - Date.now()) / 1000)));
  const [warning, setWarning] = useState('');
  const [violations, setViolations] = useState(0);
  const [kioskStarted, setKioskStarted] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const busy = useRef(false);
  const ended = useRef(false);
  const lastIncidentAt = useRef(0);
  const wasFullscreen = useRef(false);

  const api = apiBaseUrl.replace(/\/$/, '');

  const finish = useCallback(async () => {
    if (busy.current || ended.current) return;
    busy.current = true;
    try {
      const response = await fetch(`${api}/api/exam-security/attempts/${attemptId}/submit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not submit the examination. Please keep this page open and retry.');
      ended.current = true;
      onFinished(data.status);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : 'Connection problem while submitting.');
    } finally {
      busy.current = false;
    }
  }, [api, attemptId, accessToken, onFinished]);

  const reportViolation = useCallback(async (event: ViolationEvent) => {
    const now = Date.now();
    if (busy.current || ended.current || now - lastIncidentAt.current < INCIDENT_DEBOUNCE_MS) return;
    lastIncidentAt.current = now;
    busy.current = true;
    try {
      const response = await fetch(`${api}/api/exam-security/attempts/${attemptId}/violations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ event }),
        keepalive: true
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not record the integrity event.');
      setConnectionError('');
      setViolations(data.violations ?? 0);
      if (data.warning) setWarning(data.message || 'Warning: remain on the examination page.');
      if (data.finished) {
        ended.current = true;
        onFinished(data.status);
      }
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : 'Connection problem while recording an event.');
    } finally {
      busy.current = false;
    }
  }, [api, attemptId, accessToken, onFinished]);

  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      wasFullscreen.current = Boolean(document.fullscreenElement);
      setKioskStarted(true);
      setWarning('');
    } catch {
      setWarning('Fullscreen is not available in this browser. Continue only if your exam supervisor permits it.');
    }
  }, []);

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
      if (document.visibilityState === 'hidden') void reportViolation('tab_hidden');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && key === 't') { event.preventDefault(); void reportViolation('new_tab_shortcut'); }
      else if (modifier && (key === 'w' || key === 'n')) { event.preventDefault(); void reportViolation('navigation_attempt'); }
      else if ((modifier && key === 'r') || key === 'f5') { event.preventDefault(); void reportViolation('reload_attempt'); }
      else if (modifier && key === 'p') { event.preventDefault(); void reportViolation('print_attempt'); }
      else if (event.altKey && (key === 'arrowleft' || key === 'arrowright')) { event.preventDefault(); void reportViolation('navigation_attempt'); }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      void reportViolation('page_exit_attempt');
      event.preventDefault();
      event.returnValue = '';
    };
    const onPageHide = () => { void reportViolation('page_exit_attempt'); };
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest('a');
      if (link && (link.target === '_blank' || (link.href && new URL(link.href, window.location.href).origin !== window.location.origin))) {
        event.preventDefault();
        void reportViolation('navigation_attempt');
      }
    };
    const onBlur = () => {
      if (document.visibilityState === 'visible') void reportViolation('window_blur');
    };
    const onFullscreen = () => {
      if (kioskStarted && wasFullscreen.current && !document.fullscreenElement) {
        wasFullscreen.current = false;
        void reportViolation('fullscreen_exit');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onDocumentClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('click', onDocumentClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('blur', onBlur);
    };
  }, [kioskStarted, reportViolation]);

  const mm = Math.floor(secondsLeft / 60).toString().padStart(2, '0');
  const ss = (secondsLeft % 60).toString().padStart(2, '0');

  return <section className="examguard-monitor" role="status" aria-live="polite">
    <div className="examguard-monitor-top">
      <strong>Time remaining: <span>{mm}:{ss}</span></strong>
      <span>Integrity incidents: {violations}/2</span>
    </div>
    {!kioskStarted && <button type="button" className="examguard-fullscreen" onClick={enterFullscreen}>Enter fullscreen exam mode</button>}
    {warning && <p className="examguard-warning">⚠️ {warning}</p>}
    {connectionError && <p className="examguard-connection-error">{connectionError}</p>}
    <p className="examguard-limit-note">Fullscreen and browser-focus monitoring add protection, but a normal web browser cannot completely block device-level app switching or shutdown.</p>
  </section>;
}
