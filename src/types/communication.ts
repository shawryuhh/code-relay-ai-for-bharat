export type Locale = 'en' | 'hi';

export type MessageSource = 'prompt' | 'typed' | 'camera-draft';

export type MessageDeliveryStatus =
  | 'awaiting-reply'
  | 'received'
  | 'replied'
  | 'reply-failed';

export type IllustrationId =
  | 'speak-alone'
  | 'interpreter'
  | 'write-reply'
  | 'form-help'
  | 'appointment'
  | 'need-moment';

export interface LocalizedText {
  en: string;
  hi: string;
}

export interface VisualPrompt {
  id: string;
  illustration: IllustrationId;
  accent: 'lavender' | 'mint' | 'indigo';
  category: LocalizedText;
  message: LocalizedText;
  shortHint: LocalizedText;
  simulatedReply: LocalizedText;
}

export interface DraftMessage {
  text: string;
  source: MessageSource;
  promptId?: string;
  /** Preserves original prompt text so visitors can reset edits if desired. */
  originalText?: string;
  /** Stable idempotency key so retrying the same send never duplicates on the server. */
  clientMessageId?: string;
}

/**
 * - phrasebook: exact match from the demo phrasebook (server/translation.mjs)
 * - machine: automatic translation, may be inaccurate
 * - failed: translation unavailable, only the original text exists
 * - not-needed: sender and reader use the same language
 */
export type TranslationStatus = 'phrasebook' | 'machine' | 'failed' | 'not-needed';

export interface MessageTranslation {
  status: TranslationStatus;
  sourceLocale: Locale;
  targetLocale: Locale;
  /** Translated text, present when status is phrasebook or machine. */
  text?: string;
  provider?: string;
  error?: string;
}

export interface ConversationMessage {
  id: string;
  clientMessageId?: string;
  sender: 'visitor' | 'support-worker';
  text: string;
  timestamp: string;
  receiptAt?: string;
  source?: MessageSource;
  promptId?: string;
  /** Clearly marks mock/demo replies so visitors always know when responses are simulated. */
  isSimulated?: boolean;
  /** Tracks per-message waiting/receipt/failure state for outgoing visitor messages. */
  deliveryStatus?: MessageDeliveryStatus;
  /** Language of `text` (the original, as written by the sender). */
  locale: Locale;
  /** Added by the live relay. `text` always stays the original. */
  translation?: MessageTranslation;
}

export interface SignRecognitionCandidate {
  promptId?: string;
  label: LocalizedText;
  confidence: number;
}

export interface SignRecognitionResult {
  status: 'uncertain' | 'confident';
  confidencePercent: number;
  tentativeText: LocalizedText;
  explanation: LocalizedText;
  candidates: SignRecognitionCandidate[];
  capturedAt: string;
}

export interface LiveRelaySubscriptionHandlers {
  onSnapshot: (messages: ConversationMessage[]) => void;
  onMessage: (message: ConversationMessage) => void;
  onReset?: () => void;
  onUnauthorized?: () => void;
  onConnectionChange?: (state: 'connecting' | 'connected' | 'reconnecting') => void;
}

/**
 * Contract for connecting a live support-centre desk / relay backend later.
 * Teammates can replace `mockRelayService` with a WebSocket/SSE or REST client
 * implementing this interface without touching UI components.
 */
export interface SupportRelayAdapter {
  mode?: 'mock' | 'live';
  sessionId?: string;
  accessToken?: string;
  sendVisitorMessage(params: {
    text: string;
    locale: Locale;
    source: MessageSource;
    promptId?: string;
    clientMessageId?: string;
  }): {
    outgoing: ConversationMessage;
    /** Separate server-receipt confirmation promise for live relay backends. */
    receiptPromise?: Promise<ConversationMessage>;
    /** Resolves when a support-worker reply arrives (used by mock adapters). */
    replyPromise?: Promise<ConversationMessage>;
  };
  /** Live event stream subscription when connected to a real backend session. */
  subscribe?(handlers: LiveRelaySubscriptionHandlers): () => void;
  /** Resets the remote in-memory session when the visitor starts fresh. */
  resetSession?(): Promise<void>;
}

/**
 * Contract for connecting a live ISL / sign-language vision model later.
 * Teammates can replace `mockSignCameraService` with MediaPipe / ONNX / backend
 * inference implementing this interface.
 */
export interface SignCameraAdapter {
  captureSignDemo(locale: Locale): Promise<SignRecognitionResult>;
}
