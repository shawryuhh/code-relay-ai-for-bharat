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

export function subscribeToLiveSession(
  sessionId: string,
  handlers: LiveRelaySubscriptionHandlers,
): () => void {
  const encoded = encodeURIComponent(sessionId);
  handlers.onConnectionChange?.('connecting');

  const source = new EventSource(`/api/sessions/${encoded}/events`);

  source.addEventListener('open', () => {
    handlers.onConnectionChange?.('connected');
  });

  source.addEventListener('snapshot', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        messages: ConversationMessage[];
      };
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

  source.addEventListener('reset', () => {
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
  const encoded = encodeURIComponent(sessionId);
  const response = await fetch(`/api/sessions/${encoded}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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
  const encoded = encodeURIComponent(sessionId);
  const response = await fetch(`/api/sessions/${encoded}/visitor-locale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locale }),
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
