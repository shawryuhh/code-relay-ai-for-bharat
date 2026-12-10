import { useEffect, useRef } from 'react';
import type { Translations } from '../data/translations';
import type { DraftMessage } from '../types/communication';
import {
  AlertIcon,
  ArrowLeftIcon,
  RefreshIcon,
  SendIcon,
  ShieldIcon,
} from './Icons';

interface ReviewViewProps {
  t: Translations;
  draft: DraftMessage;
  isSending: boolean;
  hasSendError: boolean;
  onDraftChange: (text: string) => void;
  onBack: () => void;
  onSend: () => void;
}

export function ReviewView({
  t,
  draft,
  isSending,
  hasSendError,
  onDraftChange,
  onBack,
  onSend,
}: ReviewViewProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
    const len = textareaRef.current?.value.length ?? 0;
    textareaRef.current?.setSelectionRange(len, len);
  }, []);

  const trimmedLength = draft.text.trim().length;
  const canResetPrompt =
    Boolean(draft.originalText) && draft.text !== draft.originalText;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmedLength || isSending) return;
    onSend();
  };

  const sendLabel = isSending
    ? t.review.sendingButton
    : hasSendError
      ? t.review.retrySendButton
      : t.review.sendButton;

  return (
    <section
      className="panel review-panel fade-in"
      aria-labelledby="review-heading"
    >
      <div className="review-status-row">
        <span className="status-pill status-pill--draft" role="status">
          <ShieldIcon className="icon icon-sm" />
          <span>{t.review.draftStatus}</span>
        </span>
      </div>

      <h1 id="review-heading" className="view-title">
        {t.review.heading}
      </h1>

      {hasSendError && (
        <div className="send-error-banner" role="alert">
          <AlertIcon className="icon send-error-icon" />
          <p>{t.review.sendErrorMessage}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="review-form">
        <label htmlFor="review-editor" className="field-label">
          {t.review.editorLabel}
        </label>

        <textarea
          id="review-editor"
          ref={textareaRef}
          className="text-input text-input--review"
          rows={5}
          value={draft.text}
          disabled={isSending}
          onChange={(event) => onDraftChange(event.target.value)}
        />

        {canResetPrompt && draft.originalText && (
          <div className="review-reset-row">
            <button
              type="button"
              className="helper-chip"
              disabled={isSending}
              onClick={() => {
                onDraftChange(draft.originalText ?? '');
                textareaRef.current?.focus();
              }}
            >
              <RefreshIcon className="icon icon-sm" />
              <span>{t.review.resetPrompt}</span>
            </button>
          </div>
        )}

        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isSending}
            onClick={onBack}
          >
            <ArrowLeftIcon className="icon" />
            <span>{t.review.backButton}</span>
          </button>

          <button
            type="submit"
            className="btn btn-primary btn-grow"
            disabled={!trimmedLength || isSending}
          >
            <SendIcon className="icon" />
            <span>{sendLabel}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
