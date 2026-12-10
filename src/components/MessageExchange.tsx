import { useEffect, useRef, useState } from 'react';
import type { Translations } from '../data/translations';
import type { ConversationMessage, Locale } from '../types/communication';
import {
  AlertIcon,
  CameraIcon,
  CardsIcon,
  EditIcon,
  KeyboardIcon,
  RefreshIcon,
  SparkleIcon,
} from './Icons';

interface MessageExchangeProps {
  t: Translations;
  locale: Locale;
  messages: ConversationMessage[];
  pendingReplyCount: number;
  canClearSession?: boolean;
  onReviewAgain: (message: ConversationMessage) => void;
  onChoosePrompt: () => void;
  onTypeNew: () => void;
  onOpenCameraDemo: () => void;
  onResetSession: () => void;
}

/**
 * Modular conversation exchange view.
 * Driven by props so teammates can plug in WebSocket / REST streams via
 * `SupportRelayAdapter` without modifying layout or accessibility.
 */
export function MessageExchange({
  t,
  locale,
  messages,
  pendingReplyCount,
  canClearSession = false,
  onReviewAgain,
  onChoosePrompt,
  onTypeNew,
  onOpenCameraDemo,
  onResetSession,
}: MessageExchangeProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
  }, [messages, pendingReplyCount]);

  const visitorMessagesCount = messages.filter(
    (m) => m.sender === 'visitor',
  ).length;

  return (
    <section className="view-stack fade-in" aria-labelledby="exchange-heading">
      <div className="panel thread-panel">
        <div className="exchange-top-row">
          <h1
            id="exchange-heading"
            ref={headingRef}
            tabIndex={-1}
            className="view-title exchange-title"
          >
            {t.exchange.heading}
          </h1>

          {(messages.length > 0 || canClearSession) && !confirmingClear && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmingClear(true)}
            >
              <RefreshIcon className="icon icon-sm" />
              <span>{t.exchange.clearSessionButton}</span>
            </button>
          )}
        </div>

        {confirmingClear && (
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
                onClick={() => {
                  setConfirmingClear(false);
                  onResetSession();
                }}
              >
                <span>{t.exchange.confirmClearAction}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmingClear(false)}
              >
                <span>{t.exchange.cancelClearAction}</span>
              </button>
            </div>
          </div>
        )}

        <div
          className="thread-log"
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-label={t.exchange.heading}
        >
          {messages.length === 0 ? (
            <p className="empty-thread">{t.exchange.emptyState}</p>
          ) : (
            <ol className="message-list">
              {messages.map((msg) => {
                const isVisitor = msg.sender === 'visitor';
                const isFailed =
                  isVisitor && msg.deliveryStatus === 'reply-failed';
                const isReceived =
                  isVisitor && msg.deliveryStatus === 'received';
                const isWaiting =
                  isVisitor &&
                  msg.deliveryStatus === 'awaiting-reply' &&
                  visitorMessagesCount > 1;

                return (
                  <li
                    key={msg.id}
                    className={`message-item ${isVisitor ? 'message-item--visitor' : 'message-item--worker'}`}
                  >
                    <div className="message-meta">
                      <span className="message-sender">
                        {isVisitor
                          ? t.exchange.youLabel
                          : t.exchange.workerLabel}
                      </span>
                      <span className="message-time">{msg.timestamp}</span>
                    </div>

                    <div
                      className={`message-bubble ${isVisitor ? 'bubble--visitor' : 'bubble--worker'}`}
                    >
                      {!isVisitor && msg.isSimulated && (
                        <span className="simulated-tag">
                          <SparkleIcon className="icon icon-xs" />
                          <span>{t.exchange.demoReplyLabel}</span>
                        </span>
                      )}

                      {(() => {
                        const tr = msg.translation;
                        // Worker reply translated into the visitor's current language
                        if (
                          !isVisitor &&
                          tr?.text &&
                          (tr.status === 'phrasebook' || tr.status === 'machine') &&
                          tr.targetLocale === locale
                        ) {
                          return (
                            <>
                              <p className="message-text" lang={tr.targetLocale}>
                                {tr.text}
                              </p>
                              <span
                                className={`translation-tag ${tr.status === 'machine' ? 'translation-tag--machine' : ''}`}
                              >
                                {tr.status === 'machine'
                                  ? t.exchange.machineTranslatedTag
                                  : t.exchange.translatedTag}
                              </span>
                              <p className="message-original" lang={msg.locale}>
                                <span className="message-original-label">
                                  {t.exchange.originalLabel}:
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
                      })()}
                    </div>

                    {!isVisitor &&
                      msg.translation?.status === 'failed' &&
                      msg.locale !== locale && (
                        <div className="translation-failed-note" role="status">
                          <AlertIcon className="icon icon-sm" />
                          <span>{t.exchange.translationFailed}</span>
                        </div>
                      )}

                    {isReceived && (
                      <span className="receipt-confirmed-tag">
                        {t.exchange.receivedAtDeskLabel}
                      </span>
                    )}

                    {/* Translation status of the visitor's own message, separate from delivery */}
                    {isVisitor && msg.translation?.status === 'failed' && (
                      <div className="translation-failed-note" role="status">
                        <AlertIcon className="icon icon-sm" />
                        <span>{t.exchange.outgoingTranslationFailed}</span>
                      </div>
                    )}

                    {isVisitor &&
                      (msg.translation?.status === 'phrasebook' ||
                        msg.translation?.status === 'machine') && (
                        <span
                          className={`translation-tag translation-tag--outgoing ${msg.translation.status === 'machine' ? 'translation-tag--machine' : ''}`}
                        >
                          {msg.translation.status === 'machine'
                            ? t.exchange.outgoingMachineTag
                            : t.exchange.outgoingTranslatedTag}
                        </span>
                      )}

                    {isWaiting && (
                      <span className="message-status-inline">
                        {t.exchange.messageWaitingLabel}
                      </span>
                    )}

                    {isFailed && (
                      <div className="reply-failed-card" role="status">
                        <div className="reply-failed-text-row">
                          <AlertIcon className="icon icon-sm reply-failed-icon" />
                          <span>{t.exchange.replyFailedStatus}</span>
                        </div>
                        <button
                          type="button"
                          className="reply-failed-action"
                          onClick={() => onReviewAgain(msg)}
                        >
                          <EditIcon className="icon icon-sm" />
                          <span>{t.exchange.reviewAgainButton}</span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {pendingReplyCount > 0 && (
            <div className="typing-indicator" role="status">
              <span className="typing-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>{t.exchange.waitingIndicator(pendingReplyCount)}</span>
            </div>
          )}

          <div ref={threadEndRef} />
        </div>
      </div>

      {/* Direct continuation options */}
      <div className="panel next-actions-panel">
        <div className="entry-grid">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onChoosePrompt}
          >
            <CardsIcon className="icon" />
            <span>{t.exchange.quickMessagesButton}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onTypeNew}
          >
            <KeyboardIcon className="icon" />
            <span>{t.exchange.typeMessageButton}</span>
          </button>

          <button
            type="button"
            className="btn btn-lavender entry-btn--camera"
            onClick={onOpenCameraDemo}
          >
            <CameraIcon className="icon" />
            <span>{t.exchange.cameraButton}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
