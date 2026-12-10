import type {
  ConversationMessage,
  LiveRelaySubscriptionHandlers,
  Locale,
  MessageSource,
  SupportRelayAdapter,
} from '../types/communication';

let clientSeq = 0;

export function createClientMessageId(prefix = 'msg'): string {
  clientSeq += 1;
  return `${prefix}-${Date.now()}-${clientSeq}-${Math.random().toString(36).slice(2, 7)}`;
}

const SESSION_CODE_ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789';

/**
 * Generates a cryptographically random 12-character base32 session code (~60 bits of entropy)
 * formatted for easy reading/sharing (e.g. "u-7k4m-9p2x-3q8n").
 * Note: random codes reduce accidental collisions and casual guessing on a local desk,
 * but do NOT replace full user/staff authentication or TLS in production deployments.
 */
export function generateSecureSessionCode(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let raw = '';
  for (let i = 0; i < bytes.length; i += 1) {
    raw += SESSION_CODE_ALPHABET[bytes[i] % SESSION_CODE_ALPHABET.length];
  }
  return `u-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeSessionId(raw: string | null | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
}

export function getSessionIdFromSearch(search: string): string | null {
  const param = new URLSearchParams(search).get('session');
  const normalized = normalizeSessionId(param);
  return normalized || null;
}

interface SessionBinding {
  instanceId: string;
  generation: number;
}

const sessionBindings = new Map<string, SessionBinding>();

export function subscribeToLiveSession(
  sessionId: string,
  handlers: LiveRelaySubscriptionHandlers,
): () => void {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  handlers.onConnectionChange?.('connecting');

  let initialInstanceId: string | null = null;
  const source = new EventSource(`/api/sessions/${encoded}/events`);

  source.addEventListener('open', () => {
    handlers.onConnectionChange?.('connected');
  });

  source.addEventListener('snapshot', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        instanceId?: string;
        generation?: number;
        messages: ConversationMessage[];
      };
      if (payload.instanceId) {
        if (initialInstanceId && payload.instanceId !== initialInstanceId) {
          // Relay restarted or evicted/replaced this session code; do not silently resume an ended conversation.
          source.close();
          handlers.onReset?.();
          return;
        }
        initialInstanceId = payload.instanceId;
        sessionBindings.set(normalized, {
          instanceId: payload.instanceId,
          generation: payload.generation ?? 1,
        });
      }
      handlers.onConnectionChange?.('connected');
      handlers.onSnapshot(payload.messages ?? []);
    } catch {
      // Ignore malformed SSE payload
    }
  });

  source.addEventListener('message', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        message: ConversationMessage;
      };
      if (payload.message) {
        handlers.onMessage(payload.message);
      }
    } catch {
      // Ignore malformed SSE payload
    }
  });

  source.addEventListener('reset', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        ended?: boolean;
      };
      if (payload?.ended) {
        source.close();
      }
    } catch {
      // Ignore malformed payload
    }
    handlers.onReset?.();
  });

  source.addEventListener('error', () => {
    handlers.onConnectionChange?.('reconnecting');
  });

  return () => {
    source.close();
  };
}

export async function postLiveSessionMessage(
  sessionId: string,
  payload: {
    clientMessageId: string;
    sender: 'visitor' | 'support-worker';
    text: string;
    locale: Locale;
    source?: MessageSource;
    promptId?: string;
  },
): Promise<{
  message: ConversationMessage;
  duplicate: boolean;
  receiptAt: string;
}> {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const binding = sessionBindings.get(normalized);
  const response = await fetch(`/api/sessions/${encoded}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      sessionInstanceId: binding?.instanceId,
      sessionGeneration: binding?.generation,
    }),
  });

  if (!response.ok) {
    throw new Error(`Relay request failed with HTTP ${response.status}`);
  }

  return (await response.json()) as {
    message: ConversationMessage;
    duplicate: boolean;
    receiptAt: string;
  };
}

/** Tells the relay which language the visitor reads, so worker replies are translated into it. */
export async function setLiveVisitorLocale(
  sessionId: string,
  locale: Locale,
): Promise<void> {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const binding = sessionBindings.get(normalized);
  const response = await fetch(`/api/sessions/${encoded}/visitor-locale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locale,
      sessionInstanceId: binding?.instanceId,
      sessionGeneration: binding?.generation,
    }),
  });
  if (!response.ok) {
    throw new Error(`Locale update failed with HTTP ${response.status}`);
  }
}

export async function resetLiveSession(sessionId: string): Promise<void> {
  const encoded = encodeURIComponent(sessionId);
  const response = await fetch(`/api/sessions/${encoded}/messages`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    throw new Error(`Reset failed with HTTP ${response.status}`);
  }
}

function formatLocalTime(locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

/**
 * Live `SupportRelayAdapter` connected to the minimal local relay backend.
 * Treats server receipt (`receiptPromise`) and worker reply (delivered over SSE)
 * as separate events, and sends a stable `clientMessageId` to prevent duplicates
 * when the same send is retried.
 */
export function createLiveRelayService(sessionId: string): SupportRelayAdapter {
  const normalized = normalizeSessionId(sessionId);

  return {
    mode: 'live',
    sessionId: normalized,

    sendVisitorMessage({
      text,
      locale,
      source,
      promptId,
      clientMessageId,
    }) {
      const idempotencyKey =
        clientMessageId ?? createClientMessageId('visitor');
      const trimmed = text.trim();

      const outgoing: ConversationMessage = {
        id: idempotencyKey,
        clientMessageId: idempotencyKey,
        sender: 'visitor',
        text: trimmed,
        timestamp: formatLocalTime(locale),
        source,
        promptId,
        isSimulated: false,
        deliveryStatus: 'awaiting-reply',
        locale,
      };

      const receiptPromise = postLiveSessionMessage(normalized, {
        clientMessageId: idempotencyKey,
        sender: 'visitor',
        text: trimmed,
        locale,
        source,
        promptId,
      }).then(({ message }) => ({
        ...message,
        deliveryStatus: 'received' as const,
      }));

      return {
        outgoing,
        receiptPromise,
      };
    },

    subscribe(handlers) {
      return subscribeToLiveSession(normalized, handlers);
    },

    resetSession() {
      return resetLiveSession(normalized);
    },
  };
}
