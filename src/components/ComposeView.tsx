import { useEffect, useRef, useState } from 'react';
import { VISUAL_PROMPTS } from '../data/prompts';
import type { Translations } from '../data/translations';
import type { Locale, VisualPrompt } from '../types/communication';
import {
  ArrowRightIcon,
  CameraIcon,
  CardsIcon,
  ClearIcon,
  EyeCheckIcon,
  KeyboardIcon,
} from './Icons';
import { PromptIllustration } from './PromptIllustration';

export type ComposeMode = 'prompts' | 'type';

interface ComposeViewProps {
  locale: Locale;
  t: Translations;
  composeMode: ComposeMode;
  typedText: string;
  focusTarget: 'none' | 'composer' | 'prompts';
  onFocusHandled: () => void;
  onComposeModeChange: (mode: ComposeMode) => void;
  onTypedTextChange: (value: string) => void;
  onSelectPrompt: (prompt: VisualPrompt) => void;
  onReviewTyped: () => void;
  onOpenCameraDemo: () => void;
}

const FEATURED_PROMPT_IDS = new Set(['speak-alone', 'need-interpreter']);

export function ComposeView({
  locale,
  t,
  composeMode,
  typedText,
  focusTarget,
  onFocusHandled,
  onComposeModeChange,
  onTypedTextChange,
  onSelectPrompt,
  onReviewTyped,
  onOpenCameraDemo,
}: ComposeViewProps) {
  const [showEmptyWarning, setShowEmptyWarning] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const promptsSectionRef = useRef<HTMLElement>(null);

  const featuredPrompts = VISUAL_PROMPTS.filter((p) =>
    FEATURED_PROMPT_IDS.has(p.id),
  );
  const morePrompts = VISUAL_PROMPTS.filter(
    (p) => !FEATURED_PROMPT_IDS.has(p.id),
  );

  useEffect(() => {
    if (focusTarget === 'composer' && composeMode === 'type') {
      textareaRef.current?.focus();
      onFocusHandled();
    } else if (focusTarget === 'prompts' && composeMode === 'prompts') {
      promptsSectionRef.current?.focus();
      onFocusHandled();
    }
  }, [focusTarget, composeMode, onFocusHandled]);

  const handleReviewSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!typedText.trim()) {
      setShowEmptyWarning(true);
      textareaRef.current?.focus();
      return;
    }
    setShowEmptyWarning(false);
    onReviewTyped();
  };

  return (
    <div className="view-stack fade-in">
      {/* Focused opening decision */}
      <section className="decision-card" aria-labelledby="compose-heading">
        <h1 id="compose-heading" className="view-title">
          {t.compose.heading}
        </h1>
        <p className="view-subtitle">{t.compose.subline}</p>

        <div
          className="entry-grid"
          role="group"
          aria-label={t.compose.entryNavLabel}
        >
          <button
            type="button"
            className={`entry-btn ${composeMode === 'prompts' ? 'is-selected' : ''}`}
            aria-pressed={composeMode === 'prompts'}
            onClick={() => onComposeModeChange('prompts')}
          >
            <CardsIcon className="icon" />
            <span>{t.compose.quickMessagesTab}</span>
          </button>

          <button
            type="button"
            className={`entry-btn ${composeMode === 'type' ? 'is-selected' : ''}`}
            aria-pressed={composeMode === 'type'}
            onClick={() => {
              onComposeModeChange('type');
              window.requestAnimationFrame(() => textareaRef.current?.focus());
            }}
          >
            <KeyboardIcon className="icon" />
            <span>{t.compose.typeMessageTab}</span>
          </button>

          <button
            type="button"
            className="entry-btn entry-btn--camera"
            onClick={onOpenCameraDemo}
          >
            <CameraIcon className="icon" />
            <span>{t.compose.signCameraTab}</span>
          </button>
        </div>
      </section>

      {/* Active input surface */}
      {composeMode === 'prompts' ? (
        <section
          ref={promptsSectionRef}
          tabIndex={-1}
          className="prompts-stack"
          aria-labelledby="featured-prompts-heading"
        >
          <h2 id="featured-prompts-heading" className="sr-only">
            {t.compose.featuredHeading}
          </h2>

          {/* Featured private-conversation and interpreter cards */}
          <div className="featured-grid">
            {featuredPrompts.map((prompt) => (
              <button
                key={prompt.id}
                type="button"
                className={`featured-card featured-card--${prompt.accent}`}
                onClick={() => onSelectPrompt(prompt)}
              >
                <div className="featured-art-wrap">
                  <PromptIllustration
                    id={prompt.illustration}
                    className="featured-illustration"
                  />
                </div>
                <div className="featured-body">
                  <span className="featured-message">
                    {prompt.message[locale]}
                  </span>
                  <span className="featured-hint">
                    {prompt.shortHint[locale]}
                  </span>
                </div>
                <ArrowRightIcon className="icon featured-arrow" />
              </button>
            ))}
          </div>

          {/* Compact More messages section */}
          <div className="panel compact-more-panel">
            <h2 className="compact-heading">{t.compose.moreMessagesHeading}</h2>
            <div className="more-list">
              {morePrompts.map((prompt) => (
                <button
                  key={prompt.id}
                  type="button"
                  className="more-item"
                  onClick={() => onSelectPrompt(prompt)}
                >
                  <PromptIllustration
                    id={prompt.illustration}
                    className="more-illustration"
                  />
                  <span className="more-message">{prompt.message[locale]}</span>
                  <ArrowRightIcon className="icon icon-sm more-arrow" />
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="panel" aria-labelledby="type-section-heading">
          <form
            onSubmit={handleReviewSubmit}
            className="composer-form"
            noValidate
          >
            <label
              id="type-section-heading"
              htmlFor="visitor-message-input"
              className="field-label"
            >
              {t.compose.typeLabel}
            </label>
            <textarea
              id="visitor-message-input"
              ref={textareaRef}
              className="text-input"
              rows={4}
              value={typedText}
              placeholder={t.compose.typePlaceholder}
              aria-invalid={showEmptyWarning}
              aria-describedby={
                showEmptyWarning ? 'composer-empty-error' : undefined
              }
              onChange={(event) => {
                onTypedTextChange(event.target.value);
                if (showEmptyWarning && event.target.value.trim()) {
                  setShowEmptyWarning(false);
                }
              }}
            />

            {showEmptyWarning && (
              <p id="composer-empty-error" className="inline-error" role="alert">
                {t.compose.emptyWarning}
              </p>
            )}

            <div className="action-row">
              {typedText.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onTypedTextChange('');
                    setShowEmptyWarning(false);
                    textareaRef.current?.focus();
                  }}
                >
                  <ClearIcon className="icon" />
                  <span>{t.compose.clearText}</span>
                </button>
              )}
              <button type="submit" className="btn btn-primary btn-grow">
                <EyeCheckIcon className="icon" />
                <span>{t.compose.reviewButton}</span>
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
