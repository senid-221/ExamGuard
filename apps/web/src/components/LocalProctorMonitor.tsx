import { useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

type Signal = 'no_face' | 'multiple_faces' | 'gaze_away' | 'head_turned_away' | 'camera_lost';
type Props = { attemptId: string; accessToken: string; onCameraState: (ready: boolean) => void };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function LocalProctorMonitor({ attemptId, accessToken, onCameraState }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const counters = useRef<Record<string, number>>({});
  const lastSent = useRef<Record<string, number>>({});
  const cameraReadyRef = useRef(false);
  const reconnectApprovedRef = useRef(false);
  const reconnectReportedRef = useRef(false);
  const [message, setMessage] = useState('Starting continuous camera checks…');
  const [cameraReady, setCameraReady] = useState(false);
 fix/camera-reconnect-control
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const cameraReadyRef = useRef(false);
=======
  const [teacherRequest, setTeacherRequest] = useState(false);
  const [responding, setResponding] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  // The student receives a prompt only after a teacher initiates a request in their dashboard.
  useEffect(() => {
    let stopped = false;
    const checkRequest = async () => {
      try {
        const response = await fetch(`${API}/api/ai/proctoring/attempts/${attemptId}/reconnect-request`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!stopped) setTeacherRequest(data.request?.status === 'pending');
      } catch { /* Poll again; transient network errors do not unlock the exam. */ }
    };
    void checkRequest();
    const timer = window.setInterval(() => void checkRequest(), 2500);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [attemptId, accessToken]);

  async function acceptTeacherRequest() {
    if (responding) return;
    setResponding(true);
    setMessage('Confirming your teacher’s camera request…');
    try {
      const response = await fetch(`${API}/api/ai/proctoring/attempts/${attemptId}/reconnect-response`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'accepted' })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The teacher request is no longer active.');
      reconnectApprovedRef.current = true;
      reconnectReportedRef.current = false;
      setTeacherRequest(false);
      setMessage('Camera access is being requested. Allow it in your browser if prompted.');
      setReconnectAttempt(value => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not confirm the camera request.');
    } finally { setResponding(false); }
  }
 main

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let landmarker: FaceLandmarker | null = null;
    let timer: number | undefined;
    let heartbeatTimer: number | undefined;
    let cameraWasLost = false;

    const sendHeartbeat = async () => {
      try {
        await fetch(`${API}/api/ai/proctoring/attempts/${attemptId}/heartbeat`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cameraHealthy: cameraReadyRef.current,
            fullscreenActive: Boolean(document.fullscreenElement),
            pageVisible: document.visibilityState === 'visible'
          })
        });
      } catch { /* Teacher dashboard will mark this student offline after 30 seconds. */ }
    };

    const markCamera = (ready: boolean) => {
      if (stopped) return;
      if (cameraReadyRef.current !== ready) {
        cameraReadyRef.current = ready;
        setCameraReady(ready);
        onCameraState(ready);
      }
 fix/camera-reconnect-control
      if (ready) setReconnecting(false);
=======
 main
      if (!ready) {
        setMessage('Camera connection was interrupted. Exam questions remain locked until the camera is restored.');
        if (!cameraWasLost) {
          cameraWasLost = true;
          void sendSignal('camera_lost', 1, 'Camera track ended, muted, or stopped delivering live video.');
        }
      } else {
        cameraWasLost = false;
        setMessage('Camera monitoring is active. Video is processed locally and is not recorded.');
        if (reconnectApprovedRef.current && !reconnectReportedRef.current) {
          reconnectReportedRef.current = true;
          void fetch(`${API}/api/ai/proctoring/attempts/${attemptId}/reconnect-status`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ healthy: true })
          }).then(async response => {
            if (!response.ok) throw new Error('Camera restored, but the status could not be sent to your teacher.');
            reconnectApprovedRef.current = false;
          }).catch(() => {
            reconnectReportedRef.current = false;
            setMessage('Camera is working, but ExamGuard could not notify your teacher yet. Keep this page open.');
          });
        }
      }
    };

    async function sendSignal(event: Signal, confidence: number, detail: string) {
      const now = Date.now();
      if (now - (lastSent.current[event] || 0) < 8_000) return;
      lastSent.current[event] = now;
      try {
        await fetch(`${API}/api/ai/proctoring/signals`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ attemptId, event, confidence, detail })
        });
      } catch {
        setMessage('Camera checks are local; uploading the event is temporarily unavailable.');
      }
    }

    function sustained(event: Signal, active: boolean, threshold: number, confidence: number, detail: string) {
      counters.current[event] = active ? (counters.current[event] || 0) + 1 : 0;
      if (counters.current[event] === threshold) void sendSignal(event, confidence, detail);
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support camera access.');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
        if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
        const video = videoRef.current;
        if (!video) throw new Error('Camera preview is unavailable.');
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        const checkHealth = () => Boolean(track && track.readyState === 'live' && !track.muted && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
        markCamera(checkHealth());
        void sendHeartbeat();
        heartbeatTimer = window.setInterval(() => void sendHeartbeat(), 10_000);
        if (track) {
          track.onended = () => markCamera(false);
          track.onmute = () => markCamera(false);
          track.onunmute = () => { if (checkHealth()) markCamera(true); };
        }

        timer = window.setInterval(() => {
 fix/camera-reconnect-control
          const current = videoRef.current;
          const activeTrack = stream?.getVideoTracks()[0];
          const videoHealthy = Boolean(activeTrack && activeTrack.readyState === 'live' && !activeTrack.muted && current && current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
          if (!videoHealthy) {
            markCamera(false);
            return;
          }
          if (!cameraReadyRef.current) markCamera(true);
          if (!landmarker || !current) return;
=======
          if (!checkHealth()) { markCamera(false); return; }
          if (!cameraReadyRef.current) markCamera(true);
          if (!landmarker) return;
 main
          try {
            const result = landmarker.detectForVideo(video, performance.now());
            const faces = result.faceLandmarks || [];
            sustained('no_face', faces.length === 0, 4, 0.8, 'No face remained visible across consecutive camera checks.');
            sustained('multiple_faces', faces.length > 1, 3, 0.85, 'More than one face was visible across consecutive camera checks.');
            if (faces.length !== 1) {
              counters.current.gaze_away = 0;
              counters.current.head_turned_away = 0;
              return;
            }
            const p = faces[0];
            if (p.length > 473) {
              const irisA = p[468], irisB = p[473], eyeA1 = p[33], eyeA2 = p[133], eyeB1 = p[362], eyeB2 = p[263];
              const ratioA = (irisA.x - Math.min(eyeA1.x, eyeA2.x)) / Math.max(0.001, Math.abs(eyeA1.x - eyeA2.x));
              const ratioB = (irisB.x - Math.min(eyeB1.x, eyeB2.x)) / Math.max(0.001, Math.abs(eyeB1.x - eyeB2.x));
              const gazeOffset = Math.abs((ratioA + ratioB) / 2 - 0.5);
              sustained('gaze_away', gazeOffset > 0.24, 5, Math.min(0.95, 0.55 + gazeOffset), 'Eye direction appeared persistently away from the screen center.');
            }
            const nose = p[1], eyeLeft = p[33], eyeRight = p[263];
            const eyeWidth = Math.max(0.001, Math.abs(eyeRight.x - eyeLeft.x));
            const headOffset = Math.abs(nose.x - (eyeLeft.x + eyeRight.x) / 2) / eyeWidth;
            sustained('head_turned_away', headOffset > 0.19, 5, Math.min(0.95, 0.55 + headOffset), 'Head orientation appeared persistently turned away from the screen.');
          } catch {
            setMessage('The local camera model encountered an error. Camera access is still checked; ask the teacher for help.');
          }
        }, 650); fix/camera-reconnect-control
      } catch (error) {
        if (!stopped) {
          markCamera(false);
          setReconnecting(false);
          setMessage(error instanceof Error ? error.message : 'Camera monitoring could not start.');
=======

        try {
          const vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm');
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' },
            runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: 0.55,
            minFacePresenceConfidence: 0.55, minTrackingConfidence: 0.55
          });
        } catch {
          if (!stopped) setMessage('Camera is active, but AI face monitoring could not load. Keep the camera on and contact your teacher.');
 main
        }
      } catch (error) {
        if (!stopped) markCamera(false);
        if (!stopped) setMessage(error instanceof Error ? error.message : 'Camera monitoring could not start.');
      }
    }

    void start();
    return () => {
      stopped = true;
      cameraReadyRef.current = false;
 fix/camera-reconnect-control
=======
      setCameraReady(false);
 main
      onCameraState(false);
      if (timer !== undefined) window.clearInterval(timer);
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
      landmarker?.close();
      stream?.getTracks().forEach(track => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [attemptId, accessToken, onCameraState, reconnectAttempt]);

  return <section className="local-face-monitor" aria-live="polite">
    <div className="local-face-copy">
      <strong>{cameraReady ? 'Continuous AI-assisted camera monitoring' : 'Camera monitoring — exam locked'}</strong>
      <p>{message}</p>
 fix/camera-reconnect-control
      {!cameraReady && <button type="button" className="primary" disabled={reconnecting} onClick={() => { setReconnecting(true); setMessage('Requesting camera access again…'); setReconnectAttempt(value => value + 1); }}>{reconnecting ? 'Reconnecting camera…' : 'Reconnect camera'}</button>}
      <small>Privacy: face landmarks are processed in this browser. Only event type and confidence are sent to ExamGuard; no camera frames are uploaded or saved. Camera-loss and side-looking alerts are signals for teacher review.</small>
=======
      {teacherRequest && !cameraReady && <div className="notice">
        <b>Your teacher has requested that you reconnect the exam camera.</b>
        <p>Confirm below. Your browser may ask you to allow camera access again.</p>
        <button type="button" className="primary" disabled={responding} onClick={() => void acceptTeacherRequest()}>
          {responding ? 'Confirming request…' : 'Allow camera reconnect'}
        </button>
      </div>}
      <small>Privacy: face landmarks are processed in this browser. Only event metadata and camera/fullscreen/page-status heartbeats are sent to ExamGuard; no camera frames are uploaded or saved.</small  main
    </div>
    <video ref={videoRef} muted playsInline autoPlay aria-label="Local exam camera preview" />
  </section>;
}
