import { useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

type Signal = 'no_face' | 'multiple_faces' | 'gaze_away' | 'head_turned_away';
type Props = { attemptId: string; accessToken: string };
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function LocalProctorMonitor({ attemptId, accessToken }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const counters = useRef<Record<string, number>>({});
  const lastSent = useRef<Record<string, number>>({});
  const [message, setMessage] = useState('Starting local camera integrity checks…');
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let landmarker: FaceLandmarker | null = null;
    let timer: number | undefined;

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
        setMessage('Camera checks are running locally; signal upload is temporarily unavailable.');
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
        const vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm');
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' },
          runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: 0.55,
          minFacePresenceConfidence: 0.55, minTrackingConfidence: 0.55
        });
        if (stopped) return;
        setCameraReady(true);
        setMessage('Local camera monitoring is active. Video is not uploaded or recorded.');
        timer = window.setInterval(() => {
          const current = videoRef.current;
          if (!landmarker || !current || current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
          try {
            const result = landmarker.detectForVideo(current, performance.now());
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
            setMessage('The local camera model encountered an error. Ask the teacher to check the camera.');
          }
        }, 650);
      } catch (error) {
        if (!stopped) setMessage(error instanceof Error ? error.message : 'Camera monitoring could not start.');
      }
    }

    void start();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearInterval(timer);
      landmarker?.close();
      stream?.getTracks().forEach(track => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [attemptId, accessToken]);

  return <section className="local-face-monitor" aria-live="polite">
    <div className="local-face-copy">
      <strong>{cameraReady ? 'AI-assisted camera monitoring' : 'Camera monitoring'}</strong>
      <p>{message}</p>
      <small>Privacy: face landmarks are processed in this browser. Only event type and confidence are sent to ExamGuard; no camera frames are uploaded or saved. Side-looking signals are approximate and must be reviewed by a teacher.</small>
    </div>
    <video ref={videoRef} muted playsInline autoPlay aria-label="Local exam camera preview" />
  </section>;
}
