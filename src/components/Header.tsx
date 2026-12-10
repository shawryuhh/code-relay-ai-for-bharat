import type { Locale } from '../types/communication';
import type { Translations } from '../data/translations';
import { ChatIcon, GlobeIcon } from './Icons';
import { BrandMark } from './PromptIllustration';

export type FlowStep = 'compose' | 'review' | 'exchange' | 'camera';

interface HeaderProps {
  locale: Locale;
  t: Translations;
  activeStep: FlowStep;
  messageCount: number;
  liveSessionId?: string;
  onChangeLocale: (locale: Locale) => void;
  onOpenThread: () => void;
  onGoHome: () => void;
}

export function Header({
  locale,
  t,
  activeStep,
  messageCount,
  liveSessionId,
  onChangeLocale,
  onOpenThread,
  onGoHome,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="header-top">
        <button
          type="button"
          className="brand-button"
          onClick={onGoHome}
          aria-label={`${t.brandName} — ${t.steps.compose}`}
        >
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">{t.brandName}</span>
            <span className="brand-subtitle">{t.brandSubtitle}</span>
          </span>
        </button>

        <div
          className="language-switcher"
          role="group"
          aria-label={t.languageLabel}
        >
          <span className="language-prefix">
            <GlobeIcon className="icon icon-sm" />
            <span className="sr-only">{t.languageLabel}</span>
          </span>
          <button
            type="button"
            className={`lang-btn ${locale === 'en' ? 'is-active' : ''}`}
            aria-pressed={locale === 'en'}
            onClick={() => onChangeLocale('en')}
          >
            {t.englishLabel}
          </button>
          <button
            type="button"
            className={`lang-btn ${locale === 'hi' ? 'is-active' : ''}`}
            aria-pressed={locale === 'hi'}
            onClick={() => onChangeLocale('hi')}
          >
            {t.hindiLabel}
          </button>
        </div>
      </div>

      <nav className="step-nav" aria-label="Visitor flow steps">
        <ol className="step-list">
          <li
            className={`step-pill ${activeStep === 'compose' || activeStep === 'camera' ? 'is-current' : ''}`}
            aria-current={activeStep === 'compose' ? 'step' : undefined}
          >
            <span>{t.steps.compose}</span>
          </li>
          <li
            className={`step-pill ${activeStep === 'review' ? 'is-current' : ''}`}
            aria-current={activeStep === 'review' ? 'step' : undefined}
          >
            <span>{t.steps.review}</span>
          </li>
          <li
            className={`step-pill ${activeStep === 'exchange' ? 'is-current' : ''}`}
            aria-current={activeStep === 'exchange' ? 'step' : undefined}
          >
            <span>{t.steps.exchange}</span>
          </li>
        </ol>

        <div className="step-nav-end">
          {liveSessionId && (
            <span className="live-session-pill">
              <span className="live-dot" aria-hidden="true" />
              <span>{t.session.liveBadge(liveSessionId)}</span>
            </span>
          )}

          {messageCount > 0 && activeStep !== 'exchange' && (
            <button
              type="button"
              className="thread-jump-btn"
              onClick={onOpenThread}
            >
              <ChatIcon className="icon icon-sm" />
              <span>
                {t.viewThreadButton} ({messageCount})
              </span>
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
