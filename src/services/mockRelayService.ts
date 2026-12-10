import { VISUAL_PROMPTS } from '../data/prompts';
import type {
  ConversationMessage,
  Locale,
  MessageSource,
  SupportRelayAdapter,
} from '../types/communication';

export type MockRelayMode =
  | 'normal'
  | 'send-error'
  | 'send-error-once'
  | 'reply-error'
  | 'reply-error-once'
  | 'slow-reply';

export interface MockRelayOptions {
  mode?: MockRelayMode;
  delayMs?: number;
}

let messageSequence = 0;

function formatTime(locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function generateId(prefix: string): string {
  messageSequence += 1;
  return `${prefix}-${Date.now()}-${messageSequence}-${Math.random().toString(36).slice(2, 6)}`;
}

function selectSimulatedReply(
  text: string,
  locale: Locale,
  promptId?: string,
): string {
  if (promptId) {
    const matched = VISUAL_PROMPTS.find((item) => item.id === promptId);
    if (matched) {
      return matched.simulatedReply[locale];
    }
  }

  const normalized = text.toLowerCase();

  if (
    normalized.includes('alone') ||
    normalized.includes('private') ||
    normalized.includes('अकेले') ||
    normalized.includes('निजी') ||
    normalized.includes('गोपनीय')
  ) {
    return VISUAL_PROMPTS[0].simulatedReply[locale];
  }

  if (
    normalized.includes('interpreter') ||
    normalized.includes('isl') ||
    normalized.includes('sign') ||
    normalized.includes('दुभाष') ||
    normalized.includes('इंटरप्रेटर') ||
    normalized.includes('सांकेतिक')
  ) {
    return VISUAL_PROMPTS[1].simulatedReply[locale];
  }

  if (
    normalized.includes('form') ||
    normalized.includes('document') ||
    normalized.includes('paper') ||
    normalized.includes('फ़ॉर्म') ||
    normalized.includes('दस्तावेज़')
  ) {
    return VISUAL_PROMPTS[3].simulatedReply[locale];
  }

  if (
    normalized.includes('appointment') ||
    normalized.includes('अपॉइंटमेंट')
  ) {
    return VISUAL_PROMPTS[4].simulatedReply[locale];
  }

  if (
    normalized.includes('wait') ||
    normalized.includes('break') ||
    normalized.includes('moment') ||
    normalized.includes('रुक') ||
    normalized.includes('विराम')
  ) {
    return VISUAL_PROMPTS[5].simulatedReply[locale];
  }

  if (locale === 'hi') {
    return 'ठीक है, बताने के लिए धन्यवाद। मैं आगे आपकी क्या मदद कर सकता/सकती हूँ?';
  }

  return 'Got it—thank you for letting me know. How can I help you next?';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Factory for mock `SupportRelayAdapter` instances supporting normal replies,
 * immediate send failures, failed replies, and slow replies for testing/preview.
 */
export function createMockRelayService(
  options: MockRelayOptions = {},
): SupportRelayAdapter {
  const mode = options.mode ?? 'normal';
  let attemptCount = 0;

  return {
    sendVisitorMessage({
      text,
      locale,
      source,
      promptId,
    }: {
      text: string;
      locale: Locale;
      source: MessageSource;
      promptId?: string;
    }) {
      attemptCount += 1;

      if (
        mode === 'send-error' ||
        (mode === 'send-error-once' && attemptCount === 1)
      ) {
        throw new Error('Mock immediate send failure');
      }

      const outgoing: ConversationMessage = {
        id: generateId('visitor'),
        sender: 'visitor',
        text: text.trim(),
        timestamp: formatTime(locale),
        source,
        promptId,
        isSimulated: false,
        deliveryStatus: 'awaiting-reply',
        locale,
      };

      const shouldFailReply =
        mode === 'reply-error' ||
        (mode === 'reply-error-once' && attemptCount === 1);

      const defaultDelay =
        mode === 'slow-reply'
          ? 2400
          : prefersReducedMotion()
            ? 180
            : 650;
      const delayMs = options.delayMs ?? defaultDelay;

      const replyPromise = new Promise<ConversationMessage>(
        (resolve, reject) => {
          window.setTimeout(() => {
            if (shouldFailReply) {
              reject(new Error('Mock reply delivery failure'));
              return;
            }

            resolve({
              id: generateId('worker-demo'),
              sender: 'support-worker',
              text: selectSimulatedReply(text, locale, promptId),
              timestamp: formatTime(locale),
              isSimulated: true,
              locale,
            });
          }, delayMs);
        },
      );

      return { outgoing, replyPromise };
    },
  };
}

/**
 * Resolves a mock relay adapter from a preview URL query parameter (`?relay=`).
 * Defaults to the standard normal mock relay when no query parameter is set.
 */
export function resolveMockRelayFromSearch(search: string): SupportRelayAdapter {
  const relayParam = new URLSearchParams(search).get('relay');
  switch (relayParam) {
    case 'send-error':
      return createMockRelayService({ mode: 'send-error' });
    case 'send-error-once':
      return createMockRelayService({ mode: 'send-error-once' });
    case 'reply-error':
      return createMockRelayService({ mode: 'reply-error' });
    case 'reply-error-once':
      return createMockRelayService({ mode: 'reply-error-once' });
    case 'slow-reply':
      return createMockRelayService({ mode: 'slow-reply' });
    default:
      return mockRelayService;
  }
}

/**
 * Default in-memory mock relay adapter.
 * Teammates can replace this with a live API/WebSocket client implementing
 * `SupportRelayAdapter` without touching UI components.
 */
export const mockRelayService: SupportRelayAdapter = createMockRelayService({
  mode: 'normal',
});
