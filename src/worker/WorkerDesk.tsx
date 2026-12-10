import { useEffect, useRef, useState } from 'react';
import { AlertIcon, RefreshIcon, SendIcon, SparkleIcon } from '../components/Icons';
import { BrandMark } from '../components/PromptIllustration';
import {
  buildSessionUrl,
  createClientMessageId,
  createServerLiveSession,
  generateSecureSessionCode,
  normalizeSessionId,
  postLiveSessionMessage,
  resetLiveSession,
  subscribeToLiveSession,
} from '../services/liveRelayService';
import type {
  ConversationMessage,
  Locale,
} from '../types/communication';
import {
  createInitialWorkerThread,
  createWorkerReplyMessage,
} from './mockWorkerThread';

interface WorkerDeskProps {
  /** When provided, connects to the live local relay session instead of Demo mode. */
  sessionId?: string | null;
  /** Server-issued pairing capability token (required in public demo mode). */
  sessionToken?: string | null;
  /** Optional hook so backend relay / translation can be connected later. */
  initialMessages?: ConversationMessage[];
  onReplySent?: (message: ConversationMessage) => void;
}

const PUBLIC_DEMO_MODE = import.meta.env.VITE_PUBLIC_DEMO === 'true';

const LANGUAGE_NAMES: Record<Locale, string> = {
  en: 'English',
  hi: 'Hindi',
};

/** Visitor message as the worker reads it: English first, original kept visible. */
function VisitorMessageBody({ msg }: { msg: ConversationMessage }) {
  const tr = msg.translation;
  const fromLanguage = LANGUAGE_NAMES[msg.locale] ?? msg.locale;

  if (tr?.text && (tr.status === 'phrasebook' || tr.status === 'machine')) {
    return (
      <>
        <p className="message-text" lang={tr.targetLocale}>
          {tr.text}
        </p>
        <span
          className={`translation-tag ${tr.status === 'machine' ? 'translation-tag--machine' : ''}`}
        >
          {tr.status === 'machine'
            ? `Automatic translation from ${fromLanguage} · may not be exact. Confirm important details.`
            : `Translated from ${fromLanguage} · phrasebook`}
        </span>
        <p className="message-original" lang={msg.locale}>
          <span className="message-original-label">
            Original ({fromLanguage}):
          </span>{' '}
          {msg.text}
        </p>
      </>
    );
  }

  return (
    <p className="message-text" lang={msg.locale}>
      {msg.text}
    </p>
  );
}

/** Worker's own reply, plus what the visitor will actually see. */
function WorkerMessageBody({ msg }: { msg: ConversationMessage }) {
  const tr = msg.translation;
  const toLanguage = tr ? (LANGUAGE_NAMES[tr.targetLocale] ?? tr.targetLocale) : '';

  return (
    <>
      <p className="message-text" lang={msg.locale}>
        {msg.text}
      </p>
      {tr?.text && (tr.status === 'phrasebook' || tr.status === 'machine') && (
        <p className="message-original" lang={tr.targetLocale}>
          <span className="message-original-label">
            Visitor sees ({toLanguage}
            {tr.status === 'machine' ? ', automatic' : ''}):
          </span>{' '}
          {tr.text}
        </p>
      )}
    </>
  );
}

function upsertWorkerMessage(
  list: ConversationMessage[],
  incoming: ConversationMessage,
): ConversationMessage[] {
  const existingIndex = list.findIndex(
    (item) =>
      item.id === incoming.id ||
      (Boolean(incoming.clientMessageId) &&
        item.clientMessageId === incoming.clientMessageId),
  );
  if (existingIndex === -1) return [...list, incoming];
  const next = [...list];
  next[existingIndex] = { ...list[existingIndex], ...incoming };
  return next;
}

export function WorkerDesk({
  sessionId = null,
  sessionToken = null,
  initialMessages,
  onReplySent,
}: WorkerDeskProps) {
  const isLiveMode = Boolean(sessionId);

  const [messages, setMessages] = useState<ConversationMessage[]>(() => {
    if (initialMessages) return initialMessages;
    return isLiveMode ? [] : createInitialWorkerThread();
  });
  const [replyText, setReplyText] = useState('');
  const [sessionInput, setSessionInput] = useState(
    () => sessionId ?? generateSecureSessionCode(),
  );
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [sessionUnauthorized, setSessionUnauthorized] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const isSendingRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const pendingClientIdRef = useRef(createClientMessageId('worker'));
  const threadEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    document.documentElement.lang = 'en';
    document.title = sessionId
      ? `Project Unheard — Support Worker Desk (${sessionId})`
      : 'Project Unheard — Support Worker Desk (Demo mode)';
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return undefined;

    setMessages([]);
    setSessionEnded(false);
    setSessionUnauthorized(false);
    setConfirmingClear(false);
    const unsubscribe = subscribeToLiveSession(
      sessionId,
      {
        onSnapshot(snapshotMessages) {
          setMessages(snapshotMessages);
        },
        onMessage(incoming) {
          setMessages((prev) => upsertWorkerMessage(prev, incoming));
        },
        onReset() {
          sessionEpochRef.current += 1;
          isSendingRef.current = false;
          setIsSending(false);
          setSendError(false);
          setMessages([]);
          setReplyText('');
          setConfirmingClear(false);
          setSessionEnded(true);
        },
        onUnauthorized() {
          sessionEpochRef.current += 1;
          isSendingRef.current = false;
          setIsSending(false);
          setMessages([]);
          setReplyText('');
          setConfirmingClear(false);
          setSessionUnauthorized(true);
        },
      },
      sessionToken,
    );

    return unsubscribe;
  }, [sessionId, sessionToken]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
  }, [messages.length]);

  const canSend =
    replyText.trim().length > 0 && !isSending && !sessionEnded && !sessionUnauthorized;

  const handleClearAndEnd = () => {
    sessionEpochRef.current += 1;
    isSendingRef.current = false;
    setIsSending(false);
    setSendError(false);
    setMessages([]);
    setReplyText('');
    setConfirmingClear(false);
    if (sessionId) {
      setSessionEnded(true);
      void resetLiveSession(sessionId, sessionToken).catch(() => {
        // Local worker state is already erased even if relay call fails
      });
    }
  };

  const handleStartNewRandomSession = async () => {
    if (!PUBLIC_DEMO_MODE) {
      const nextCode = generateSecureSessionCode();
      window.location.assign(buildSessionUrl('worker', nextCode));
      return;
    }
    setCreatingSession(true);
    try {
      const created = await createServerLiveSession();
      window.location.assign(
        buildSessionUrl('worker', created.sessionId, created.accessToken),
      );
    } catch {
      setSendError(true);
      setCreatingSession(false);
    }
  };

  const handleCopyVisitorLink = async () => {
    if (!sessionId) return;
    const visitorUrl = `${window.location.origin}${buildSessionUrl('visitor', sessionId, sessionToken)}`;
    try {
      await navigator.clipboard?.writeText(visitorUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2500);
    } catch {
      setSessionInput(sessionId);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSendingRef.current || !replyText.trim() || sessionEnded || sessionUnauthorized) return;

    if (!sessionId) {
      const replyMessage = createWorkerReplyMessage(replyText);
      setMessages((prev) => [...prev, replyMessage]);
      setReplyText('');
      onReplySent?.(replyMessage);
      inputRef.current?.focus();
      return;
    }

    const requestEpoch = sessionEpochRef.current;
    isSendingRef.current = true;
    setIsSending(true);
    setSendError(false);

    try {
      const { message } = await postLiveSessionMessage(
        sessionId,
        {
          clientMessageId: pendingClientIdRef.current,
          sender: 'support-worker',
          text: replyText.trim(),
          locale: 'en',
        },
        sessionToken,
      );

      if (sessionEpochRef.current !== requestEpoch) return;

      setMessages((prev) => upsertWorkerMessage(prev, message));
      setReplyText('');
      pendingClientIdRef.current = createClientMessageId('worker');
      onReplySent?.(message);
      inputRef.current?.focus();
    } catch {
      if (sessionEpochRef.current !== requestEpoch) return;
      // Preserve draft and keep the same clientMessageId for idempotent retry
      setSendError(true);
    } finally {
      if (sessionEpochRef.current === requestEpoch) {
        isSendingRef.current = false;
        setIsSending(false);
      }
    }
  };

  const handleJoinSession = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = normalizeSessionId(sessionInput);
    if (!cleaned) return;
    window.location.assign(`/worker?session=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#worker-main">
        Skip to main content
      </a>

      <div className="app-frame">
        <header className="app-header">
          <div className="header-top">
            <div className="worker-brand">
              <BrandMark />
              <div className="brand-text">
                <span className="brand-name">Project Unheard</span>
                <span className="brand-subtitle">Support Worker Desk</span>
              </div>
            </div>

            {sessionId ? (
              <span className="live-session-pill" role="status">
                <span className="live-dot" aria-hidden="true" />
                <span>Live · {sessionId}</span>
              </span>
            ) : (
              <span className="demo-mode-badge" role="status">
                <SparkleIcon className="icon icon-sm" />
                <span>Demo mode</span>
              </span>
            )}
          </div>

          <form
            onSubmit={handleJoinSession}
            className="worker-session-bar"
            aria-label="Join live session"
          >
            {!PUBLIC_DEMO_MODE && (
              <>
                <label htmlFor="worker-session-input" className="session-bar-label">
                  Session
                </label>
                <input
                  id="worker-session-input"
                  type="text"
                  className="session-input"
                  value={sessionInput}
                  placeholder="e.g. u-7k4m-9p2x-3q8n"
                  onChange={(event) => setSessionInput(event.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={!normalizeSessionId(sessionInput)}
                >
                  {sessionId ? 'Switch' : 'Join live'}
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn btn-sm ${PUBLIC_DEMO_MODE ? 'btn-primary' : 'btn-ghost'}`}
              disabled={creatingSession}
              onClick={() => void handleStartNewRandomSession()}
            >
              {creatingSession
                ? 'Starting…'
                : PUBLIC_DEMO_MODE
                  ? 'Start new live session'
                  : 'New random'}
            </button>
            {sessionId && !sessionEnded && !sessionUnauthorized && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopyVisitorLink()}
              >
                {linkCopied ? 'Visitor link copied' : 'Copy visitor link'}
              </button>
            )}
            {sessionId && (
              <a className="btn btn-ghost btn-sm" href="/worker">
                Demo mode
              </a>
            )}
          </form>
        </header>

        <main id="worker-main" className="app-main" tabIndex={-1}>
          {PUBLIC_DEMO_MODE && (
            <div className="public-demo-banner" role="note">
              <span>
                Public hackathon demonstration · Use fictional information only.
                Pairing links grant temporary in-memory session access and do not
                replace production staff authentication.
              </span>
            </div>
          )}

          <section
            className="view-stack fade-in"
            aria-labelledby="worker-desk-heading"
          >
            {/* Conversation thread */}
            <div className="panel thread-panel">
              <div className="worker-thread-header">
                <div className="exchange-top-row">
                  <h1
                    id="worker-desk-heading"
                    className="view-title exchange-title"
                  >
                    Support Worker Desk
                  </h1>

                  {(isLiveMode || messages.length > 0) &&
                    !sessionEnded &&
                    !sessionUnauthorized &&
                    !confirmingClear && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmingClear(true)}
                      >
                        <RefreshIcon className="icon icon-sm" />
                        <span>Clear &amp; end conversation</span>
                      </button>
                    )}
                </div>
                <p className="view-subtitle">
                  {sessionId
                    ? `Connected to in-memory session “${sessionId}”. Messages appear only after the visitor presses Send.`
                    : 'Local mock conversation. Replies stay on this screen in demo mode.'}
                </p>
              </div>

              {confirmingClear && (
                <div
                  className="confirm-clear-bar"
                  role="alertdialog"
                  aria-label="Clear and end conversation"
                >
                  <p className="confirm-clear-text">
                    Clear and end this conversation? All messages will be erased
                    from both screens and relay memory, and the visitor’s camera
                    will stop.
                  </p>
                  <div className="confirm-clear-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleClearAndEnd}
                    >
                      <span>Confirm clear &amp; end</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfirmingClear(false)}
                    >
                      <span>Keep conversation</span>
                    </button>
                  </div>
                </div>
              )}

              {sessionUnauthorized && (
                <div className="confirm-clear-bar" role="alert">
                  <p className="confirm-clear-text">
                    This public session link is invalid, expired, or missing its
                    pairing token. Start a new live session and share the visitor
                    link to pair.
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
                          ? 'Starting…'
                          : 'Start new live session'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {sessionEnded && !sessionUnauthorized && (
                <div className="session-ended-banner" role="status">
                  <p className="session-ended-text">
                    Conversation cleared and ended. All messages were erased
                    from this session and relay memory.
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
                          ? 'Starting…'
                          : 'Start new random session'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div
                className="thread-log"
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                aria-label="Support worker conversation"
              >
                {messages.length === 0 ? (
                  <p className="empty-thread">
                    Waiting for visitor to send a confirmed message…
                  </p>
                ) : (
                  <ol className="message-list">
                    {messages.map((msg) => {
                      const isWorker = msg.sender === 'support-worker';
                      return (
                        <li
                          key={msg.id}
                          className={`message-item ${isWorker ? 'message-item--visitor' : 'message-item--worker'}`}
                        >
                          <div className="message-meta">
                            <span className="message-sender">
                              {isWorker ? 'You (Support Worker)' : 'Visitor'}
                            </span>
                            <span className="message-time">{msg.timestamp}</span>
                          </div>

                          <div
                            className={`message-bubble ${isWorker ? 'bubble--visitor' : 'bubble--incoming-visitor'}`}
                          >
                            {isWorker ? (
                              <WorkerMessageBody msg={msg} />
                            ) : (
                              <VisitorMessageBody msg={msg} />
                            )}
                          </div>

                          {msg.translation?.status === 'failed' && (
                            <div
                              className="translation-failed-note"
                              role="status"
                            >
                              <AlertIcon className="icon icon-sm" />
                              <span>
                                {isWorker
                                  ? `Translation failed. The visitor sees your original ${LANGUAGE_NAMES[msg.locale] ?? msg.locale} text. Keep it short and simple, or request an interpreter.`
                                  : `Translation unavailable. This is the visitor’s original ${LANGUAGE_NAMES[msg.locale] ?? msg.locale} message. Don’t guess the meaning: request an interpreter or ask the visitor to use a quick message.`}
                              </span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
                <div ref={threadEndRef} />
              </div>
            </div>

            {/* Reply composer */}
            <div className="panel">
              <form onSubmit={handleSubmit} className="composer-form">
                <label htmlFor="worker-reply-input" className="field-label">
                  Reply to visitor
                </label>

                {sendError && (
                  <div className="send-error-banner" role="alert">
                    <AlertIcon className="icon send-error-icon" />
                    <p>
                      Reply couldn’t be sent right now. Your text is still
                      here—please try again.
                    </p>
                  </div>
                )}

                <textarea
                  id="worker-reply-input"
                  ref={inputRef}
                  className="text-input worker-reply-input"
                  rows={3}
                  value={replyText}
                  disabled={isSending || sessionEnded || sessionUnauthorized}
                  placeholder={
                    sessionUnauthorized
                      ? 'Start a new live session above to pair with a visitor.'
                      : sessionEnded
                        ? 'This conversation has ended. Start a new session to continue.'
                        : 'Write a clear reply to the visitor…'
                  }
                  onChange={(event) => {
                    setReplyText(event.target.value);
                    pendingClientIdRef.current =
                      createClientMessageId('worker');
                    if (sendError) setSendError(false);
                  }}
                />
                <div className="action-row">
                  <button
                    type="submit"
                    className="btn btn-primary btn-grow"
                    disabled={!canSend}
                  >
                    <SendIcon className="icon" />
                    <span>{isSending ? 'Sending…' : 'Send reply'}</span>
                  </button>
                </div>
              </form>
            </div>
          </section>
        </main>

        <footer className="app-footer">
          <p>
            {sessionId
              ? `Project Unheard · Support Worker Desk · Session ${sessionId}`
              : 'Project Unheard · Support Worker Desk · Demo mode'}
          </p>
        </footer>
      </div>
    </div>
  );
}
