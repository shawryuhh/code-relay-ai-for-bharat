import { useEffect, useRef, useState } from 'react';
import { AlertIcon, SendIcon, SparkleIcon } from '../components/Icons';
import { BrandMark } from '../components/PromptIllustration';
import {
  createClientMessageId,
  normalizeSessionId,
  postLiveSessionMessage,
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
  /** Optional hook so backend relay / translation can be connected later. */
  initialMessages?: ConversationMessage[];
  onReplySent?: (message: ConversationMessage) => void;
}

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
  initialMessages,
  onReplySent,
}: WorkerDeskProps) {
  const isLiveMode = Boolean(sessionId);

  const [messages, setMessages] = useState<ConversationMessage[]>(() => {
    if (initialMessages) return initialMessages;
    return isLiveMode ? [] : createInitialWorkerThread();
  });
  const [replyText, setReplyText] = useState('');
  const [sessionInput, setSessionInput] = useState(sessionId ?? 'desk-1');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState(false);

  const isSendingRef = useRef(false);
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
    const unsubscribe = subscribeToLiveSession(sessionId, {
      onSnapshot(snapshotMessages) {
        setMessages(snapshotMessages);
      },
      onMessage(incoming) {
        setMessages((prev) => upsertWorkerMessage(prev, incoming));
      },
      onReset() {
        setMessages([]);
      },
    });

    return unsubscribe;
  }, [sessionId]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
  }, [messages.length]);

  const canSend = replyText.trim().length > 0 && !isSending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSendingRef.current || !replyText.trim()) return;

    if (!sessionId) {
      const replyMessage = createWorkerReplyMessage(replyText);
      setMessages((prev) => [...prev, replyMessage]);
      setReplyText('');
      onReplySent?.(replyMessage);
      inputRef.current?.focus();
      return;
    }

    isSendingRef.current = true;
    setIsSending(true);
    setSendError(false);

    try {
      const { message } = await postLiveSessionMessage(sessionId, {
        clientMessageId: pendingClientIdRef.current,
        sender: 'support-worker',
        text: replyText.trim(),
        locale: 'en',
      });

      setMessages((prev) => upsertWorkerMessage(prev, message));
      setReplyText('');
      pendingClientIdRef.current = createClientMessageId('worker');
      onReplySent?.(message);
      inputRef.current?.focus();
    } catch {
      // Preserve draft and keep the same clientMessageId for idempotent retry
      setSendError(true);
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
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
            <label htmlFor="worker-session-input" className="session-bar-label">
              Session
            </label>
            <input
              id="worker-session-input"
              type="text"
              className="session-input"
              value={sessionInput}
              placeholder="e.g. desk-1"
              onChange={(event) => setSessionInput(event.target.value)}
            />
            <button
              type="submit"
              className="btn btn-secondary btn-sm"
              disabled={!normalizeSessionId(sessionInput)}
            >
              {sessionId ? 'Switch' : 'Join live'}
            </button>
            {sessionId && (
              <a className="btn btn-ghost btn-sm" href="/worker">
                Demo mode
              </a>
            )}
          </form>
        </header>

        <main id="worker-main" className="app-main" tabIndex={-1}>
          <section
            className="view-stack fade-in"
            aria-labelledby="worker-desk-heading"
          >
            {/* Conversation thread */}
            <div className="panel thread-panel">
              <div className="worker-thread-header">
                <h1
                  id="worker-desk-heading"
                  className="view-title exchange-title"
                >
                  Support Worker Desk
                </h1>
                <p className="view-subtitle">
                  {sessionId
                    ? `Connected to in-memory session “${sessionId}”. Messages appear only after the visitor presses Send.`
                    : 'Local mock conversation. Replies stay on this screen in demo mode.'}
                </p>
              </div>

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
                  disabled={isSending}
                  placeholder="Write a clear reply to the visitor…"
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
