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
 * for local development. In public mode, sessions are minted server-side via POST /api/sessions
 * with an additional 128-bit capability token. Neither replaces full staff authentication.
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

const SESSION_TOKEN_STORAGE_PREFIX = 'unheard-cap:';

function readStoredToken(normalizedSessionId: string): string | null {
  try {
    const stored = window.sessionStorage.getItem(
      `${SESSION_TOKEN_STORAGE_PREFIX}${normalizedSessionId}`,
    );
    return stored && stored.trim() ? stored.trim().slice(0, 128) : null;
  } catch {
    return null;
  }
}

function writeStoredToken(normalizedSessionId: string, token: string): void {
  try {
    window.sessionStorage.setItem(
      `${SESSION_TOKEN_STORAGE_PREFIX}${normalizedSessionId}`,
      token,
    );
  } catch {
    // sessionStorage unavailable (e.g., strict private mode); fall back to in-memory map
  }
}

export function clearSessionToken(sessionId: string): void {
  const normalized = normalizeSessionId(sessionId);
  if (!normalized) return;
  sessionTokens.delete(normalized);
  try {
    window.sessionStorage.removeItem(`${SESSION_TOKEN_STORAGE_PREFIX}${normalized}`);
  } catch {
    // Ignore storage access errors
  }
}

export function getSessionTokenFromHash(hash: string): string | null {
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!cleaned) return null;
  const param = new URLSearchParams(cleaned).get('token');
  const trimmed = (param ?? '').trim().slice(0, 128);
  return trimmed || null;
}

export function getSessionTokenFromSearch(search: string): string | null {
  const param = new URLSearchParams(search).get('token');
  const trimmed = (param ?? '').trim().slice(0, 128);
  return trimmed || null;
}

/**
 * Extracts the pairing capability token from URL fragment (`#token=`), falling back to
 * tab-scoped `sessionStorage` (for page reloads) or legacy `?token=`, persists it in
 * `sessionStorage` + memory, and immediately scrubs the token from the browser URL bar
 * and active history entry via `history.replaceState`.
 */
export function extractAndScrubSessionToken(sessionId: string | null): string | null {
  if (!sessionId) return null;
  const normalized = normalizeSessionId(sessionId);
  if (!normalized) return null;

  const hashToken = getSessionTokenFromHash(window.location.hash);
  const queryToken = getSessionTokenFromSearch(window.location.search);
  const token = hashToken ?? queryToken ?? readStoredToken(normalized);

  if (token) {
    sessionTokens.set(normalized, token);
    writeStoredToken(normalized, token);
  }

  // Always scrub token from URL hash or legacy query string so it does not linger in history/UI
  if (hashToken || queryToken) {
    const cleanParams = new URLSearchParams(window.location.search);
    cleanParams.delete('token');
    const cleanQuery = cleanParams.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`;
    try {
      window.history.replaceState(null, '', cleanUrl);
    } catch {
      // Ignore history API restrictions
    }
  }

  return token;
}

export function buildSessionUrl(
  role: 'visitor' | 'worker',
  sessionId: string,
  accessToken?: string | null,
): string {
  const basePath = role === 'worker' ? '/worker' : '/';
  const params = new URLSearchParams();
  params.set('session', normalizeSessionId(sessionId));
  // Place capability token in URL fragment (#token=) rather than query string:
  // fragments are never transmitted over HTTP (absent from proxy/hosting access logs)
  // and never sent in Referer headers, and are scrubbed via history.replaceState on load.
  const fragment = accessToken
    ? `#token=${encodeURIComponent(accessToken)}`
    : '';
  return `${basePath}?${params.toString()}${fragment}`;
}

export async function createServerLiveSession(): Promise<{
  sessionId: string;
  accessToken: string;
  instanceId: string;
  generation: number;
}> {
  const response = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: '{}',
  });
  if (!response.ok) {
    throw new Error(`Session creation failed with HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    sessionId: string;
    accessToken: string;
    instanceId: string;
    generation: number;
  };
  const normalized = normalizeSessionId(data.sessionId);
  sessionTokens.set(normalized, data.accessToken);
  writeStoredToken(normalized, data.accessToken);
  sessionBindings.set(normalized, {
    instanceId: data.instanceId,
    generation: data.generation,
  });
  return data;
}

interface SessionBinding {
  instanceId: string;
  generation: number;
}

const sessionBindings = new Map<string, SessionBinding>();
const sessionTokens = new Map<string, string>();

function resolveToken(normalizedSessionId: string, explicitToken?: string | null): string | undefined {
  if (explicitToken && explicitToken.trim()) {
    const trimmed = explicitToken.trim();
    sessionTokens.set(normalizedSessionId, trimmed);
    return trimmed;
  }
  return sessionTokens.get(normalizedSessionId) ?? readStoredToken(normalizedSessionId) ?? undefined;
}

function buildAuthHeaders(token?: string): Record<string, string> {
  return token ? { 'X-Session-Token': token } : {};
}

export function subscribeToLiveSession(
  sessionId: string,
  handlers: LiveRelaySubscriptionHandlers,
  accessToken?: string | null,
): () => void {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const token = resolveToken(normalized, accessToken);
  handlers.onConnectionChange?.('connecting');

  let initialInstanceId: string | null = null;
  let closedByClient = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const openEventSource = () => {
    if (closedByClient) return;
    // Never pass capability token in the EventSource URL; authentication uses the
    // path-scoped HttpOnly cookie established by POST /api/sessions/:id/auth.
    const nextSource = new EventSource(`/api/sessions/${encoded}/events`);
    source = nextSource;

    nextSource.addEventListener('open', () => {
      if (closedByClient) return;
      handlers.onConnectionChange?.('connected');
    });

    nextSource.addEventListener('snapshot', (event) => {
      if (closedByClient) return;
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as {
          instanceId?: string;
          generation?: number;
          messages: ConversationMessage[];
        };
        if (payload.instanceId) {
          if (initialInstanceId && payload.instanceId !== initialInstanceId) {
            closedByClient = true;
            nextSource.close();
            clearSessionToken(normalized);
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

    nextSource.addEventListener('message', (event) => {
      if (closedByClient) return;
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

    nextSource.addEventListener('reset', (event) => {
      if (closedByClient) return;
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as {
          ended?: boolean;
        };
        if (payload?.ended) {
          closedByClient = true;
          nextSource.close();
        }
      } catch {
        // Ignore malformed payload
      }
      clearSessionToken(normalized);
      handlers.onReset?.();
    });

    nextSource.addEventListener('error', () => {
      if (closedByClient) return;
      handlers.onConnectionChange?.('reconnecting');

      // Probe session status once if stream fails before initial snapshot (e.g. HTTP 403/410)
      if (!initialInstanceId) {
        void fetch(`/api/sessions/${encoded}/messages`, {
          headers: buildAuthHeaders(token),
          credentials: 'same-origin',
        })
          .then(async (resp) => {
            if (closedByClient) return;
            if (resp.status === 403 || resp.status === 401) {
              closedByClient = true;
              nextSource.close();
              handlers.onUnauthorized?.();
              return;
            }
            if (resp.status === 410) {
              closedByClient = true;
              nextSource.close();
              clearSessionToken(normalized);
              handlers.onReset?.();
              return;
            }
            if (resp.ok) {
              const data = (await resp.json()) as { ended?: boolean };
              if (data.ended) {
                closedByClient = true;
                nextSource.close();
                clearSessionToken(normalized);
                handlers.onReset?.();
              }
            }
          })
          .catch(() => {
            // Transient network error; allow EventSource to keep retrying
          });
      }
    });
  };

  const establishCookieAndConnect = () => {
    if (closedByClient) return;
    if (!token) {
      openEventSource();
      return;
    }

    void fetch(`/api/sessions/${encoded}/auth`, {
      method: 'POST',
      headers: buildAuthHeaders(token),
      credentials: 'same-origin',
    })
      .then(async (resp) => {
        if (closedByClient) return;
        if (resp.status === 403 || resp.status === 401) {
          closedByClient = true;
          handlers.onUnauthorized?.();
          return;
        }
        if (resp.status === 410) {
          closedByClient = true;
          clearSessionToken(normalized);
          handlers.onReset?.();
          return;
        }
        if (!resp.ok) {
          handlers.onConnectionChange?.('reconnecting');
          retryTimer = setTimeout(establishCookieAndConnect, 2000);
          return;
        }
        try {
          const data = (await resp.json()) as {
            instanceId?: string;
            generation?: number;
          };
          if (data.instanceId) {
            sessionBindings.set(normalized, {
              instanceId: data.instanceId,
              generation: data.generation ?? 1,
            });
          }
        } catch {
          // Proceed to SSE snapshot even if JSON parse fails
        }
        openEventSource();
      })
      .catch(() => {
        if (closedByClient) return;
        handlers.onConnectionChange?.('reconnecting');
        retryTimer = setTimeout(establishCookieAndConnect, 2000);
      });
  };

  establishCookieAndConnect();

  return () => {
    closedByClient = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (source) {
      source.close();
      source = null;
    }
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
  accessToken?: string | null,
): Promise<{
  message: ConversationMessage;
  duplicate: boolean;
  receiptAt: string;
}> {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const token = resolveToken(normalized, accessToken);
  const binding = sessionBindings.get(normalized);
  const response = await fetch(`/api/sessions/${encoded}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(token),
    },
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
  accessToken?: string | null,
): Promise<void> {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const token = resolveToken(normalized, accessToken);
  const binding = sessionBindings.get(normalized);
  const response = await fetch(`/api/sessions/${encoded}/visitor-locale`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(token),
    },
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

export async function resetLiveSession(
  sessionId: string,
  accessToken?: string | null,
): Promise<void> {
  const normalized = normalizeSessionId(sessionId);
  const encoded = encodeURIComponent(normalized);
  const token = resolveToken(normalized, accessToken);
  const response = await fetch(`/api/sessions/${encoded}/messages`, {
    method: 'DELETE',
    headers: buildAuthHeaders(token),
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error(`Reset failed with HTTP ${response.status}`);
  }
  clearSessionToken(normalized);
}

function formatLocalTime(locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

/**
 * Live `SupportRelayAdapter` connected to the relay backend.
 * Treats server receipt (`receiptPromise`) and worker reply (delivered over SSE)
 * as separate events, sends a stable `clientMessageId` to prevent duplicates,
 * and attaches capability tokens + session instance IDs when present.
 */
export function createLiveRelayService(
  sessionId: string,
  accessToken?: string | null,
): SupportRelayAdapter {
  const normalized = normalizeSessionId(sessionId);
  const token = resolveToken(normalized, accessToken);

  return {
    mode: 'live',
    sessionId: normalized,
    accessToken: token,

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

      const receiptPromise = postLiveSessionMessage(
        normalized,
        {
          clientMessageId: idempotencyKey,
          sender: 'visitor',
          text: trimmed,
          locale,
          source,
          promptId,
        },
        token,
      ).then(({ message }) => ({
        ...message,
        deliveryStatus: 'received' as const,
      }));

      return {
        outgoing,
        receiptPromise,
      };
    },

    subscribe(handlers) {
      return subscribeToLiveSession(normalized, handlers, token);
    },

    resetSession() {
      return resetLiveSession(normalized, token);
    },
  };
}
