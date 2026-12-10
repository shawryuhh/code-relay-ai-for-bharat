import { useEffect, useRef, useState } from 'react';
import {
  DrawingUtils,
  FilesetResolver,
  HandLandmarker,
} from '@mediapipe/tasks-vision';

import {
  AlertIcon,
  ArrowLeftIcon,
  CameraIcon,
  DownloadIcon,
  ShieldIcon,
  SparkleIcon,
  UploadIcon,
} from './Icons';
import { BrandMark } from './PromptIllustration';

type Point = {
  x: number;
  y: number;
  z: number;
};

type RecordedFrame = {
  timeMs: number;
  hands: Point[][];
};

type Recording = {
  label: string;
  durationMs: number;
  frames: RecordedFrame[];
};

type PracticeModel = {
  centers: Record<string, number[]>;
};

type Prediction = {
  label: string;
  openDistance: number;
  fistDistance: number;
  usableFrames: number;
};

type StatusTone = 'idle' | 'loading' | 'ready' | 'recording' | 'error';
type ModelState = 'empty' | 'loaded' | 'error';

const RECORDING_DURATION_MS = 3000;
const PRACTICE_LABELS = ['practice-open', 'practice-fist'];

// Convert a recording into the same features used by the Python script.
function recordingToFeatures(recording: Recording): {
  features: number[];
  usableFrames: number;
} | null {
  const usableFrames: number[][] = [];

  for (const frame of recording.frames) {
    const hand = frame.hands[0];

    if (!hand || hand.length !== 21) continue;

    const wrist = hand[0];
    const middleKnuckle = hand[9];

    const handSize = Math.hypot(
      middleKnuckle.x - wrist.x,
      middleKnuckle.y - wrist.y,
    );

    if (handSize < 0.000001) continue;

    const features: number[] = [];

    for (const point of hand) {
      features.push((point.x - wrist.x) / handSize);
      features.push((point.y - wrist.y) / handSize);
    }

    usableFrames.push(features);
  }

  if (usableFrames.length === 0) return null;

  const featureCount = usableFrames[0].length;

  const averages = Array.from({ length: featureCount }, (_, index) => {
    const total = usableFrames.reduce(
      (sum, frameFeatures) => sum + frameFeatures[index],
      0,
    );

    return total / usableFrames.length;
  });

  return {
    features: averages,
    usableFrames: usableFrames.length,
  };
}

function vectorDistance(first: number[], second: number[]): number {
  return Math.sqrt(
    first.reduce((sum, value, index) => {
      return sum + (value - second[index]) ** 2;
    }, 0),
  );
}

function isValidModel(value: unknown): value is PracticeModel {
  if (!value || typeof value !== 'object') return false;

  const possibleModel = value as { centers?: unknown };

  if (!possibleModel.centers || typeof possibleModel.centers !== 'object') {
    return false;
  }

  const centers = possibleModel.centers as Record<string, unknown>;

  return PRACTICE_LABELS.every((label) => {
    const vector = centers[label];

    return (
      Array.isArray(vector) &&
      vector.length === 42 &&
      vector.every(
        (item) => typeof item === 'number' && Number.isFinite(item),
      )
    );
  });
}

export function LandmarkPractice() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const animationRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);

  const recordingStartRef = useRef<number | null>(null);
  const recordingFramesRef = useRef<RecordedFrame[]>([]);
  const recordingLabelRef = useRef('');

  const [label, setLabel] = useState('');
  const [labelError, setLabelError] = useState(false);
  const [status, setStatus] = useState('Camera is off.');
  const [statusTone, setStatusTone] = useState<StatusTone>('idle');
  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [recording, setRecording] = useState(false);

  const [latestRecording, setLatestRecording] = useState<Recording | null>(
    null,
  );

  const [model, setModel] = useState<PracticeModel | null>(null);
  const [selectedModelName, setSelectedModelName] = useState('');
  const [modelState, setModelState] = useState<ModelState>('empty');
  const [modelStatus, setModelStatus] = useState('No practice model loaded.');
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [predictionError, setPredictionError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = 'en';
    document.title = 'Project Unheard — Camera practice';
  }, []);

  const stopResources = () => {
    requestIdRef.current += 1;

    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }

    landmarkerRef.current?.close();
    landmarkerRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');

    if (canvas && context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    }

    recordingStartRef.current = null;
    recordingFramesRef.current = [];
  };

  useEffect(() => {
    return () => {
      stopResources();
    };
  }, []);

  const stopCamera = () => {
    stopResources();

    setCameraActive(false);
    setStarting(false);
    setRecording(false);
    setStatus('Camera is off. Any unfinished recording was discarded.');
    setStatusTone('idle');
  };

  const startCamera = async () => {
    setStarting(true);
    setStatus('Opening camera and loading hand tracking…');
    setStatusTone('loading');

    const requestId = ++requestIdRef.current;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access is unavailable.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      if (requestId !== requestIdRef.current || !videoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
      );

      if (requestId !== requestIdRef.current) return;

      const landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        },
        runningMode: 'VIDEO',
        numHands: 2,
      });

      if (requestId !== requestIdRef.current) {
        landmarker.close();
        return;
      }

      landmarkerRef.current = landmarker;
      setCameraActive(true);
      setStatus('Ready! Hold your hands in front of the camera.');
      setStatusTone('ready');

      let lastVideoTime = -1;

      const drawFrame = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const currentLandmarker = landmarkerRef.current;

        if (!video || !canvas || !currentLandmarker) return;

        const context = canvas.getContext('2d');

        if (!context) {
          setStatus('Could not draw hand landmarks.');
          setStatusTone('error');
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

          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;

            try {
              const now = performance.now();
              const result = currentLandmarker.detectForVideo(video, now);

              context.clearRect(0, 0, canvas.width, canvas.height);

              const drawingUtils = new DrawingUtils(context);

              for (const hand of result.landmarks) {
                drawingUtils.drawConnectors(
                  hand,
                  HandLandmarker.HAND_CONNECTIONS,
                  { color: '#8B5CF6', lineWidth: 3 },
                );

                drawingUtils.drawLandmarks(hand, {
                  color: '#19B99A',
                  lineWidth: 1,
                  radius: 4,
                });
              }

              const startTime = recordingStartRef.current;

              if (startTime !== null) {
                const elapsed = now - startTime;

                recordingFramesRef.current.push({
                  timeMs: Math.round(elapsed),
                  hands: result.landmarks.map((hand) =>
                    hand.map((point) => ({
                      x: point.x,
                      y: point.y,
                      z: point.z,
                    })),
                  ),
                });

                if (elapsed >= RECORDING_DURATION_MS) {
                  const finished: Recording = {
                    label: recordingLabelRef.current,
                    durationMs: Math.round(elapsed),
                    frames: [...recordingFramesRef.current],
                  };

                  recordingStartRef.current = null;
                  recordingFramesRef.current = [];

                  const detectedHandFrames = finished.frames.filter(
                    (frame) => frame.hands.length > 0,
                  ).length;

                  setLatestRecording(finished);
                  setPrediction(null);
                  setPredictionError(null);
                  setRecording(false);

                  if (detectedHandFrames === 0) {
                    setStatus(
                      'No hand detected. Keep your hand inside the camera frame and record again.',
                    );
                    setStatusTone('error');
                  } else {
                    setStatus(
                      `Recording complete: ${finished.frames.length} frames. You can now predict or download it.`,
                    );
                    setStatusTone('ready');
                  }
                }
              }
            } catch (error) {
              console.error('Hand tracking failed:', error);

              stopResources();
              setCameraActive(false);
              setRecording(false);
              setStatus('Hand tracking failed. Please restart the camera.');
              setStatusTone('error');
              return;
            }
          }
        }

        animationRef.current = requestAnimationFrame(drawFrame);
      };

      animationRef.current = requestAnimationFrame(drawFrame);
    } catch (error) {
      console.error('Could not start camera or hand tracking:', error);

      if (requestId === requestIdRef.current) {
        stopResources();
        setCameraActive(false);
        setRecording(false);
        setStarting(false);
        setStatus(
          'Could not start the camera or load hand tracking. Check camera permission and internet, then try again.',
        );
        setStatusTone('error');
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setStarting(false);
      }
    }
  };

  const startRecording = () => {
    const cleanLabel = label.trim();

    if (!cleanLabel) {
      setLabelError(true);
      setStatus('Please enter a label first. You can use "test".');
      setStatusTone('error');
      labelInputRef.current?.focus();
      return;
    }

    setLabelError(false);
    recordingLabelRef.current = cleanLabel;
    recordingFramesRef.current = [];
    recordingStartRef.current = performance.now();

    setLatestRecording(null);
    setPrediction(null);
    setPredictionError(null);
    setRecording(true);
    setStatus('Recording for 3 seconds. Show your practice hand shape now!');
    setStatusTone('recording');
  };

  const downloadRecording = () => {
    if (!latestRecording) return;

    const blob = new Blob([JSON.stringify(latestRecording, null, 2)], {
      type: 'application/json',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    const safeLabel =
      latestRecording.label.replace(/[^a-zA-Z0-9_-]/g, '_') || 'practice';

    link.href = url;
    link.download = `${safeLabel}-${Date.now()}.json`;
    link.click();

    URL.revokeObjectURL(url);
  };

  const loadModel = async (file: File | undefined) => {
    setModel(null);
    setPrediction(null);
    setPredictionError(null);

    if (!file) {
      setSelectedModelName('');
      setModelState('empty');
      setModelStatus('No practice model loaded.');
      return;
    }

    setSelectedModelName(file.name);

    try {
      const parsed: unknown = JSON.parse(await file.text());

      if (!isValidModel(parsed)) {
        throw new Error('Invalid practice model.');
      }

      setModel(parsed);
      setModelState('loaded');
      setModelStatus(`Model loaded: ${file.name}`);
    } catch (error) {
      console.error('Could not load the practice model:', error);
      setModelState('error');
      setModelStatus(
        'Could not load that file. Please select practice-model.json.',
      );
    }
  };

  const framesWithHand = latestRecording
    ? latestRecording.frames.filter((frame) => frame.hands.length > 0).length
    : 0;
  const hasDetectedHand = framesWithHand > 0;
  const noHandMessage =
    latestRecording && !hasDetectedHand
      ? 'No hand detected. Keep your hand inside the camera frame and record again.'
      : null;
  const resultsAlertMessage = noHandMessage ?? predictionError;

  const predictRecording = () => {
    setPrediction(null);
    setPredictionError(null);

    if (!model || !latestRecording || !hasDetectedHand) return;

    const result = recordingToFeatures(latestRecording);

    if (!result) {
      const message =
        'No usable hand landmarks were found. Please record again.';
      setPredictionError(message);
      setStatus(message);
      setStatusTone('error');
      return;
    }

    const openDistance = vectorDistance(
      result.features,
      model.centers['practice-open'],
    );

    const fistDistance = vectorDistance(
      result.features,
      model.centers['practice-fist'],
    );

    setPrediction({
      label: openDistance <= fistDistance ? 'practice-open' : 'practice-fist',
      openDistance,
      fistDistance,
      usableFrames: result.usableFrames,
    });
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#practice-main">
        Skip to main content
      </a>

      <div className="app-frame app-frame--practice">
        <header className="app-header">
          <div className="header-top practice-header-top">
            <div className="worker-brand">
              <BrandMark />
              <div className="brand-text">
                <span className="brand-name">Project Unheard</span>
                <span className="brand-subtitle">Camera practice</span>
              </div>
            </div>

            <a className="btn btn-ghost btn-sm practice-back-link" href="/">
              <ArrowLeftIcon className="icon icon-sm" />
              <span>Back to Unheard</span>
            </a>
          </div>
        </header>

        <main id="practice-main" className="app-main" tabIndex={-1}>
          <div className="view-stack fade-in">
            {/* Concise overview & expandable technical notes */}
            <section
              className="decision-card practice-intro-card"
              aria-labelledby="practice-heading"
            >
              <div className="practice-intro-header">
                <h1 id="practice-heading" className="view-title">
                  Hand Landmark Practice
                </h1>
                <span className="demo-chip">
                  <SparkleIcon className="icon icon-sm" />
                  <span>Open hand vs. fist</span>
                </span>
              </div>

              <p className="view-subtitle">
                This practice experiment compares an open hand and a fist using
                live hand landmarks. Indian Sign Language (ISL) recognition is
                still pending.
              </p>

              <details className="practice-details">
                <summary className="practice-details-summary">
                  Technical notes &amp; privacy
                </summary>
                <div className="practice-details-body">
                  <p>
                    Camera video is used only for the on-device live preview and
                    is not saved in recordings. Only 21 hand-landmark
                    coordinates per frame are exported when you download a clip.
                  </p>
                  <p>
                    Predictions average wrist-relative, hand-size-scaled 2D
                    landmarks across usable frames and compare Euclidean
                    distance to the <code>practice-open</code> and{' '}
                    <code>practice-fist</code> centers in{' '}
                    <code>practice-model.json</code>.
                  </p>
                  <p>
                    Because the classifier only knows those two shapes, it may
                    still assign one of those labels to a different hand shape.
                    It does not recognise or translate ISL.
                  </p>
                </div>
              </details>
            </section>

            {/* Primary workspace: camera preview prominent alongside model & recording controls */}
            <div className="practice-grid">
              {/* Camera preview panel — main visual focus */}
              <section
                className="panel practice-camera-panel"
                aria-labelledby="camera-preview-heading"
              >
                <div className="practice-panel-header">
                  <div className="practice-panel-title-row">
                    <CameraIcon className="icon practice-panel-icon" />
                    <h2
                      id="camera-preview-heading"
                      className="practice-panel-title"
                    >
                      Camera preview
                    </h2>
                  </div>

                  {recording ? (
                    <span className="practice-pill practice-pill--recording">
                      <span
                        className="practice-recording-dot"
                        aria-hidden="true"
                      />
                      <span>Recording 3s</span>
                    </span>
                  ) : cameraActive ? (
                    <span className="live-session-pill">
                      <span className="live-dot" aria-hidden="true" />
                      <span>Tracking active</span>
                    </span>
                  ) : starting ? (
                    <span className="demo-chip">Starting…</span>
                  ) : (
                    <span className="practice-pill practice-pill--muted">
                      Camera off
                    </span>
                  )}
                </div>

                <div
                  className={`practice-viewport ${cameraActive ? 'is-active' : ''} ${recording ? 'is-recording' : ''}`}
                >
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    aria-label="Live camera preview"
                    className="practice-video"
                  />

                  <canvas
                    ref={canvasRef}
                    aria-hidden="true"
                    className="practice-canvas"
                  />

                  {!cameraActive && (
                    <div className="practice-viewport-placeholder">
                      <div className="practice-viewport-icon-ring">
                        <CameraIcon className="icon" />
                      </div>
                      <p className="practice-viewport-placeholder-title">
                        {starting
                          ? 'Starting camera and loading hand tracking…'
                          : 'Camera preview is paused'}
                      </p>
                      <p className="practice-viewport-placeholder-sub">
                        {starting
                          ? 'Allow camera access if your browser asks.'
                          : 'Start the camera below to preview live hand landmarks.'}
                      </p>
                    </div>
                  )}
                </div>

                <div
                  className={`practice-status-bar practice-status-bar--${statusTone}`}
                  role={statusTone === 'error' ? 'alert' : 'status'}
                >
                  {statusTone === 'error' && (
                    <AlertIcon className="icon icon-sm practice-status-icon" />
                  )}
                  <span>{status}</span>
                </div>

                <div className="action-row">
                  <button
                    type="button"
                    className={`btn btn-grow ${cameraActive ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={cameraActive ? stopCamera : startCamera}
                    disabled={starting}
                  >
                    <CameraIcon className="icon" />
                    <span>
                      {starting
                        ? 'Starting…'
                        : cameraActive
                          ? 'Stop camera'
                          : 'Start camera'}
                    </span>
                  </button>
                </div>
              </section>

              {/* Side column: model upload & recording controls */}
              <div className="practice-side-stack">
              {/* Practice model upload panel */}
              <section
                className="panel practice-model-panel"
                aria-labelledby="model-panel-heading"
              >
                <div className="practice-panel-header">
                  <div className="practice-panel-title-row">
                    <ShieldIcon className="icon practice-panel-icon" />
                    <h2
                      id="model-panel-heading"
                      className="practice-panel-title"
                    >
                      Practice model
                    </h2>
                  </div>

                  {modelState === 'loaded' ? (
                    <span className="status-pill status-pill--draft">
                      Loaded
                    </span>
                  ) : modelState === 'error' ? (
                    <span className="practice-pill practice-pill--danger">
                      Invalid file
                    </span>
                  ) : (
                    <span className="practice-pill practice-pill--muted">
                      Not loaded
                    </span>
                  )}
                </div>

                <div className="practice-upload-area">
                  <input
                    id="model-file"
                    type="file"
                    accept=".json,application/json"
                    className="practice-file-input"
                    onChange={(event) => {
                      void loadModel(event.target.files?.[0]);
                    }}
                  />
                  <label
                    htmlFor="model-file"
                    className="btn btn-lavender practice-file-trigger"
                  >
                    <UploadIcon className="icon" />
                    <span>
                      {model
                        ? 'Replace practice-model.json'
                        : 'Choose practice-model.json'}
                    </span>
                  </label>

                  <div className="practice-file-meta">
                    <span className="practice-file-meta-label">
                      Selected file
                    </span>
                    <span
                      className={`practice-file-name ${selectedModelName ? '' : 'is-empty'}`}
                    >
                      {selectedModelName || 'No file selected'}
                    </span>
                  </div>
                </div>

                <p
                  className={`practice-model-status practice-model-status--${modelState}`}
                  role={modelState === 'error' ? 'alert' : 'status'}
                >
                  {modelState === 'error' && (
                    <AlertIcon className="icon icon-sm practice-status-icon" />
                  )}
                  <span>{modelStatus}</span>
                </p>
              </section>

              {/* Recording controls panel */}
              <section
                className="panel practice-record-panel"
                aria-labelledby="recording-panel-heading"
              >
                <div className="practice-panel-header">
                  <h2
                    id="recording-panel-heading"
                    className="practice-panel-title"
                  >
                    Recording controls
                  </h2>
                  <span className="practice-pill practice-pill--muted">
                    3s clip
                  </span>
                </div>

                <div className="practice-form-group">
                  <label htmlFor="practice-label" className="field-label">
                    Recording label
                  </label>

                  <input
                    id="practice-label"
                    ref={labelInputRef}
                    type="text"
                    className="text-input practice-text-input"
                    value={label}
                    onChange={(event) => {
                      setLabel(event.target.value);
                      if (labelError && event.target.value.trim()) {
                        setLabelError(false);
                      }
                    }}
                    placeholder="e.g. test, practice-open, practice-fist"
                    disabled={recording}
                    aria-invalid={labelError}
                    aria-describedby={
                      labelError ? 'practice-label-error' : undefined
                    }
                  />

                  {labelError && (
                    <p
                      id="practice-label-error"
                      className="inline-error"
                      role="alert"
                    >
                      Please enter a label first. You can use &ldquo;test&rdquo;.
                    </p>
                  )}
                </div>

                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-grow"
                    onClick={startRecording}
                    disabled={!cameraActive || recording}
                  >
                    <span>
                      {recording ? 'Recording…' : 'Record 3 seconds'}
                    </span>
                  </button>
                </div>

                {!cameraActive && (
                  <p className="practice-helper-note">
                    Start the camera to enable 3-second landmark recording.
                  </p>
                )}
              </section>
              </div>

              {/* Results & prediction panel */}
              <section
                className="panel practice-results-panel"
                aria-labelledby="results-panel-heading"
              >
                <div className="practice-panel-header">
                  <div className="practice-panel-title-row">
                    <SparkleIcon className="icon practice-panel-icon" />
                    <h2
                      id="results-panel-heading"
                      className="practice-panel-title"
                    >
                      Results &amp; prediction
                    </h2>
                  </div>

                  {latestRecording && (
                    <span className="demo-chip">
                      Label: {latestRecording.label}
                    </span>
                  )}
                </div>

                {!latestRecording ? (
                  <div className="practice-empty-results">
                    <p>
                      No recording yet. Start the camera and record a 3-second
                      sample to inspect detected hand frames, run a practice
                      prediction, or download the landmark JSON.
                    </p>
                  </div>
                ) : (
                  <div className="practice-results-content">
                    <div className="practice-metrics-grid">
                      <div className="practice-metric-card">
                        <span className="practice-metric-label">
                          Frames recorded
                        </span>
                        <strong className="practice-metric-value">
                          {latestRecording.frames.length}
                        </strong>
                      </div>

                      <div
                        className={`practice-metric-card ${hasDetectedHand ? 'practice-metric-card--mint' : ''}`}
                      >
                        <span className="practice-metric-label">
                          Frames with at least one detected hand
                        </span>
                        <strong className="practice-metric-value">
                          {framesWithHand}
                        </strong>
                      </div>
                    </div>

                    <div className="practice-results-actions">
                      <div className="practice-predict-group">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={predictRecording}
                          disabled={!model || !hasDetectedHand}
                        >
                          <SparkleIcon className="icon" />
                          <span>Predict hand shape</span>
                        </button>

                        {!model && (
                          <p className="practice-missing-model-note">
                            <AlertIcon className="icon icon-sm practice-status-icon" />
                            <span>
                              Load your practice model to enable prediction.
                            </span>
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-lavender"
                        onClick={downloadRecording}
                      >
                        <DownloadIcon className="icon" />
                        <span>Download recording</span>
                      </button>
                    </div>

                    {resultsAlertMessage && (
                      <div
                        role="alert"
                        className="practice-status-bar practice-status-bar--error fade-in"
                      >
                        <AlertIcon className="icon icon-sm practice-status-icon" />
                        <span>{resultsAlertMessage}</span>
                      </div>
                    )}

                    {prediction && (
                      <div
                        role="status"
                        className="practice-prediction-card fade-in"
                      >
                        <div className="practice-prediction-header">
                          <h3 className="practice-prediction-title">
                            Practice prediction
                          </h3>
                          <span className="practice-prediction-badge">
                            {prediction.label}
                          </span>
                        </div>

                        <div className="practice-distance-grid">
                          <div
                            className={`practice-distance-item ${prediction.label === 'practice-open' ? 'is-closest' : ''}`}
                          >
                            <span className="practice-distance-label">
                              Distance to open
                            </span>
                            <strong className="practice-distance-value">
                              {prediction.openDistance.toFixed(2)}
                            </strong>
                          </div>

                          <div
                            className={`practice-distance-item ${prediction.label === 'practice-fist' ? 'is-closest' : ''}`}
                          >
                            <span className="practice-distance-label">
                              Distance to fist
                            </span>
                            <strong className="practice-distance-value">
                              {prediction.fistDistance.toFixed(2)}
                            </strong>
                          </div>

                          <div className="practice-distance-item">
                            <span className="practice-distance-label">
                              Usable frames
                            </span>
                            <strong className="practice-distance-value">
                              {prediction.usableFrames}
                            </strong>
                          </div>
                        </div>

                        <p className="practice-prediction-caveat">
                          The smaller distance is the closer match. This is not
                          an ISL translation or a reliable result.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        </main>

        <footer className="app-footer">
          <p>
            Project Unheard · Camera practice · Experimental hand-shape
            classifier (ISL recognition pending)
          </p>
        </footer>
      </div>
    </div>
  );
}
