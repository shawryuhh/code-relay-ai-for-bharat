import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types/communication';

interface Props {
  stream: MediaStream | null;
  locale: Locale;
  onPick: (text: string) => void;
  onType: () => void;
  onPrompts: () => void;
}

interface Candidate { label: string; score: number }
interface Diagnostics { duration_seconds: number; captured_frames: number; model_frames: number; pose_frames: number; hand_frames: number }

export function LocalSignInput({ stream, locale, onPick, onType, onPrompts }: Props) {
  const hi = locale === 'hi';
  const [phase, setPhase] = useState<'idle' | 'recording' | 'busy' | 'done' | 'error'>('idle');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    pending.current?.abort();
    const current = recorder.current;
    if (current) {
      current.onstop = null;
      if (current.state !== 'inactive') current.stop();
    }
  }, [stream]);

  async function recognize(clip: Blob) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setCandidates([]);
    setDiagnostics(null);
    setPhase('busy');
    try {
      const response = await fetch('/include-local/recognize', {
        method: 'POST', body: clip, signal: controller.signal,
        headers: { 'Content-Type': clip.type.split(';')[0] || 'video/quicktime' },
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!Array.isArray(result.candidates)) throw new Error();
      if (!controller.signal.aborted) {
        setCandidates(result.candidates);
        setDiagnostics(result.diagnostics ?? null);
        setPhase('done');
      }
    } catch {
      if (!controller.signal.aborted) setPhase('error');
    }
  }

  function start() {
    if (!stream || !window.MediaRecorder) return;
    try {
      const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']
        .find(value => MediaRecorder.isTypeSupported(value));
      if (!type) throw new Error();
      const next = new MediaRecorder(stream, { mimeType: type });
      const chunks: BlobPart[] = [];
      recorder.current = next;
      next.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      next.onerror = () => {
        next.onstop = null;
        window.clearTimeout(timer.current);
        setPhase('error');
      };
      next.onstop = () => {
        window.clearTimeout(timer.current);
        recorder.current = null;
        void recognize(new Blob(chunks, { type }));
      };
      next.start();
      setCandidates([]);
      setPhase('recording');
      timer.current = window.setTimeout(() => { if (next.state === 'recording') next.stop(); }, 6000);
    } catch {
      setPhase('error');
    }
  }

  const busy = phase === 'recording' || phase === 'busy';
  return <section aria-label={hi ? 'स्थानीय साइन पहचान' : 'Local sign recognition'}>
    <h2>{hi ? 'एक साइन पहचानें' : 'Recognize one sign'}</h2>
    <p>{hi ? 'एक साइन रिकॉर्ड करें (अधिकतम 6 सेकंड) या छोटी क्लिप चुनें। सुझाव अंग्रेज़ी में हैं।'
      : 'Record a single sign for up to six seconds or select a short clip. The local model suggests English words.'}</p>
    <div className="action-row">
      <button type="button" className="btn btn-primary"
        disabled={!stream || !window.MediaRecorder || phase === 'busy'}
        onClick={() => phase === 'recording' ? recorder.current?.stop() : start()}>
        {phase === 'recording' ? (hi ? 'रिकॉर्डिंग समाप्त करें' : 'Finish sign') : (hi ? 'साइन रिकॉर्ड करें' : 'Record sign')}
      </button>
      <label>{hi ? 'वीडियो चुनें' : 'Choose a clip'}
        <input type="file" accept="video/webm,video/mp4,video/quicktime,.mov" disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void recognize(file);
          }}/>
      </label>
    </div>
    <div aria-live="polite">
      {phase === 'recording' && (hi ? 'रिकॉर्डिंग जारी है…' : 'Recording…')}
      {phase === 'busy' && (hi ? 'क्लिप पढ़ी जा रही है…' : 'Reading your clip…')}
      {phase === 'error' && (hi ? 'क्लिप पढ़ी नहीं जा सकी। स्थानीय सेवा और वीडियो फ़ॉर्मैट जाँचें।'
        : 'Could not read this clip. Check the local service and video format.')}
      {phase === 'done' && (candidates.length ?
        (hi ? 'सही शब्द हो तो संपादन के लिए चुनें।' : 'If a word matches your meaning, select it to edit.')
        : (hi ? 'हाथ या शरीर स्पष्ट नहीं दिखे।' : 'The model could not track hands and body in this clip.'))}
    </div>
    {diagnostics && <p role="status">{hi ? 'रिकॉर्डिंग' : 'Recording'}: {diagnostics.duration_seconds.toFixed(2)} s; {hi ? 'कैप्चर फ्रेम' : 'captured frames'}: {diagnostics.captured_frames}; {hi ? 'मॉडल फ्रेम' : 'model frames'}: {diagnostics.model_frames}; {hi ? 'शरीर' : 'body'}: {diagnostics.pose_frames}/{diagnostics.model_frames}; {hi ? 'कम से कम एक हाथ' : 'at least one hand'}: {diagnostics.hand_frames}/{diagnostics.model_frames}.</p>}
    <div className="action-row">{candidates.map(({ label }) =>
      <button type="button" key={label} className="btn btn-lavender" onClick={() => onPick(label)}>{label}</button>)}</div>
    <div className="action-row">
      <button type="button" className="btn btn-ghost" onClick={onType}>{hi ? 'अपना संदेश लिखें' : 'Type my message'}</button>
      <button type="button" className="btn btn-ghost" onClick={onPrompts}>{hi ? 'कार्ड चुनें' : 'Choose a card'}</button>
    </div>
  </section>;
}
