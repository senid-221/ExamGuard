import { useEffect, useRef, useState } from 'react';
import * as faceapi from '@vladmandic/face-api';

type Result = 'possible_match' | 'uncertain' | 'possible_mismatch' | 'no_face' | 'multiple_faces' | 'model_error';
type Props = { accessToken: string; attemptId: string; onReviewPending: (pending: boolean) => void; onApproved: (startedAt: string) => void };
const API = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/+$/, '');
const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';

function loadReferenceImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.naturalWidth > 0 && image.naturalHeight > 0
      ? resolve(image)
      : reject(new Error('The registered SDMS photo is empty or cannot be decoded. Ask the school IT Teacher to replace the student photo with a clear JPEG, PNG or WebP image.'));
    image.onerror = () => reject(new Error('The registered SDMS photo could not be decoded by this browser. Ask the school IT Teacher to replace the student photo with a clear JPEG, PNG or WebP image.'));
    image.src = dataUrl;
  });
}

export function LocalFaceMatch({ accessToken, attemptId, onReviewPending, onApproved }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const reviewPollRef = useRef<number | null>(null);
  // Keep parent callbacks fresh without restarting the camera effect on each parent render.
  const onReviewPendingRef = useRef(onReviewPending);
  const onApprovedRef = useRef(onApproved);
  onReviewPendingRef.current = onReviewPending;
  onApprovedRef.current = onApproved;
  const [status, setStatus] = useState('Preparing private identity check…');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [reference, setReference] = useState<HTMLImageElement | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    async function setup() {
      let stage = 'Connecting to the SDMS identity service';
      setCameraReady(false);
      try {
        setStatus('Loading your registered SDMS photo…');
        const response = await fetch(`${API}/api/identity/my-reference-photo`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store'
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          onReviewPendingRef.current(false);
          if (response.status === 404) throw new Error(data.message || 'Your SDMS reference photo has not been registered. Ask the school IT Teacher to add the photo before starting the exam.');
          if (response.status === 503) throw new Error(data.message || 'The school identity-photo service is not configured. Contact the platform administrator.');
          throw new Error(data.message || 'Could not retrieve your SDMS reference photo. Ask the school IT Teacher to check your student record.');
        }
        const data = await response.json();
        if (typeof data.dataUrl !== 'string' || !data.dataUrl.startsWith('data:image/')) {
          throw new Error('The SDMS reference photo response is invalid. Ask the school IT Teacher to check the registered photo.');
        }
        stage = 'Opening the registered SDMS photo';
        const image = await loadReferenceImage(data.dataUrl);
        if (stopped) return;
        setReference(image);
        stage = 'Downloading face verification models';
        setStatus('Loading secure face verification models…');
        await Promise.all([
          faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
        ]);
        if (stopped) return;
        // After the Agent relaunches Edge in kiosk mode, reuse the teacher's existing approval.
        const priorReviewResponse = await fetch(`${API}/api/identity/match-reviews/attempt/${attemptId}`, {
          headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store'
        });
        if (priorReviewResponse.ok) {
          const priorReviewData = await priorReviewResponse.json();
          if (priorReviewData.review?.status === 'approved' && priorReviewData.review.started_at) {
            setStatus('Your teacher has already confirmed your identity. Reconnecting to the active kiosk session…');
            onReviewPendingRef.current(false);
            onApprovedRef.current(priorReviewData.review.started_at);
            return;
          }
        }
        stage = 'Opening the camera';
        setStatus('Requesting camera permission…');
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access requires HTTPS and a browser that supports camera access. Open ExamGuard using its secure HTTPS address.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
        });
        if (stopped) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        if (!videoRef.current) throw new Error('Camera preview unavailable.');
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (videoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !videoRef.current.videoWidth || !videoRef.current.videoHeight) {
          await new Promise<void>((resolve, reject) => {
            const video = videoRef.current;
            if (!video) return reject(new Error('Camera preview unavailable.'));
            let settled = false;
            const cleanup = () => {
              window.clearTimeout(timeout);
              video.removeEventListener('loadeddata', onLoaded);
              video.removeEventListener('playing', onLoaded);
              video.removeEventListener('resize', onLoaded);
              video.removeEventListener('error', onError);
            };
            const finish = (error?: Error) => {
              if (settled) return;
              settled = true;
              cleanup();
              if (error) reject(error);
              else resolve();
            };
            const onLoaded = () => {
              if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) finish();
            };
            const onError = () => finish(new Error('The camera opened but could not provide a usable live video frame.'));
            const timeout = window.setTimeout(() => finish(new Error('Camera preview stayed black. Check Windows camera privacy settings and the ExamGuard camera permission, then reconnect the camera.')), 12000);
            video.addEventListener('loadeddata', onLoaded);
            video.addEventListener('playing', onLoaded);
            video.addEventListener('resize', onLoaded);
            video.addEventListener('error', onError);
            onLoaded();
          });
        }
        if (stopped) return;
        setCameraReady(videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0);
        setStatus('Camera ready. Center your face and select Verify identity.');
      } catch (error) {
        if (!stopped) {
          setCameraReady(false);
          onReviewPendingRef.current(false);
          const message = error instanceof Error ? error.message : 'Unknown browser error.';
          setStatus(`${stage}: ${message}`);
        }
      }
    }
    void setup();
    return () => {
      stopped = true;
      setCameraReady(false);
      stream?.getTracks().forEach(track => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
      if (reviewPollRef.current !== null) window.clearInterval(reviewPollRef.current);
    };
  }, [accessToken, attemptId]);

  async function verify() {
    if (!reference || !cameraReady || !videoRef.current || videoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || busy || result) return;
    setBusy(true);
    setStatus('Comparing locally on this device…');
    let outcome: Result = 'model_error';
    try {
      const options = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.55 });
      const referenceFaces = await faceapi.detectAllFaces(reference, options).withFaceLandmarks().withFaceDescriptors();
      const liveFaces = await faceapi.detectAllFaces(videoRef.current, options).withFaceLandmarks().withFaceDescriptors();
      if (liveFaces.length === 0 || referenceFaces.length === 0) outcome = 'no_face';
      else if (liveFaces.length > 1 || referenceFaces.length > 1) outcome = 'multiple_faces';
      else {
        const distance = faceapi.euclideanDistance(referenceFaces[0].descriptor, liveFaces[0].descriptor);
        // Conservative bands are advisory only; they are not validated biometric thresholds.
        outcome = distance <= 0.45 ? 'possible_match' : distance <= 0.60 ? 'uncertain' : 'possible_mismatch';
      }
    } catch {
      outcome = 'model_error';
    }

    try {
      const response = await fetch(`${API}/api/identity/match-reviews`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, result: outcome })
      });
      if (!response.ok) throw new Error('Could not send identity result to your teacher. Retry or ask the supervisor.');
      setResult(outcome);
      onReviewPendingRef.current(true);
      setStatus(outcome === 'possible_match'
        ? 'The local comparison suggests a possible match. Your teacher will confirm the result.'
        : 'The comparison is uncertain or needs attention. Your teacher must review it before you continue.');

      reviewPollRef.current = window.setInterval(async () => {
        try {
          const statusResponse = await fetch(`${API}/api/identity/match-reviews/attempt/${attemptId}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: 'no-store'
          });
          if (!statusResponse.ok) return;
          const statusData = await statusResponse.json();
          const review = statusData.review;
          if (review?.status === 'approved' && review.started_at) {
            if (reviewPollRef.current !== null) window.clearInterval(reviewPollRef.current);
            reviewPollRef.current = null;
            onReviewPendingRef.current(false);
            onApprovedRef.current(review.started_at);
            setStatus('Your teacher confirmed your identity. You may continue the examination.');
          } else if (review?.status === 'needs_rescan') {
            if (reviewPollRef.current !== null) window.clearInterval(reviewPollRef.current);
            reviewPollRef.current = null;
            onReviewPendingRef.current(false);
            setResult(null);
            setStatus('Your teacher requested another scan. Center your face and verify again.');
          } else if (review?.status === 'rejected') {
            if (reviewPollRef.current !== null) window.clearInterval(reviewPollRef.current);
            reviewPollRef.current = null;
            setStatus('Your identity could not be confirmed. Please speak to your teacher for a manual check.');
          }
        } catch {
          // Continue waiting for the teacher decision.
        }
      }, 4000);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not request teacher review.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="local-face-monitor" aria-live="polite">
    <div className="local-face-copy">
      <strong>SDMS identity check</strong>
      <p>{status}</p>
      <small>Reference photo and camera frames are compared in this browser. No camera image or face descriptor is uploaded. Only the result category is sent for teacher review.</small>
      <button className="primary" onClick={() => void verify()} disabled={busy || !reference || !cameraReady || Boolean(result)}>
        {busy ? 'Checking…' : result ? 'Sent for teacher review' : 'Verify identity'}
      </button>
    </div>
    <video ref={videoRef} muted playsInline autoPlay aria-label="Live identity verification camera" />
  </section>;
}
