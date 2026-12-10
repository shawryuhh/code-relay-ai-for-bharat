import { useCallback, useEffect, useRef, useState } from 'react';
import { CameraSignDemo } from './components/CameraSignDemo';
import { ComposeView, type ComposeMode } from './components/ComposeView';
import { Header, type FlowStep } from './components/Header';
import { MessageExchange } from './components/MessageExchange';
import { ReviewView } from './components/ReviewView';
import { VISUAL_PROMPTS } from './data/prompts';
import { TRANSLATIONS } from './data/translations';
import {
  buildSessionUrl,
  createClientMessageId,
  createServerLiveSession,
  generateSecureSessionCode,
  normalizeSessionId,
  setLiveVisitorLocale,
} from './services/liveRelayService';
import { mockRelayService } from './services/mockRelayService';
import { mockSignCameraService } from './services/mockSignCameraService';
import type {
  ConversationMessage,
  DraftMessage,
  Locale,
  SignCameraAdapter,
  SupportRelayAdapter,
  VisualPrompt,
} from './types/communication';

interface AppProps {
  relayAdapter?: SupportRelayAdapter;
  cameraAdapter?: SignCameraAdapter;
}

function upsertMessage(
  list: ConversationMessage[],
  incoming: ConversationMessage,
): ConversationMessage[] {
  const existingIndex = list.findIndex(
    (item) =>
      item.id === incoming.id ||
      (Boolean(incoming.clientMessageId) &&
        item.clientMessageId === incoming.clientMessageId),
  );

  if (existingIndex === -1) {
    return [...list, incoming];
  }

  const existing = list[existingIndex];
  const merged: ConversationMessage = {
    ...existing,
    ...incoming,
    deliveryStatus:
      existing.deliveryStatus === 'replied'
        ? 'replied'
        : (incoming.deliveryStatus ?? existing.deliveryStatus),
  };

  const next = [...list];
  next[existingIndex] = merged;
  return next;
}

function hydrateLiveSnapshot(
  rawMessages: ConversationMessage[],
): { messages: ConversationMessage[]; pendingIds: string[] } {
  const lastWorkerIndex = rawMessages.reduce(
    (acc, msg, index) => (msg.sender === 'support-worker' ? index : acc),
    -1,
  );

  const pendingIds: string[] = [];
  const messages = rawMessages.map((msg, index) => {
    if (msg.sender !== 'visitor') return msg;
    if (index > lastWorkerIndex) {
      pendingIds.push(msg.id);
      return { ...msg, deliveryStatus: 'received' as const };
    }
    return { ...msg, deliveryStatus: 'replied' as const };
  });

  return { messages, pendingIds };
}

const PUBLIC_DEMO_MODE = import.meta.env.VITE_PUBLIC_DEMO === 'true';

export function App({
  relayAdapter = mockRelayService,
  cameraAdapter = mockSignCameraService,
}: AppProps) {
  const [locale, setLocale] = useState<Locale>('en');
  const [step, setStep] = useState<FlowStep>('compose');
  const [composeMode, setComposeMode] = useState<ComposeMode>('prompts');
  const [typedText, setTypedText] = useState('');
  const [draft, setDraft] = useState<DraftMessage | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [pendingReplyIds, setPendingReplyIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [hasSendError, setHasSendError] = useState(false);
  const [focusTarget, setFocusTarget] = useState<
    'none' | 'composer' | 'prompts'
  >('none');
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionCodeInput, setSessionCodeInput] = useState(
    () => relayAdapter.sessionId ?? generateSecureSessionCode(),
  );
  const [sessionEnded, setSessionEnded] = useState(false);
  const [sessionUnauthorized, setSessionUnauthorized] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [sessionCreateError, setSessionCreateError] = useState(false);
  const [confirmingFooterClear, setConfirmingFooterClear] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  // Synchronous double-tap lock preventing duplicate sends in the same event turn
  const isSendingRef = useRef(false);
  // Incremented on session reset so late replies or late failures are ignored
  const sessionEpochRef = useRef(0);

  const t = TRANSLATIONS[locale];
  const liveSessionId =
    relayAdapter.mode === 'live' ? relayAdapter.sessionId : undefined;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Keep the relay informed of the visitor's reading language for reply translation
  useEffect(() => {
    if (!liveSessionId || sessionEnded || sessionUnauthorized) return;
    setLiveVisitorLocale(liveSessionId, locale, relayAdapter.accessToken).catch(() => {
      // Non-critical: the relay falls back to the language of the last visitor message
    });
  }, [liveSessionId, locale, relayAdapter.accessToken, sessionEnded, sessionUnauthorized]);

  // Subscribe to live session events when connected to the local relay backend
  useEffect(() => {
    if (!relayAdapter.subscribe) return undefined;

    const unsubscribe = relayAdapter.subscribe({
      onSnapshot(snapshotMessages) {
        const hydrated = hydrateLiveSnapshot(snapshotMessages);
        setMessages(hydrated.messages);
        setPendingReplyIds(hydrated.pendingIds);
      },
      onMessage(incoming) {
        if (incoming.sender === 'support-worker') {
          setMessages((prev) => {
            const marked = prev.map((msg) =>
              msg.sender === 'visitor' &&
              (msg.deliveryStatus === 'received' ||
                msg.deliveryStatus === 'awaiting-reply')
                ? { ...msg, deliveryStatus: 'replied' as const }
                : msg,
            );
            return upsertMessage(marked, incoming);
          });
          setPendingReplyIds([]);
          return;
        }

        // Visitor message echoed over SSE: upsert without duplicating
        const receivedVisitorMsg: ConversationMessage = {
          ...incoming,
          deliveryStatus: 'received',
        };
        setMessages((prev) => upsertMessage(prev, receivedVisitorMsg));
        setPendingReplyIds((prev) =>
          prev.includes(incoming.id) ? prev : [...prev, incoming.id],
        );
      },
      onReset() {
        sessionEpochRef.current += 1;
        isSendingRef.current = false;
        setIsSending(false);
        setHasSendError(false);
        setMessages([]);
        setPendingReplyIds([]);
        setDraft(null);
        setTypedText('');
        setComposeMode('prompts');
        setStep('compose');
        setConfirmingFooterClear(false);
        setSessionEnded(true);
      },
      onUnauthorized() {
        sessionEpochRef.current += 1;
        isSendingRef.current = false;
        setIsSending(false);
        setMessages([]);
        setPendingReplyIds([]);
        setDraft(null);
        setStep('compose');
        setConfirmingFooterClear(false);
        setSessionUnauthorized(true);
      },
    });

    return unsubscribe;
  }, [relayAdapter]);

  // Release send lock whenever the user leaves Review (new draft opens cleanly)
  useEffect(() => {
    if (step !== 'review') {
      isSendingRef.current = false;
      setIsSending(false);
      setHasSendError(false);
    }
  }, [step]);

  const handleChangeLocale = useCallback((nextLocale: Locale) => {
    setLocale(nextLocale);

    // Seamlessly translate an unedited visual prompt if switching languages on Review
    setDraft((currentDraft) => {
      if (!currentDraft?.promptId) return currentDraft;
      const matchedPrompt = VISUAL_PROMPTS.find(
        (prompt) => prompt.id === currentDraft.promptId,
      );
      if (!matchedPrompt) return currentDraft;

      const wasUnedited =
        currentDraft.text === matchedPrompt.message.en ||
        currentDraft.text === matchedPrompt.message.hi;

      if (!wasUnedited) return currentDraft;

      const translatedText = matchedPrompt.message[nextLocale];
      return {
        ...currentDraft,
        text: translatedText,
        originalText: translatedText,
      };
    });
  }, []);

  const handleSelectPrompt = useCallback(
    (prompt: VisualPrompt) => {
      const promptText = prompt.message[locale];
      isSendingRef.current = false;
      setIsSending(false);
      setHasSendError(false);
      setDraft({
        text: promptText,
        source: 'prompt',
        promptId: prompt.id,
        originalText: promptText,
        clientMessageId: createClientMessageId('visitor'),
      });
      setStep('review');
    },
    [locale],
  );

  const handleReviewTyped = useCallback(() => {
    const cleaned = typedText.trim();
    if (!cleaned) return;
    isSendingRef.current = false;
    setIsSending(false);
    setHasSendError(false);
    setDraft({
      text: cleaned,
      source: 'typed',
      clientMessageId: createClientMessageId('visitor'),
    });
    setStep('review');
  }, [typedText]);

  const handleReviewAgain = useCallback((failedMessage: ConversationMessage) => {
    isSendingRef.current = false;
    setIsSending(false);
    setHasSendError(false);
    setDraft({
      text: failedMessage.text,
      source: failedMessage.source ?? 'typed',
      promptId: failedMessage.promptId,
      clientMessageId: createClientMessageId('visitor'),
    });
    setStep('review');
  }, []);

  const handleSendDraft = useCallback(() => {
    if (isSendingRef.current || !draft || !draft.text.trim()) return;

    isSendingRef.current = true;
    setIsSending(true);
    setHasSendError(false);

    const currentEpoch = sessionEpochRef.current;
    const clientMessageId =
      draft.clientMessageId ?? createClientMessageId('visitor');

    let outgoing: ConversationMessage;
    let receiptPromise: Promise<ConversationMessage> | undefined;
    let replyPromise: Promise<ConversationMessage> | undefined;

    try {
      const result = relayAdapter.sendVisitorMessage({
        text: draft.text,
        locale,
        source: draft.source,
        promptId: draft.promptId,
        clientMessageId,
      });
      outgoing = result.outgoing;
      receiptPromise = result.receiptPromise;
      replyPromise = result.replyPromise;
    } catch {
      // Immediate send failure: stay on Review, keep the full editable draft, let visitor retry
      isSendingRef.current = false;
      setIsSending(false);
      setHasSendError(true);
      return;
    }

    // Live relay flow: Event 1 = server receipt; Event 2 = worker reply via SSE
    if (receiptPromise) {
      receiptPromise
        .then((confirmedOutgoing) => {
          if (sessionEpochRef.current !== currentEpoch) return;

          setMessages((prev) =>
            upsertMessage(prev, {
              ...confirmedOutgoing,
              deliveryStatus: 'received',
            }),
          );
          setPendingReplyIds((prev) =>
            prev.includes(confirmedOutgoing.id)
              ? prev
              : [...prev, confirmedOutgoing.id],
          );
          setDraft(null);
          setTypedText('');
          setStep('exchange');
        })
        .catch(() => {
          if (sessionEpochRef.current !== currentEpoch) return;

          // Server receipt failed: stay on Review, preserve full draft & same clientMessageId for idempotent retry
          isSendingRef.current = false;
          setIsSending(false);
          setHasSendError(true);
        });
      return;
    }

    // Mock adapter flow: send started synchronously, wait for simulated replyPromise
    const outgoingWithStatus: ConversationMessage = {
      ...outgoing,
      deliveryStatus: 'awaiting-reply',
    };
    const outgoingId = outgoingWithStatus.id;

    setMessages((prev) => [...prev, outgoingWithStatus]);
    setPendingReplyIds((prev) => [...prev, outgoingId]);
    setDraft(null);
    setTypedText('');
    setStep('exchange');

    replyPromise
      ?.then((reply) => {
        if (sessionEpochRef.current !== currentEpoch) return;

        setPendingReplyIds((prev) => prev.filter((id) => id !== outgoingId));
        setMessages((prev) => [
          ...prev.map((msg) =>
            msg.id === outgoingId
              ? { ...msg, deliveryStatus: 'replied' as const }
              : msg,
          ),
          reply,
        ]);
      })
      .catch(() => {
        if (sessionEpochRef.current !== currentEpoch) return;

        // Keep outgoing message visible, stop its waiting indicator, and mark delivery unconfirmed
        setPendingReplyIds((prev) => prev.filter((id) => id !== outgoingId));
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === outgoingId
              ? { ...msg, deliveryStatus: 'reply-failed' as const }
              : msg,
          ),
        );
      });
  }, [draft, locale, relayAdapter]);

  const handleResetSession = useCallback(() => {
    sessionEpochRef.current += 1;
    isSendingRef.current = false;
    setIsSending(false);
    setHasSendError(false);
    setMessages([]);
    setPendingReplyIds([]);
    setDraft(null);
    setTypedText('');
    setComposeMode('prompts');
    setStep('compose');
    setFocusTarget('prompts');
    setConfirmingFooterClear(false);
    if (liveSessionId) {
      setSessionEnded(true);
    }

    void relayAdapter.resetSession?.().catch(() => {
      // Local state is already cleared even if backend reset fails
    });
  }, [liveSessionId, relayAdapter]);

  const handleStartNewRandomSession = useCallback(async () => {
    setSessionCreateError(false);
    if (!PUBLIC_DEMO_MODE) {
      const nextCode = generateSecureSessionCode();
      window.location.assign(buildSessionUrl('visitor', nextCode));
      return;
    }
    setCreatingSession(true);
    try {
      const created = await createServerLiveSession();
      window.location.assign(
        buildSessionUrl('visitor', created.sessionId, created.accessToken),
      );
    } catch {
      setSessionCreateError(true);
      setCreatingSession(false);
    }
  }, []);

  const handleCopyWorkerLink = useCallback(async () => {
    if (!liveSessionId) return;
    const workerUrl = `${window.location.origin}${buildSessionUrl('worker', liveSessionId, relayAdapter.accessToken)}`;
    try {
      await navigator.clipboard?.writeText(workerUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2500);
    } catch {
      if (!PUBLIC_DEMO_MODE) {
        setSessionCodeInput(liveSessionId);
        setShowSessionForm(true);
      }
    }
  }, [liveSessionId, relayAdapter.accessToken]);

  const handleFocusHandled = useCallback(() => {
    setFocusTarget('none');
  }, []);

  const handleJoinSessionSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = normalizeSessionId(sessionCodeInput);
    if (!cleaned) return;
    window.location.assign(`/?session=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t.skipToMain}
      </a>

      <div className="app-frame">
        <Header
          locale={locale}
          t={t}
          activeStep={step}
          messageCount={messages.length}
          liveSessionId={liveSessionId}
          onChangeLocale={handleChangeLocale}
          onOpenThread={() => setStep('exchange')}
          onGoHome={() => {
            setStep('compose');
            setComposeMode('prompts');
          }}
        />

        <main id="main-content" className="app-main" tabIndex={-1}>
          {PUBLIC_DEMO_MODE && (
            <div className="public-demo-banner" role="note">
              <span>
                {locale === 'hi'
                  ? 'सार्वजनिक हैकथॉन डेमो · कृपया केवल काल्पनिक जानकारी का उपयोग करें। संदेश केवल अस्थायी मेमोरी में रहते हैं और ऑफ़लाइन वाक्यांश-पुस्तिका से अनुवादित होते हैं।'
                  : 'Public hackathon demonstration · Use fictional information only. Messages stay in temporary memory and translate offline via phrasebook only.'}
              </span>
            </div>
          )}

          {sessionUnauthorized && liveSessionId && (
            <div className="panel confirm-clear-bar fade-in" role="alert">
              <p className="confirm-clear-text">
                {locale === 'hi'
                  ? 'यह सार्वजनिक सत्र लिंक अमान्य है, समाप्त हो गया है, या इसका सुरक्षा टोकन अधूरा है। नया लाइव सत्र शुरू करें।'
                  : 'This public session link is invalid, expired, or missing its pairing token. Start a new live session to pair a visitor and support worker.'}
              </p>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={creatingSession}
                  onClick={() => void handleStartNewRandomSession()}
                >
                  <span>
                    {creatingSession
                      ? locale === 'hi'
                        ? 'सत्र बन रहा है…'
                        : 'Starting session…'
                      : t.exchange.startNewSessionButton}
                  </span>
                </button>
              </div>
            </div>
          )}

          {sessionCreateError && (
            <div className="panel confirm-clear-bar fade-in" role="alert">
              <p className="confirm-clear-text">
                {locale === 'hi'
                  ? 'नया लाइव सत्र अभी शुरू नहीं हो सका। कृपया थोड़ी देर बाद दोबारा कोशिश करें।'
                  : 'Could not start a new live session right now. Please wait a moment and try again.'}
              </p>
            </div>
          )}

          {sessionEnded && liveSessionId && !sessionUnauthorized && (
            <div className="panel session-ended-banner fade-in" role="status">
              <p className="session-ended-text">{t.exchange.sessionEndedNotice}</p>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={creatingSession}
                  onClick={() => void handleStartNewRandomSession()}
                >
                  <span>
                    {creatingSession
                      ? locale === 'hi'
                        ? 'सत्र बन रहा है…'
                        : 'Starting session…'
                      : t.exchange.startNewSessionButton}
                  </span>
                </button>
              </div>
            </div>
          )}

          {step === 'compose' && !sessionEnded && !sessionUnauthorized && (
            <ComposeView
              locale={locale}
              t={t}
              composeMode={composeMode}
              typedText={typedText}
              focusTarget={focusTarget}
              onFocusHandled={handleFocusHandled}
              onComposeModeChange={setComposeMode}
              onTypedTextChange={setTypedText}
              onSelectPrompt={handleSelectPrompt}
              onReviewTyped={handleReviewTyped}
              onOpenCameraDemo={() => setStep('camera')}
            />
          )}

          {step === 'review' && draft && !sessionEnded && !sessionUnauthorized && (
            <ReviewView
              t={t}
              draft={draft}
              isSending={isSending}
              hasSendError={hasSendError}
              onDraftChange={(nextText) => {
                setDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        text: nextText,
                        clientMessageId:
                          nextText !== prev.text
                            ? createClientMessageId('visitor')
                            : prev.clientMessageId,
                      }
                    : prev,
                );
              }}
              onBack={() => {
                if (draft.source === 'typed' || draft.source === 'camera-draft') {
                  setTypedText(draft.text);
                  setComposeMode('type');
                  setStep('compose');
                  setFocusTarget('composer');
                } else {
                  setComposeMode('prompts');
                  setStep('compose');
                  setFocusTarget('prompts');
                }
              }}
              onSend={handleSendDraft}
            />
          )}

          {step === 'exchange' && !sessionEnded && !sessionUnauthorized && (
            <MessageExchange
              t={t}
              locale={locale}
              messages={messages}
              pendingReplyCount={pendingReplyIds.length}
              canClearSession={Boolean(liveSessionId)}
              onReviewAgain={handleReviewAgain}
              onChoosePrompt={() => {
                setComposeMode('prompts');
                setStep('compose');
                setFocusTarget('prompts');
              }}
              onTypeNew={() => {
                setComposeMode('type');
                setStep('compose');
                setFocusTarget('composer');
              }}
              onOpenCameraDemo={() => setStep('camera')}
              onResetSession={handleResetSession}
            />
          )}

          {step === 'camera' && !sessionEnded && !sessionUnauthorized && (
            <CameraSignDemo
              locale={locale}
              t={t}
              cameraAdapter={cameraAdapter}
              onPickWord={(word) => {
                isSendingRef.current = false;
                setIsSending(false);
                setHasSendError(false);
                setDraft({ text: word, source: 'camera-draft', clientMessageId: createClientMessageId('visitor') });
                setStep('review');
              }}
              onContinueWithText={() => {
                setComposeMode('type');
                setStep('compose');
                setFocusTarget('composer');
              }}
              onContinueWithPrompts={() => {
                setComposeMode('prompts');
                setStep('compose');
                setFocusTarget('prompts');
              }}
              onBack={() => setStep('compose')}
            />
          )}
        </main>

        <footer className="app-footer">
          <p>{t.footerNote}</p>

          {confirmingFooterClear && liveSessionId && !sessionEnded && (
            <div
              className="confirm-clear-bar"
              role="alertdialog"
              aria-label={t.exchange.clearSessionButton}
            >
              <p className="confirm-clear-text">{t.exchange.confirmClearTitle}</p>
              <div className="confirm-clear-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleResetSession}
                >
                  <span>{t.exchange.confirmClearAction}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfirmingFooterClear(false)}
                >
                  <span>{t.exchange.cancelClearAction}</span>
                </button>
              </div>
            </div>
          )}

          <div className="footer-session-controls">
            {!showSessionForm || PUBLIC_DEMO_MODE ? (
              <div className="footer-session-links">
                {!PUBLIC_DEMO_MODE && (
                  <button
                    type="button"
                    className="footer-link-btn"
                    onClick={() => setShowSessionForm(true)}
                  >
                    {t.session.joinToggle}
                  </button>
                )}
                <button
                  type="button"
                  className="footer-link-btn"
                  disabled={creatingSession}
                  onClick={() => void handleStartNewRandomSession()}
                >
                  {creatingSession
                    ? locale === 'hi'
                      ? 'सत्र बन रहा है…'
                      : 'Starting session…'
                    : t.session.newRandomButton}
                </button>
                {liveSessionId && !sessionEnded && !sessionUnauthorized && (
                  <>
                    <button
                      type="button"
                      className="footer-link-btn"
                      onClick={() => void handleCopyWorkerLink()}
                    >
                      {linkCopied
                        ? t.session.copiedLinkFeedback
                        : t.session.copyWorkerLinkButton}
                    </button>
                    <button
                      type="button"
                      className="footer-link-btn footer-link-btn--danger"
                      onClick={() => setConfirmingFooterClear(true)}
                    >
                      {t.exchange.clearSessionButton}
                    </button>
                  </>
                )}
                {liveSessionId && (
                  <a className="footer-link-btn" href="/">
                    {t.session.leaveButton}
                  </a>
                )}
              </div>
            ) : (
              <form
                onSubmit={handleJoinSessionSubmit}
                className="footer-session-form"
              >
                <label htmlFor="visitor-session-input" className="sr-only">
                  {t.session.inputLabel}
                </label>
                <input
                  id="visitor-session-input"
                  type="text"
                  className="session-input"
                  value={sessionCodeInput}
                  placeholder={t.session.inputPlaceholder}
                  onChange={(event) => setSessionCodeInput(event.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={!normalizeSessionId(sessionCodeInput)}
                >
                  {t.session.joinButton}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSessionCodeInput(generateSecureSessionCode())}
                >
                  {t.session.newRandomButton}
                </button>
              </form>
            )}
            <p className="session-security-note">{t.session.randomCodeNote}</p>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default App;
