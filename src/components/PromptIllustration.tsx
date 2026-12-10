import type { IllustrationId } from '../types/communication';

interface PromptIllustrationProps {
  id: IllustrationId;
  className?: string;
}

/**
 * Custom editorial-style SVG illustrations tailored to Project Unheard's
 * warm ivory, deep indigo, lavender, and mint visual system.
 */
export function PromptIllustration({
  id,
  className = 'prompt-illustration',
}: PromptIllustrationProps) {
  switch (id) {
    case 'speak-alone':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#EFEAFA" />
          {/* Quiet room door frame */}
          <rect
            x="22"
            y="18"
            width="44"
            height="58"
            rx="10"
            fill="#FFFDF9"
            stroke="#1E2146"
            strokeWidth="2.5"
          />
          <circle cx="57" cy="48" r="2.8" fill="#5B489E" />
          {/* Two calm figures speaking privately */}
          <circle cx="38" cy="36" r="6.5" fill="#C7B8EE" stroke="#1E2146" strokeWidth="2.2" />
          <path
            d="M28 57c0-6 4.5-10 10-10s10 4 10 10"
            fill="#DDF4EC"
            stroke="#1E2146"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Privacy shield badge */}
          <path
            d="M86 24l15 5.5v11.2c0 10.2-6.2 18.6-15 21.8-8.8-3.2-15-11.6-15-21.8V29.5L86 24Z"
            fill="#DDF4EC"
            stroke="#1E2146"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M80.5 42.5l3.8 3.8 7.5-8"
            stroke="#166852"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'interpreter':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#E3F5EE" />
          {/* Connection arcs */}
          <path
            d="M44 24c10-6 22-6 32 0"
            stroke="#5B489E"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray="4 4"
          />
          <circle cx="60" cy="21" r="4" fill="#C7B8EE" stroke="#1E2146" strokeWidth="2" />
          {/* Left expressive hand */}
          <path
            d="M32 66V43a3.5 3.5 0 0 1 7 0v8m0-11a3.5 3.5 0 0 1 7 0v10m0-8a3.5 3.5 0 0 1 7 0v14c0 8-5 14-12 14h-2c-5 0-9-4-9-9v-9a3.5 3.5 0 0 1 7 0"
            fill="#FFFDF9"
            stroke="#1E2146"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Right expressive hand */}
          <path
            d="M88 66V43a3.5 3.5 0 0 0-7 0v8m0-11a3.5 3.5 0 0 0-7 0v10m0-8a3.5 3.5 0 0 0-7 0v14c0 8 5 14 12 14h2c5 0 9-4 9-9v-9a3.5 3.5 0 0 0-7 0"
            fill="#EFEAFA"
            stroke="#1E2146"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'write-reply':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#EAEBF8" />
          {/* Speech notepad */}
          <rect
            x="22"
            y="18"
            width="62"
            height="54"
            rx="12"
            fill="#FFFDF9"
            stroke="#1E2146"
            strokeWidth="2.4"
          />
          <path
            d="M34 34h36M34 45h28M34 56h18"
            stroke="#1E2146"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <rect x="34" y="24" width="16" height="4" rx="2" fill="#9EDAC5" />
          {/* Stylus / pencil */}
          <g transform="rotate(-35 88 52)">
            <rect
              x="76"
              y="26"
              width="12"
              height="40"
              rx="4"
              fill="#C7B8EE"
              stroke="#1E2146"
              strokeWidth="2.3"
            />
            <path
              d="M76 62l6 10 6-10"
              fill="#FFFDF9"
              stroke="#1E2146"
              strokeWidth="2.3"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      );

    case 'form-help':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#E3F5EE" />
          {/* Document sheet */}
          <rect
            x="28"
            y="15"
            width="50"
            height="62"
            rx="10"
            fill="#FFFDF9"
            stroke="#1E2146"
            strokeWidth="2.4"
          />
          <rect x="37" y="25" width="14" height="10" rx="3" fill="#EFEAFA" stroke="#5B489E" strokeWidth="2" />
          <path
            d="M57 28h12M57 34h10M37 46h32M37 56h24M37 66h18"
            stroke="#1E2146"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* Helper mint badge */}
          <circle cx="84" cy="60" r="15" fill="#C7B8EE" stroke="#1E2146" strokeWidth="2.4" />
          <path
            d="M84 53v14M77 60h14"
            stroke="#1E2146"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'appointment':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#EFEAFA" />
          {/* Calendar card */}
          <rect
            x="24"
            y="22"
            width="60"
            height="54"
            rx="11"
            fill="#FFFDF9"
            stroke="#1E2146"
            strokeWidth="2.4"
          />
          <path
            d="M24 36h60"
            stroke="#1E2146"
            strokeWidth="2.4"
          />
          <path
            d="M24 33a11 11 0 0 1 11-11h38a11 11 0 0 1 11 11v3H24v-3Z"
            fill="#C7B8EE"
            stroke="#1E2146"
            strokeWidth="2.4"
          />
          <path d="M40 16v10M68 16v10" stroke="#1E2146" strokeWidth="2.8" strokeLinecap="round" />
          <rect x="35" y="45" width="10" height="10" rx="3" fill="#EAEBF8" />
          <rect x="50" y="45" width="10" height="10" rx="3" fill="#DDF4EC" />
          <rect x="35" y="59" width="10" height="8" rx="2.5" fill="#EAEBF8" />
          {/* Confirmed checkmark */}
          <circle cx="86" cy="58" r="15" fill="#DDF4EC" stroke="#1E2146" strokeWidth="2.4" />
          <path
            d="M79.5 58.2l4.2 4.2 8.8-9"
            stroke="#166852"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'need-moment':
      return (
        <svg
          viewBox="0 0 120 92"
          fill="none"
          aria-hidden="true"
          focusable="false"
          className={className}
        >
          <rect x="6" y="6" width="108" height="80" rx="18" fill="#EAEBF8" />
          {/* Gentle layered breathing rings */}
          <circle cx="60" cy="46" r="30" fill="#EFEAFA" stroke="#C7B8EE" strokeWidth="2" />
          <circle cx="60" cy="46" r="21" fill="#DDF4EC" stroke="#9EDAC5" strokeWidth="2" />
          <circle cx="60" cy="46" r="12" fill="#FFFDF9" stroke="#1E2146" strokeWidth="2.4" />
          {/* Pause bars */}
          <path
            d="M56.5 41v10M63.5 41v10"
            stroke="#1E2146"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function BrandMark() {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className="brand-mark"
    >
      <rect width="40" height="40" rx="12" fill="#1E2146" />
      <rect x="7" y="10" width="17" height="14" rx="5" fill="#C7B8EE" />
      <rect x="16" y="16" width="17" height="14" rx="5" fill="#9EDAC5" />
      <path
        d="M20.5 23h8"
        stroke="#1E2146"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
