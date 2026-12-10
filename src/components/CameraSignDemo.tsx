import { useEffect, useRef, useState } from 'react';
import {
  DrawingUtils,
  FilesetResolver,
  HandLandmarker,
} from '@mediapipe/tasks-vision';

import { LocalSignInput } from './LocalSignInput';

import type { Translations } from '../data/translations';
import type { Locale, SignCameraAdapter } from '../types/communication';

import {
  AlertIcon,
  ArrowLeftIcon,
  CameraIcon,
  CardsIcon,
  KeyboardIcon,
  RefreshIcon,
  ShieldIcon,
  SparkleIcon,
} from './Icons';

interface CameraSignDemoProps {
  locale: Locale;
  t: Translations;
  cameraAdapter: SignCameraAdapter;
  onPickWord: (word: string) => void;
  onContinueWithText: () => void;
  onContinueWithPrompts: () => void;
  onBack: () => void;
}

const INCLUDE_LOCAL_ENABLED = import.meta.env.VITE_INCLUDE_LOCAL === 'true';
const PUBLIC_DEMO_MODE = import.meta.env.VITE_PUBLIC_DEMO === 'true';

export function CameraSignDemo({
  locale,
  t,
  cameraAdapter,
  onPickWord,
  onContinueWithText,
  onContinueWithPrompts,
  onBack,
}: CameraSignDemoProps) {
  // This controls Shaurya's existing simulated recognition demo (shown when INCLUDE_LOCAL is disabled).
  const [status, setStatus] = useState<'idle' | 'scanning' | 'uncertain'>(
    'idle',
  );

  // Explicit opt-in consent before camera capture or video clip upload.
  const [cameraConsent, setCameraConsent] = useState(false);
  const [consentWithdrawn, setConsentWithdrawn] = useState(false);

  // These states control the real camera preview.
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');

  // This state describes the hand-tracking model.
  const [trackingStatus, setTrackingStatus] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Focus the heading when this screen opens.
  // Release the camera when the user leaves the screen.
  useEffect(() => {
    headingRef.current?.focus();

    return () => {
      requestIdRef.current += 1;
      streamRef.current?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (status === 'uncertain') {
      resultRef.current?.focus();
    }
  }, [status]);

  // Load MediaPipe and draw landmarks while the camera is active.
  useEffect(() => {
    if (!cameraActive) {
      return;
    }

    let cancelled = false;
    let animationFrameId = 0;
    let handLandmarker: HandLandmarker | null = null;
    let lastVideoTime = -1;

    const startHandTracking = async () => {
      setTrackingStatus('loading');

      try {
        // Load the runtime that matches the installed MediaPipe version.
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
        );

        if (cancelled) return;

        const createdLandmarker = await HandLandmarker.createFromOptions(
          vision,
          {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            },
            runningMode: 'VIDEO',
            numHands: 2,
          },
        );

        if (cancelled) {
          createdLandmarker.close();
          return;
        }

        handLandmarker = createdLandmarker;
        setTrackingStatus('ready');

        const drawFrame = () => {
          if (cancelled || !handLandmarker) return;

          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (!video || !canvas) {
            animationFrameId = requestAnimationFrame(drawFrame);
            return;
          }

          const context = canvas.getContext('2d');

          if (!context) {
            setTrackingStatus('error');
            return;
          }

          if (
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            if (
              canvas.width !== video.videoWidth ||
              canvas.height !== video.videoHeight
            ) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }

            // Only process a frame once.
            if (video.currentTime !== lastVideoTime) {
              lastVideoTime = video.currentTime;

              try {
                const result = handLandmarker.detectForVideo(
                  video,
                  performance.now(),
                );

                context.clearRect(0, 0, canvas.width, canvas.height);

                const drawingUtils = new DrawingUtils(context);

                for (const landmarks of result.landmarks) {
                  drawingUtils.drawConnectors(
                    landmarks,
                    HandLandmarker.HAND_CONNECTIONS,
                    { color: '#8B5CF6', lineWidth: 3 },
                  );

                  drawingUtils.drawLandmarks(landmarks, {
                    color: '#19B99A',
                    lineWidth: 1,
                    radius: 4,
                  });
                }
              } catch (error) {
                console.error('Hand tracking failed:', error);
                context.clearRect(0, 0, canvas.width, canvas.height);
                setTrackingStatus('error');
                return;
              }
            }
          }

          animationFrameId = requestAnimationFrame(drawFrame);
        };

        animationFrameId = requestAnimationFrame(drawFrame);
      } catch (error) {
        console.error('Could not load hand tracking:', error);

        if (!cancelled) {
          setTrackingStatus('error');
        }
      }
    };

    void startHandTracking();

    // Stop the drawing loop and free the model when the camera stops
    // or the user leaves this screen.
    return () => {
      cancelled = true;
      cancelAnimationFrame(animationFrameId);
      handLandmarker?.close();

      const canvas = canvasRef.current;
      const context = canvas?.getContext('2d');

      if (canvas && context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [cameraActive]);

  const startCamera = async () => {
    if (!cameraConsent) return;
    setCameraError('');
    setConsentWithdrawn(false);
    setCameraStarting(true);

    const requestId = ++requestIdRef.current;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access is not available in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      // If the screen closed while permission was pending, release the camera.
      if (requestId !== requestIdRef.current || !videoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      // Stop any previous stream defensively before attaching the new one.
      streamRef.current?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });

      const handleTrackEnded = () => {
        if (streamRef.current !== stream) return;
        streamRef.current = null;
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        setCameraStream(null);
        setCameraActive(false);
        setTrackingStatus('idle');
      };
      stream.getVideoTracks().forEach((track) => {
        track.onended = handleTrackEnded;
      });

      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      setCameraStream(stream);
      setCameraActive(true);
    } catch (error) {
      console.error('Could not open camera:', error);

      if (requestId === requestIdRef.current) {
        setCameraError(
          locale === 'hi'
            ? 'कैमरा नहीं खुल सका। कृपया ब्राउज़र की कैमरा अनुमति जाँचें।'
            : 'Could not open the camera. Please check your browser camera permissions.',
        );
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setCameraStarting(false);
      }
    }
  };

  const stopCamera = () => {
    requestIdRef.current += 1;

    streamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraStream(null);
    setCameraActive(false);
    setCameraStarting(false);
    setTrackingStatus('idle');
  };

  const handleConsentChange = (checked: boolean) => {
    if (checked) {
      setCameraConsent(true);
      setConsentWithdrawn(false);
      return;
    }
    setCameraConsent(false);
    stopCamera();
    setConsentWithdrawn(true);
  };

  const handleRunDemo = async () => {
    setStatus('scanning');
    await cameraAdapter.captureSignDemo(locale);
    setStatus('uncertain');
  };

  return (
    <section
      className="view-stack fade-in"
      aria-labelledby="camera-demo-heading"
    >
      <div className="panel camera-panel-stack">
        <div className="camera-top-row">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onBack}
          >
            <ArrowLeftIcon className="icon icon-sm" />
            <span>{t.camera.backButton}</span>
          </button>

          {INCLUDE_LOCAL_ENABLED ? (
            <span className="demo-chip">
              <SparkleIcon className="icon icon-sm" />
              <span>
                {locale === 'hi'
                  ? 'प्रायोगिक स्थानीय पहचान'
                  : 'Experimental local ISL'}
              </span>
            </span>
          ) : PUBLIC_DEMO_MODE ? (
            <span className="demo-chip">
              <CameraIcon className="icon icon-sm" />
              <span>
                {locale === 'hi'
                  ? 'होस्टेड प्रीव्यू · हाथ ट्रैकिंग'
                  : 'Hosted preview · Hand tracking'}
              </span>
            </span>
          ) : (
            <span className="demo-chip">
              <CameraIcon className="icon icon-sm" />
              <span>{t.camera.demoBadge}</span>
            </span>
          )}
        </div>

        <h1
          id="camera-demo-heading"
          ref={headingRef}
          tabIndex={-1}
          className="view-title"
        >
          {INCLUDE_LOCAL_ENABLED
            ? locale === 'hi'
              ? 'साइन कैमरा · स्थानीय पहचान'
              : 'Sign camera · Local recognition'
            : PUBLIC_DEMO_MODE
              ? locale === 'hi'
                ? 'साइन कैमरा · हाथ ट्रैकिंग प्रीव्यू'
                : 'Sign camera · Hand-tracking preview'
              : t.camera.heading}
        </h1>

        <section
          className="privacy-consent-card"
          aria-labelledby="camera-privacy-heading"
        >
          <div className="privacy-consent-header">
            <ShieldIcon className="icon icon-sm privacy-consent-icon" />
            <h2 id="camera-privacy-heading" className="privacy-consent-title">
              {locale === 'hi'
                ? 'गोपनीयता और कैमरा सहमति'
                : 'Privacy & camera consent'}
            </h2>
          </div>

          <ul className="privacy-consent-list">
            <li>
              {locale === 'hi'
                ? 'स्थानीय और अस्थायी: कैमरा और वीडियो क्लिप इसी डिवाइस पर रहते हैं और प्रोसेसिंग के बाद तुरंत हटा दिए जाते हैं—कुछ भी सेव नहीं होता। प्रोसेसिंग के दौरान रद्द करने या सहमति वापस लेने पर ब्राउज़र तुरंत रुकता है, लेकिन अस्थायी क्लिप हटने से पहले स्थानीय प्रोसेसिंग पूरी हो सकती है।'
                : 'Local & temporary: Camera and video clips stay on this device and are deleted immediately after processing—never saved. If you cancel or withdraw consent mid-processing, the browser stops right away, though local backend processing may finish before the temporary clip is deleted.'}
            </li>
            <li>
              {locale === 'hi'
                ? 'संदेश नियंत्रण: कुछ भी अपने आप नहीं भेजा जाता। केवल वही संदेश सहायता कर्मी को दिखता है जिसे आप जाँचकर भेजते हैं (केवल अस्थायी मेमोरी में)।'
                : 'Message visibility: Nothing is sent automatically. Only messages you review and press Send on are shown to the desk (in memory only).'}
            </li>
            <li>
              {locale === 'hi'
                ? 'वैकल्पिक और वापस लेने योग्य: आप बिना कैमरे के कभी भी संदेश लिख सकते हैं या कार्ड चुन सकते हैं। नीचे सहमति हटाकर, कैमरा बंद करके, या "बातचीत मिटाएँ और समाप्त करें" चुनकर सहमति कभी भी वापस लें।'
                : 'Optional & revocable: You can type or choose a card anytime without camera consent. Uncheck below, stop the camera, or use Clear & end conversation to withdraw consent.'}
            </li>
          </ul>

          <label
            htmlFor="camera-consent-checkbox"
            className="privacy-consent-toggle"
          >
            <input
              id="camera-consent-checkbox"
              type="checkbox"
              className="privacy-consent-checkbox"
              checked={cameraConsent}
              onChange={(event) => handleConsentChange(event.target.checked)}
            />
            <span>
              {locale === 'hi'
                ? 'मैं इस डिवाइस पर अस्थायी स्थानीय कैमरा/वीडियो प्रोसेसिंग के लिए सहमति देता/देती हूँ।'
                : 'I consent to temporary local camera and video processing on this device.'}
            </span>
          </label>

          {consentWithdrawn && (
            <p className="privacy-consent-status" role="status">
              {locale === 'hi'
                ? 'कैमरा सहमति वापस ले ली गई। कैमरा बंद कर दिया गया और ब्राउज़र अनुरोध रद्द हो गया (यदि कोई क्लिप स्थानीय रूप से प्रोसेस हो रही थी, तो वह पूरी होने पर तुरंत हट जाएगी)। आप नीचे लिखकर या कार्ड चुनकर बात जारी रख सकते हैं।'
                : 'Camera consent withdrawn. Camera stopped and browser requests cancelled (if a clip was already processing locally, it will finish and be deleted immediately). You can still type or choose a card below.'}
            </p>
          )}
        </section>

        <div
          className="viewfinder"
          role="region"
          aria-label={locale === 'hi' ? 'कैमरा प्रीव्यू' : 'Camera preview'}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              display: cameraActive ? 'block' : 'none',
            }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              aria-label={
                locale === 'hi'
                  ? 'लाइव कैमरा वीडियो'
                  : 'Live camera video'
              }
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
                borderRadius: '12px',
              }}
            />

            <canvas
              ref={canvasRef}
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
              }}
            />
          </div>

          {!cameraActive && (
            <p className="viewfinder-caption">
              {locale === 'hi'
                ? 'कैमरा प्रीव्यू शुरू करने के लिए नीचे दिया गया बटन दबाएँ।'
                : 'Press the button below to start the camera preview.'}
            </p>
          )}
        </div>

        {cameraError && (
          <div
            role="alert"
            className="practice-status-bar practice-status-bar--error"
          >
            <AlertIcon className="icon icon-sm practice-status-icon" />
            <span>{cameraError}</span>
          </div>
        )}

        <div className="action-row">
          <button
            type="button"
            className={`btn btn-grow ${cameraActive ? 'btn-secondary' : 'btn-lavender'}`}
            disabled={cameraStarting || (!cameraActive && !cameraConsent)}
            onClick={cameraActive ? stopCamera : startCamera}
          >
            <CameraIcon className="icon" />
            <span>
              {cameraStarting
                ? locale === 'hi'
                  ? 'कैमरा शुरू हो रहा है…'
                  : 'Starting camera…'
                : cameraActive
                  ? locale === 'hi'
                    ? 'कैमरा बंद करें'
                    : 'Stop camera'
                  : locale === 'hi'
                    ? 'कैमरा शुरू करें'
                    : 'Start camera'}
            </span>
          </button>
        </div>

        {cameraActive && (
          <p
            className={`practice-status-bar ${
              trackingStatus === 'ready'
                ? 'practice-status-bar--ready'
                : trackingStatus === 'error'
                  ? 'practice-status-bar--error'
                  : 'practice-status-bar--loading'
            }`}
            role={trackingStatus === 'error' ? 'alert' : 'status'}
          >
            {trackingStatus === 'error' && (
              <AlertIcon className="icon icon-sm practice-status-icon" />
            )}
            <span>
              {trackingStatus === 'loading' &&
                (locale === 'hi'
                  ? 'हाथ ट्रैकिंग लोड हो रही है…'
                  : 'Loading hand tracking…')}

              {trackingStatus === 'ready' &&
                (locale === 'hi'
                  ? 'हाथ ट्रैकिंग चालू है। अपना ऊपरी शरीर और हाथ कैमरे के सामने रखें।'
                  : 'Hand tracking is ready. Keep your upper body and hands in front of the camera.')}

              {trackingStatus === 'error' &&
                (locale === 'hi'
                  ? 'हाथ ट्रैकिंग लोड नहीं हो सकी। इंटरनेट जाँचें और दोबारा कोशिश करें।'
                  : 'Hand tracking could not load. Check your internet connection and try again.')}
            </span>
          </p>
        )}

        {INCLUDE_LOCAL_ENABLED ? (
          <LocalSignInput
            stream={cameraStream}
            locale={locale}
            hasConsent={cameraConsent}
            onPick={onPickWord}
            onType={onContinueWithText}
            onPrompts={onContinueWithPrompts}
          />
        ) : PUBLIC_DEMO_MODE ? (
          <section
            className="public-camera-notice"
            aria-labelledby="public-camera-scope-heading"
          >
            <h2
              id="public-camera-scope-heading"
              className="privacy-consent-title"
            >
              {locale === 'hi'
                ? 'स्थानीय AI साइन पहचान (होस्टेड संस्करण में उपलब्ध नहीं)'
                : 'Local AI sign recognition (not hosted in this web preview)'}
            </h2>
            <p className="local-sign-lead">
              {locale === 'hi'
                ? 'वास्तविक INCLUDE ISL साइन पहचान स्थानीय CPU पर चलती है और हमारे रिकॉर्डेड डेमो वीडियो में दिखाई गई है। इस निःशुल्क होस्टेड संस्करण में लाइव ब्राउज़र हाथ-ट्रैकिंग प्रीव्यू, गोपनीयता सहमति, त्वरित कार्ड, संदेश लेखन और लाइव डेस्क अनुवाद पूरी तरह काम करते हैं।'
                : 'Real INCLUDE ISL sign recognition runs on local CPU and is demonstrated in our recorded video—it is unavailable on this free hosted web server. Live browser hand-tracking preview, privacy consent, quick cards, manual typing, and two-way translated desk relay all work live here.'}
            </p>
            <div className="local-sign-fallbacks">
              <button
                type="button"
                className="btn btn-primary btn-grow"
                onClick={onContinueWithPrompts}
              >
                <CardsIcon className="icon" />
                <span>{t.camera.choosePromptButton}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-grow"
                onClick={onContinueWithText}
              >
                <KeyboardIcon className="icon" />
                <span>{t.camera.typeOwnButton}</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            <p className="practice-helper-note">
              {locale === 'hi'
                ? 'यह हाथ ट्रैकिंग का प्रयोग है। अभी साइन पहचान चालू नहीं है।'
                : 'This is a hand-tracking experiment. Sign recognition is not active yet.'}
            </p>

            {/* Existing simulated recognition flow (only when VITE_INCLUDE_LOCAL is disabled). */}
            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary btn-grow"
                disabled={status === 'scanning'}
                onClick={handleRunDemo}
              >
                {status === 'uncertain' ? (
                  <RefreshIcon className="icon" />
                ) : (
                  <CameraIcon className="icon" />
                )}

                <span>
                  {status === 'scanning'
                    ? t.camera.scanningLabel
                    : status === 'uncertain'
                      ? t.camera.retryDemoButton
                      : t.camera.startDemoButton}
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      {!INCLUDE_LOCAL_ENABLED && status === 'uncertain' && (
        <div
          ref={resultRef}
          tabIndex={-1}
          className="panel uncertain-panel"
          role="region"
          aria-live="polite"
          aria-labelledby="uncertain-result-title"
        >
          <div className="uncertain-message-row">
            <AlertIcon className="icon uncertain-icon" />
            <h2 id="uncertain-result-title" className="uncertain-title">
              {t.camera.uncertainMessage}
            </h2>
          </div>

          <div className="fallback-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={onContinueWithPrompts}
            >
              <CardsIcon className="icon" />
              <span>{t.camera.choosePromptButton}</span>
            </button>

            <button
              type="button"
              className="btn btn-lavender"
              onClick={onContinueWithText}
            >
              <KeyboardIcon className="icon" />
              <span>{t.camera.typeOwnButton}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
