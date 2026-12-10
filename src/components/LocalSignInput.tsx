import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types/communication';
import {
  AlertIcon,
  CameraIcon,
  CardsIcon,
  KeyboardIcon,
  SparkleIcon,
  UploadIcon,
} from './Icons';

interface Props {
  stream: MediaStream | null;
  locale: Locale;
  hasConsent: boolean;
  onPick: (text: string) => void;
  onType: () => void;
  onPrompts: () => void;
}

interface Candidate {
  label: string;
  score: number;
}

interface TimingsMs {
  decode_validate?: number;
  mediapipe_init?: number;
  mediapipe_extract?: number;
  model_infer?: number;
  total?: number;
}

interface Diagnostics {
  duration_seconds: number;
  captured_frames: number;
  model_frames: number;
  pose_frames: number;
  hand_frames: number;
  tracked_frames?: number;
  tracking_coverage?: number;
  global_motion?: number;
  finger_motion?: number;
  top_score?: number;
  score_margin?: number;
  max_dim?: number;
  timings_ms?: TimingsMs;
}

type ResultStatus =
  | 'suggestions'
  | 'insufficient-tracking'
  | 'insufficient-motion'
  | 'uncertain';

type Phase = 'idle' | 'recording' | 'busy' | 'done' | 'cancelled' | 'error';

const DEFAULT_TIMEOUT_MS = 35000;
const REQUEST_TIMEOUT_MS = (() => {
  const parsed = Number(import.meta.env.VITE_INCLUDE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : DEFAULT_TIMEOUT_MS;
})();

const MAX_RECORDING_MS = 6000;

function getSupportedMimeType(): string | undefined {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return undefined;
  }
  return ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((value) =>
    window.MediaRecorder.isTypeSupported(value),
  );
}

function resolveClipContentType(clip: Blob): string {
  const declared = clip.type.split(';')[0].trim().toLowerCase();
  if (declared) return declared;
  const name = 'name' in clip && typeof clip.name === 'string' ? clip.name.toLowerCase() : '';
  if (name.endsWith('.webm')) return 'video/webm';
  if (name.endsWith('.mp4')) return 'video/mp4';
  if (name.endsWith('.mov')) return 'video/quicktime';
  return 'application/octet-stream';
}

function localizedError(code: string, hi: boolean): string {
  switch (code) {
    case 'offline':
      return hi
        ? 'स्थानीय साइन पहचान सेवा उपलब्ध नहीं है। पोर्ट 8791 पर सेवा शुरू करें, या नीचे लिखें / कार्ड चुनें।'
        : 'Local sign recognition service is offline. Start it on port 8791, or use Type a message / Choose a card.';
    case 'timeout':
      return hi
        ? 'क्लिप पढ़ने में अधिक समय लग गया और अनुरोध समय-सीमा पूरी हो गई। छोटी क्लिप आज़माएँ, या संदेश लिखें / कार्ड चुनें।'
        : 'Recognition timed out. Try a shorter clip, or type your message / choose a card.';
    case 'service_busy':
      return hi
        ? 'स्थानीय पहचान सेवा अभी व्यस्त है। कृपया थोड़ा रुककर दोबारा कोशिश करें।'
        : 'The local recognition service is busy right now. Please wait a moment and try again.';
    case 'unsupported_format':
      return hi
        ? 'यह वीडियो फ़ॉर्मैट समर्थित नहीं है। कृपया WebM, MP4 या MOV क्लिप चुनें।'
        : 'Unsupported video format. Please choose a WebM, MP4, or MOV clip.';
    case 'payload_too_large':
    case 'empty_payload':
      return hi
        ? 'क्लिप का आकार 1 बाइट से 20 MiB के बीच होना चाहिए।'
        : 'Clip size must be between 1 byte and 20 MiB.';
    case 'excessive_duration':
      return hi
        ? 'क्लिप 6.76 सेकंड से अधिक लंबी है। कृपया अधिकतम 6 सेकंड में एक ही साइन रिकॉर्ड करें।'
        : 'Clip exceeds 6.76 seconds. Record a single short sign within 6 seconds.';
    case 'excessive_resolution':
      return hi
        ? 'वीडियो रिज़ॉल्यूशन 1080p से अधिक है। कृपया 1080p या उससे छोटी क्लिप चुनें।'
        : 'Video resolution exceeds 1080p. Please choose a 1080p or smaller clip.';
    case 'invalid_video':
    case 'missing_timing':
    case 'incomplete_upload':
      return hi
        ? 'यह वीडियो क्लिप पढ़ी नहीं जा सकी। कृपया दोबारा रिकॉर्ड करें या दूसरी क्लिप चुनें।'
        : 'This video clip could not be decoded. Please record again or choose another clip.';
    case 'request_timeout':
      return hi
        ? 'क्लिप भेजते समय कनेक्शन समय-सीमा पूरी हो गई। कृपया दोबारा कोशिश करें।'
        : 'Timed out while sending the clip. Please try again.';
    case 'recorder_error':
      return hi
        ? 'कैमरा रिकॉर्डिंग शुरू या पूरी नहीं हो सकी। आप क्लिप अपलोड कर सकते हैं या संदेश लिख सकते हैं।'
        : 'Could not record from the camera. You can upload a clip, type your message, or choose a card.';
    default:
      return hi
        ? 'क्लिप पढ़ी नहीं जा सकी। स्थानीय सेवा और वीडियो फ़ॉर्मैट जाँचें।'
        : 'Could not read this clip. Check the local service and video format.';
  }
}

export function LocalSignInput({
  stream,
  locale,
  hasConsent,
  onPick,
  onType,
  onPrompts,
}: Props) {
  const hi = locale === 'hi';
  const [phase, setPhase] = useState<Phase>('idle');
  const [resultStatus, setResultStatus] = useState<ResultStatus | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | undefined>(undefined);
  const pendingControllerRef = useRef<AbortController | null>(null);
  const timeoutTimerRef = useRef<number | undefined>(undefined);
  const activeRequestIdRef = useRef(0);
  const unmountedRef = useRef(false);

  const supportedMime = getSupportedMimeType();
  const canRecordInBrowser = Boolean(supportedMime);

  // Stop any active unfinished recording safely if camera shuts down, while preserving completed results
  useEffect(() => {
    if (stream) return;
    const current = recorderRef.current;
    if (current && current.state !== 'inactive') {
      window.clearTimeout(recordTimerRef.current);
      current.onstop = null;
      current.onerror = null;
      try {
        current.stop();
      } catch {
        // Ignore recorder stop errors after stream tracks already ended
      }
      recorderRef.current = null;
      setPhase((prev) => (prev === 'recording' ? 'idle' : prev));
      setInfoNotice(
        hi
          ? 'कैमरा बंद हो गया। अधूरी रिकॉर्डिंग रद्द कर दी गई।'
          : 'Camera stopped. Unfinished recording was discarded.',
      );
    }
  }, [stream, hi]);

  // Immediately halt recording, abort pending recognition, and clear suggestions if consent is withdrawn
  useEffect(() => {
    if (hasConsent) return;
    activeRequestIdRef.current += 1;
    window.clearTimeout(recordTimerRef.current);
    window.clearTimeout(timeoutTimerRef.current);
    pendingControllerRef.current?.abort();
    pendingControllerRef.current = null;
    const current = recorderRef.current;
    if (current) {
      current.onstop = null;
      current.onerror = null;
      if (current.state !== 'inactive') {
        try {
          current.stop();
        } catch {
          // Ignore recorder stop errors after stream tracks stopped
        }
      }
      recorderRef.current = null;
    }
    setPhase('idle');
    setResultStatus(null);
    setErrorCode(null);
    setInfoNotice(null);
    setCandidates([]);
    setDiagnostics(null);
  }, [hasConsent]);

  // Full cleanup on unmount / navigation away
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      activeRequestIdRef.current += 1;
      window.clearTimeout(recordTimerRef.current);
      window.clearTimeout(timeoutTimerRef.current);
      pendingControllerRef.current?.abort();
      pendingControllerRef.current = null;
      const current = recorderRef.current;
      if (current) {
        current.onstop = null;
        current.onerror = null;
        if (current.state !== 'inactive') {
          try {
            current.stop();
          } catch {
            // Ignore errors during unmount
          }
        }
        recorderRef.current = null;
      }
    };
  }, []);

  async function recognize(clip: Blob) {
    if (!hasConsent) return;
    window.clearTimeout(timeoutTimerRef.current);
    pendingControllerRef.current?.abort();

    const requestId = ++activeRequestIdRef.current;
    const controller = new AbortController();
    pendingControllerRef.current = controller;

    let timedOut = false;
    timeoutTimerRef.current = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    setErrorCode(null);
    setInfoNotice(null);
    setResultStatus(null);
    setCandidates([]);
    setDiagnostics(null);
    setPhase('busy');

    try {
      const response = await fetch('/include-local/recognize', {
        method: 'POST',
        body: clip,
        signal: controller.signal,
        headers: { 'Content-Type': resolveClipContentType(clip) },
      });

      window.clearTimeout(timeoutTimerRef.current);

      if (unmountedRef.current || requestId !== activeRequestIdRef.current) {
        return;
      }

      let payload: Record<string, unknown> | null = null;
      try {
        payload = (await response.json()) as Record<string, unknown>;
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const serverCode =
          typeof payload?.code === 'string'
            ? payload.code
            : response.status === 502 || response.status === 504
              ? 'offline'
              : response.status === 503
                ? 'service_busy'
                : response.status === 415
                  ? 'unsupported_format'
                  : response.status === 413
                    ? 'payload_too_large'
                    : response.status === 408
                      ? 'request_timeout'
                      : 'generic';
        setErrorCode(serverCode);
        setPhase('error');
        return;
      }

      if (!payload || !Array.isArray(payload.candidates)) {
        setErrorCode('generic');
        setPhase('error');
        return;
      }

      const rawStatus = payload.status;
      const normalizedStatus: ResultStatus =
        rawStatus === 'suggestions' ||
        rawStatus === 'insufficient-tracking' ||
        rawStatus === 'insufficient-motion' ||
        rawStatus === 'uncertain'
          ? rawStatus
          : payload.candidates.length > 0
            ? 'suggestions'
            : 'insufficient-tracking';

      setResultStatus(normalizedStatus);
      setCandidates(payload.candidates as Candidate[]);
      setDiagnostics((payload.diagnostics as Diagnostics | undefined) ?? null);
      setPhase('done');
    } catch {
      window.clearTimeout(timeoutTimerRef.current);
      if (unmountedRef.current || requestId !== activeRequestIdRef.current) {
        return;
      }
      if (timedOut) {
        setErrorCode('timeout');
        setPhase('error');
        return;
      }
      if (controller.signal.aborted) {
        return;
      }
      setErrorCode('offline');
      setPhase('error');
    } finally {
      if (pendingControllerRef.current === controller) {
        pendingControllerRef.current = null;
      }
    }
  }

  function cancelRecognition() {
    if (phase !== 'busy') return;
    activeRequestIdRef.current += 1;
    window.clearTimeout(timeoutTimerRef.current);
    pendingControllerRef.current?.abort();
    pendingControllerRef.current = null;
    setErrorCode(null);
    setInfoNotice(null);
    setPhase('cancelled');
  }

  function startRecording() {
    if (!hasConsent || !stream || !supportedMime) return;
    setErrorCode(null);
    setInfoNotice(null);
    try {
      const next = new window.MediaRecorder(stream, { mimeType: supportedMime });
      const chunks: BlobPart[] = [];
      recorderRef.current = next;

      next.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      next.onerror = () => {
        next.onstop = null;
        window.clearTimeout(recordTimerRef.current);
        recorderRef.current = null;
        setErrorCode('recorder_error');
        setPhase('error');
      };
      next.onstop = () => {
        window.clearTimeout(recordTimerRef.current);
        recorderRef.current = null;
        if (chunks.length === 0) {
          setErrorCode('empty_payload');
          setPhase('error');
          return;
        }
        void recognize(new Blob(chunks, { type: supportedMime }));
      };

      next.start();
      setPhase('recording');
      recordTimerRef.current = window.setTimeout(() => {
        if (next.state === 'recording') {
          next.stop();
        }
      }, MAX_RECORDING_MS);
    } catch {
      setErrorCode('recorder_error');
      setPhase('error');
    }
  }

  function stopRecording() {
    const current = recorderRef.current;
    if (current && current.state === 'recording') {
      current.stop();
    }
  }

  const busy = phase === 'recording' || phase === 'busy';
  const showAlert =
    phase === 'error' ||
    (phase === 'done' && resultStatus !== 'suggestions');

  const feedbackMessage = (() => {
    if (phase === 'recording') {
      return hi
        ? 'रिकॉर्डिंग जारी है (अधिकतम 6 सेकंड)… साइन पूरा होने पर "रिकॉर्डिंग समाप्त करें" दबाएँ।'
        : 'Recording (up to 6 seconds)… Press "Finish sign" when done.';
    }
    if (phase === 'busy') {
      return hi
        ? 'आपकी क्लिप पढ़ी जा रही है… इसमें कुछ सेकंड लग सकते हैं।'
        : 'Reading your clip… This can take several seconds on CPU.';
    }
    if (phase === 'cancelled') {
      return hi
        ? 'ब्राउज़र में अनुरोध रद्द कर दिया गया। स्थानीय सेवा पृष्ठभूमि में पिछली क्लिप पूरी कर सकती है। आप नया साइन रिकॉर्ड कर सकते हैं।'
        : 'Request cancelled in the browser. Local processing may still finish in the background. You can record or choose another clip.';
    }
    if (phase === 'error') {
      return localizedError(errorCode ?? 'generic', hi);
    }
    if (phase === 'done') {
      if (resultStatus === 'suggestions' && candidates.length > 0) {
        return hi
          ? 'प्रायोगिक सुझाव (263 अंग्रेज़ी शब्दों की शब्दावली)। कुछ भी अपने आप नहीं भेजा जाता—यदि कोई शब्द आपके अर्थ से मेल खाता हो, तो जाँच और संपादन के लिए चुनें।'
          : 'Experimental suggestions (263-word English vocabulary). Nothing is sent automatically—select a word only if it matches your meaning to review and edit.';
      }
      if (resultStatus === 'insufficient-motion') {
        return hi
          ? 'पर्याप्त हाथ की गति नहीं दिखी। कुछ भी नहीं भेजा गया—कृपया साइन स्पष्ट रूप से करके दोबारा कोशिश करें, या नीचे संदेश लिखें / कार्ड चुनें।'
          : 'Not enough hand movement was detected. Nothing was sent—perform the sign clearly inside the frame and try again, or type / choose a card below.';
      }
      if (resultStatus === 'uncertain') {
        return hi
          ? 'मॉडल इस क्लिप के लिए विश्वसनीय शब्द सुझा नहीं सका। कुछ भी नहीं भेजा गया—दोबारा कोशिश करें, संदेश लिखें, या कार्ड चुनें।'
          : 'The model could not reliably suggest a word for this clip. Nothing was sent—try again, type your message, or choose a card below.';
      }
      return hi
        ? 'इस क्लिप में हाथ और ऊपरी शरीर स्पष्ट रूप से ट्रैक नहीं हो सके। कृपया दोनों हाथ और ऊपरी शरीर फ़्रेम में रखकर दोबारा कोशिश करें।'
        : 'Hands and upper body were not tracked clearly enough in this clip. Keep your upper body and hands in frame and try again.';
    }
    return infoNotice;
  })();

  const statusToneClass =
    phase === 'recording' || phase === 'busy'
      ? 'practice-status-bar--recording'
      : showAlert
        ? 'practice-status-bar--error'
        : phase === 'done' && candidates.length > 0
          ? 'practice-status-bar--ready'
          : '';

  return (
    <section
      className="local-sign-panel"
      aria-label={hi ? 'स्थानीय साइन पहचान' : 'Local sign recognition'}
    >
      <div className="local-sign-header">
        <div className="practice-panel-title-row">
          <SparkleIcon className="icon practice-panel-icon" />
          <h2 className="practice-panel-title">
            {hi ? 'एक साइन पहचानें' : 'Recognize one sign'}
          </h2>
        </div>
        <span className="practice-pill practice-pill--muted">
          {hi ? 'प्रायोगिक · 263 शब्द' : 'Experimental · 263 words'}
        </span>
      </div>

      <p className="local-sign-lead">
        {hi
          ? 'क्रम: कैमरा शुरू करें → एक साइन रिकॉर्ड करें (अधिकतम 6 सेकंड) → समाप्त करें → सुझाव चुनें → जाँचें और बदलें → भेजें। सुझाव केवल अंग्रेज़ी में हैं और अपने आप नहीं भेजे जाते।'
          : 'Flow: Start camera → Record one sign (up to 6s) → Finish → Review & edit → Send. Suggestions come from a limited 263-word English vocabulary and are never sent automatically.'}
      </p>

      {!canRecordInBrowser && (
        <div
          role="status"
          className="practice-status-bar practice-status-bar--error"
        >
          <AlertIcon className="icon icon-sm practice-status-icon" />
          <span>
            {hi
              ? 'यह ब्राउज़र सीधे वीडियो रिकॉर्डिंग का समर्थन नहीं करता। आप नीचे वीडियो क्लिप अपलोड कर सकते हैं, या संदेश लिखें / कार्ड चुनें।'
              : 'Direct camera recording is not supported in this browser. You can upload a short clip, type your message, or choose a card.'}
          </span>
        </div>
      )}

      <div className="action-row local-sign-actions">
        <button
          type="button"
          className="btn btn-primary btn-grow"
          disabled={!hasConsent || !stream || !canRecordInBrowser || phase === 'busy'}
          onClick={phase === 'recording' ? stopRecording : startRecording}
        >
          <CameraIcon className="icon" />
          <span>
            {phase === 'recording'
              ? hi
                ? 'रिकॉर्डिंग समाप्त करें'
                : 'Finish sign'
              : hi
                ? 'साइन रिकॉर्ड करें'
                : 'Record sign'}
          </span>
        </button>

        {phase === 'busy' ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={cancelRecognition}
          >
            <span>{hi ? 'रद्द करें' : 'Cancel'}</span>
          </button>
        ) : (
          <label
            className={`btn btn-lavender local-sign-upload ${busy || !hasConsent ? 'is-disabled' : ''}`}
          >
            <UploadIcon className="icon" />
            <span>{hi ? 'वीडियो चुनें' : 'Choose a clip'}</span>
            <input
              type="file"
              className="practice-file-input"
              accept="video/webm,video/mp4,video/quicktime,.mov,.mp4,.webm"
              disabled={busy || !hasConsent}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file && hasConsent) void recognize(file);
              }}
            />
          </label>
        )}
      </div>

      {!hasConsent && (
        <p className="practice-helper-note">
          {hi
            ? 'साइन रिकॉर्ड करने या वीडियो क्लिप चुनने से पहले ऊपर गोपनीयता सहमति बॉक्स चुनें। नीचे संदेश लिखना या कार्ड चुनना हमेशा खुला है।'
            : 'Check the privacy consent box above to record or choose a clip. Typing or choosing a card below is always available.'}
        </p>
      )}

      {hasConsent && !stream && canRecordInBrowser && phase === 'idle' && (
        <p className="practice-helper-note">
          {hi
            ? 'सीधे रिकॉर्ड करने के लिए ऊपर "कैमरा शुरू करें" दबाएँ, या पहले से रिकॉर्ड क्लिप चुनें।'
            : 'Start the camera above to record live, or choose a saved short clip.'}
        </p>
      )}

      {feedbackMessage && (
        <div
          className={`practice-status-bar ${statusToneClass} fade-in`}
          role={showAlert ? 'alert' : 'status'}
          aria-live={showAlert ? 'assertive' : 'polite'}
        >
          {showAlert && (
            <AlertIcon className="icon icon-sm practice-status-icon" />
          )}
          <span>{feedbackMessage}</span>
        </div>
      )}

      {candidates.length > 0 && (
        <div className="local-sign-suggestions fade-in">
          <span className="field-label">
            {hi
              ? 'सुझाए गए शब्द (संपादन के लिए चुनें)'
              : 'Suggested words (select to review and edit)'}
          </span>
          <div className="action-row">
            {candidates.map(({ label }) => (
              <button
                type="button"
                key={label}
                className="btn btn-lavender local-sign-candidate-btn"
                onClick={() => onPick(label)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {diagnostics && (
        <details className="practice-details local-sign-diagnostics">
          <summary className="practice-details-summary">
            {hi ? 'तकनीकी विवरण' : 'Technical diagnostics'}
          </summary>
          <div className="practice-details-body">
            <p>
              {hi ? 'रिकॉर्डिंग' : 'Recording'}:{' '}
              {diagnostics.duration_seconds.toFixed(2)} s ·{' '}
              {hi ? 'कैप्चर फ्रेम' : 'captured frames'}:{' '}
              {diagnostics.captured_frames} ·{' '}
              {hi ? 'मॉडल फ्रेम' : 'model frames'}: {diagnostics.model_frames}
            </p>
            <p>
              {hi ? 'शरीर' : 'Body'}: {diagnostics.pose_frames}/
              {diagnostics.model_frames} ·{' '}
              {hi ? 'हाथ' : 'Hands'}: {diagnostics.hand_frames}/
              {diagnostics.model_frames}
              {typeof diagnostics.tracked_frames === 'number' &&
                ` · ${hi ? 'संयुक्त ट्रैकिंग' : 'Joint pose+hand'}: ${diagnostics.tracked_frames}/${diagnostics.model_frames} (${Math.round((diagnostics.tracking_coverage ?? 0) * 100)}%)`}
            </p>
            {(typeof diagnostics.global_motion === 'number' ||
              typeof diagnostics.finger_motion === 'number') && (
              <p>
                {hi ? 'गति संकेतक' : 'Motion metrics'}: global{' '}
                {diagnostics.global_motion?.toFixed(2) ?? '—'}, finger{' '}
                {diagnostics.finger_motion?.toFixed(2) ?? '—'}
                {typeof diagnostics.top_score === 'number' &&
                  ` · raw top score ${diagnostics.top_score.toFixed(3)} (uncalibrated)`}
              </p>
            )}
            {diagnostics.timings_ms && (
              <p>
                {hi ? 'समय' : 'Latency'}:{' '}
                {((diagnostics.timings_ms.total ?? 0) / 1000).toFixed(2)} s
                (validate{' '}
                {((diagnostics.timings_ms.decode_validate ?? 0) / 1000).toFixed(
                  2,
                )}
                s, tracking{' '}
                {(
                  (diagnostics.timings_ms.mediapipe_extract ?? 0) / 1000
                ).toFixed(2)}
                s, model{' '}
                {((diagnostics.timings_ms.model_infer ?? 0) / 1000).toFixed(2)}
                s)
              </p>
            )}
          </div>
        </details>
      )}

      <div className="local-sign-fallbacks">
        <button
          type="button"
          className="btn btn-secondary btn-grow"
          onClick={onType}
        >
          <KeyboardIcon className="icon" />
          <span>{hi ? 'अपना संदेश लिखें' : 'Type my message'}</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-grow"
          onClick={onPrompts}
        >
          <CardsIcon className="icon" />
          <span>{hi ? 'कार्ड चुनें' : 'Choose a card'}</span>
        </button>
      </div>
    </section>
  );
}
