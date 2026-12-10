import crypto from 'node:crypto';
import http from 'node:http';
import {
  WORKER_LOCALE,
  describeTranslationSetup,
  detectLocale,
  translateMessage,
} from './translation.mjs';

const HOST = process.env.RELAY_HOST || '127.0.0.1';
const PORT = Number(process.env.RELAY_PORT || 8787);
const MAX_SESSIONS = Math.max(2, Number(process.env.RELAY_MAX_SESSIONS || 100));
const MAX_MESSAGES_PER_SESSION = Math.max(
  10,
  Number(process.env.RELAY_MAX_MESSAGES_PER_SESSION || 200),
);
const IDLE_TTL_MS = Math.max(
  1000,
  Number(process.env.RELAY_SESSION_IDLE_TTL_MS || 30 * 60 * 1000),
);
const ENDED_TOMBSTONE_TTL_MS = Math.max(
  1000,
  Number(process.env.RELAY_ENDED_TOMBSTONE_TTL_MS || 15 * 60 * 1000),
);
const MAX_ENDED_TOMBSTONES = Math.max(
  2,
  Number(process.env.RELAY_MAX_ENDED_TOMBSTONES || Math.max(MAX_SESSIONS * 4, 400)),
);

/**
 * In-memory session store (volatile RAM only; nothing written to disk):
 * sessionId -> {
 *   id: string,
 *   generation: number,
 *   createdAt: number,
 *   lastActivityAt: number,
 *   ended: boolean,
 *   messages: RelayMessage[],
 *   seenClientMessageIds: Map<string, RelayMessage>,
 *   subscribers: Set<http.ServerResponse>,
 *   visitorLocale: 'en' | 'hi',
 *   visitorLocaleExplicit: boolean,
 * }
 */
const sessions = new Map();
/** Ended session tombstones: sessionId -> endedAt (blocks stale async ops from recreating ended sessions). */
const endedSessions = new Map();
let sequence = 0;

function normalizeSessionId(raw) {
  let decoded = '';
  try {
    decoded = decodeURIComponent(raw || '');
  } catch {
    return '';
  }
  return decoded
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
}

function pruneExpiredSessions(now = Date.now()) {
  for (const [id, endedAt] of endedSessions.entries()) {
    if (now - endedAt >= ENDED_TOMBSTONE_TTL_MS) {
      endedSessions.delete(id);
    }
  }
  while (endedSessions.size > MAX_ENDED_TOMBSTONES) {
    const oldestKey = endedSessions.keys().next().value;
    if (oldestKey === undefined) break;
    endedSessions.delete(oldestKey);
  }

  for (const [id, session] of sessions.entries()) {
    // Never expire an active session with live connected SSE subscribers
    if (session.subscribers.size > 0 && !session.ended) {
      session.lastActivityAt = now;
      continue;
    }
    if (now - session.lastActivityAt >= IDLE_TTL_MS) {
      session.messages = [];
      session.seenClientMessageIds.clear();
      sessions.delete(id);
    }
  }
}

function evictOldestIdleSessionIfFull() {
  if (sessions.size < MAX_SESSIONS) return true;
  pruneExpiredSessions();
  if (sessions.size < MAX_SESSIONS) return true;

  let oldestIdleId = null;
  let oldestActivity = Infinity;
  for (const [id, session] of sessions.entries()) {
    if (session.subscribers.size === 0 && session.lastActivityAt < oldestActivity) {
      oldestActivity = session.lastActivityAt;
      oldestIdleId = id;
    }
  }
  if (oldestIdleId) {
    const target = sessions.get(oldestIdleId);
    if (target) {
      target.messages = [];
      target.seenClientMessageIds.clear();
    }
    sessions.delete(oldestIdleId);
    return true;
  }
  // All sessions currently have active subscribers; do not evict an active conversation.
  return false;
}

const sweepIntervalMs = Math.min(60_000, Math.max(500, Math.floor(IDLE_TTL_MS / 2)));
const sweepTimer = setInterval(() => pruneExpiredSessions(), sweepIntervalMs);
sweepTimer.unref?.();

function openOrJoinSession(sessionId) {
  pruneExpiredSessions();
  if (endedSessions.has(sessionId)) {
    return null;
  }
  const existing = sessions.get(sessionId);
  if (existing) {
    existing.lastActivityAt = Date.now();
    return existing;
  }
  if (!evictOldestIdleSessionIfFull()) {
    return 'FULL';
  }
  const now = Date.now();
  const created = {
    id: sessionId,
    instanceId: crypto.randomBytes(12).toString('hex'),
    generation: 1,
    createdAt: now,
    lastActivityAt: now,
    ended: false,
    messages: [],
    seenClientMessageIds: new Map(),
    subscribers: new Set(),
    visitorLocale: 'en',
    visitorLocaleExplicit: false,
  };
  sessions.set(sessionId, created);
  return created;
}

function getActiveSession(sessionId) {
  pruneExpiredSessions();
  if (endedSessions.has(sessionId)) {
    return null;
  }
  const existing = sessions.get(sessionId);
  if (!existing || existing.ended) {
    return null;
  }
  return existing;
}

function endAndEraseSession(sessionId) {
  const now = Date.now();
  const existing = sessions.get(sessionId);
  endedSessions.set(sessionId, now);
  if (!existing) return;

  existing.ended = true;
  existing.generation += 1;
  existing.messages = [];
  existing.seenClientMessageIds.clear();
  broadcast(existing, 'reset', { sessionId: existing.id, ended: true });

  for (const subscriber of existing.subscribers) {
    try {
      subscriber.end();
    } catch {
      // Ignore already-closed subscriber sockets
    }
  }
  existing.subscribers.clear();
  sessions.delete(sessionId);
}

function formatTimestamp(locale) {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function writeSseEvent(res, eventName, data) {
  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(session, eventName, data) {
  for (const subscriber of session.subscribers) {
    try {
      writeSseEvent(subscriber, eventName, data);
    } catch {
      session.subscribers.delete(subscriber);
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > 64 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error('[relay] Unexpected request error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal relay error' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
});

async function handleRequest(req, res) {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    pruneExpiredSessions();
    sendJson(res, 200, {
      ok: true,
      sessions: sessions.size,
      endedTombstones: endedSessions.size,
      limits: {
        maxSessions: MAX_SESSIONS,
        maxMessagesPerSession: MAX_MESSAGES_PER_SESSION,
        idleTtlMs: IDLE_TTL_MS,
      },
    });
    return;
  }

  const sessionMatch = pathname.match(
    /^\/api\/sessions\/([^/]+)\/(open|messages|events|visitor-locale)$/,
  );

  if (!sessionMatch) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  const sessionId = normalizeSessionId(sessionMatch[1]);
  const resource = sessionMatch[2];

  if (!sessionId) {
    sendJson(res, 400, { error: 'Valid session ID is required' });
    return;
  }

  // Clear and end conversation immediately (idempotent, erases messages & blocks stale writes)
  if (req.method === 'DELETE' && resource === 'messages') {
    endAndEraseSession(sessionId);
    sendJson(res, 200, { ok: true, sessionId, ended: true });
    return;
  }

  // Explicit session creation / join endpoints (POST /open or live SSE GET /events)
  if (
    (req.method === 'POST' && resource === 'open') ||
    (req.method === 'GET' && resource === 'events')
  ) {
    const session = openOrJoinSession(sessionId);
    if (session === null) {
      sendJson(res, 410, {
        error: 'This conversation was cleared and ended. Start a new session to continue.',
        code: 'session_ended',
      });
      return;
    }
    if (session === 'FULL') {
      sendJson(res, 503, {
        error: 'Relay session capacity reached. Please try again shortly.',
        code: 'relay_capacity',
      });
      return;
    }

    if (req.method === 'POST' && resource === 'open') {
      sendJson(res, 200, {
        ok: true,
        sessionId: session.id,
        instanceId: session.instanceId,
        generation: session.generation,
      });
      return;
    }

    // SSE live subscription for a session
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });

    session.subscribers.add(res);
    session.lastActivityAt = Date.now();
    writeSseEvent(res, 'snapshot', {
      sessionId: session.id,
      instanceId: session.instanceId,
      generation: session.generation,
      messages: session.messages,
    });

    const keepalive = setInterval(() => {
      if (session.ended) {
        clearInterval(keepalive);
        session.subscribers.delete(res);
        return;
      }
      try {
        session.lastActivityAt = Date.now();
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        session.subscribers.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      session.subscribers.delete(res);
      session.lastActivityAt = Date.now();
    });
    return;
  }

  // Non-creating session operations: NEVER silently recreate expired, evicted, or post-restart sessions
  const session = getActiveSession(sessionId);

  // Fetch current in-memory conversation for a session (read-only; never creates)
  if (req.method === 'GET' && resource === 'messages') {
    if (!session) {
      sendJson(res, 200, {
        sessionId,
        messages: [],
        ended: true,
        active: false,
      });
      return;
    }
    session.lastActivityAt = Date.now();
    sendJson(res, 200, {
      sessionId: session.id,
      instanceId: session.instanceId,
      generation: session.generation,
      messages: session.messages,
      ended: false,
      active: true,
    });
    return;
  }

  if (!session) {
    sendJson(res, 410, {
      error: 'This session is no longer active. Start a new session to continue.',
      code: endedSessions.has(sessionId) ? 'session_ended' : 'session_not_active',
    });
    return;
  }

  // Visitor tells the relay which language they are reading in (never creates a session)
  if (req.method === 'POST' && resource === 'visitor-locale') {
    const reqInstanceId = session.instanceId;
    const reqGeneration = session.generation;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    if (
      (typeof body.sessionInstanceId === 'string' &&
        body.sessionInstanceId !== reqInstanceId) ||
      (typeof body.sessionGeneration === 'number' &&
        body.sessionGeneration !== reqGeneration) ||
      endedSessions.has(sessionId) ||
      sessions.get(sessionId) !== session ||
      session.instanceId !== reqInstanceId ||
      session.generation !== reqGeneration
    ) {
      sendJson(res, 410, {
        error: 'This conversation was cleared, expired, or replaced.',
        code: 'stale_session_instance',
      });
      return;
    }
    session.lastActivityAt = Date.now();
    session.visitorLocale = body.locale === 'hi' ? 'hi' : 'en';
    session.visitorLocaleExplicit = true;
    sendJson(res, 200, { ok: true, visitorLocale: session.visitorLocale });
    return;
  }

  // Store a confirmed visitor message or worker reply (never creates a session; validates instanceId & generation)
  if (req.method === 'POST' && resource === 'messages') {
    const reqInstanceId = session.instanceId;
    const reqGeneration = session.generation;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    if (
      (typeof body.sessionInstanceId === 'string' &&
        body.sessionInstanceId !== reqInstanceId) ||
      (typeof body.sessionGeneration === 'number' &&
        body.sessionGeneration !== reqGeneration) ||
      endedSessions.has(sessionId) ||
      sessions.get(sessionId) !== session ||
      session.instanceId !== reqInstanceId ||
      session.generation !== reqGeneration
    ) {
      sendJson(res, 410, {
        error: 'This conversation was cleared, expired, or replaced.',
        code: 'stale_session_instance',
      });
      return;
    }

    const sender =
      body.sender === 'visitor' || body.sender === 'support-worker'
        ? body.sender
        : null;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const locale = body.locale === 'hi' ? 'hi' : 'en';
    const clientMessageId =
      typeof body.clientMessageId === 'string' && body.clientMessageId.trim()
        ? body.clientMessageId.trim().slice(0, 80)
        : undefined;

    if (!sender || !text) {
      sendJson(res, 400, { error: 'sender and non-empty text are required' });
      return;
    }

    // Deduplicate retries of the exact same send
    if (clientMessageId && session.seenClientMessageIds.has(clientMessageId)) {
      const existing = session.seenClientMessageIds.get(clientMessageId);
      sendJson(res, 200, {
        message: existing,
        duplicate: true,
        receiptAt: existing.receiptAt,
      });
      return;
    }

    // Translate before storing. Visitor -> worker language; worker -> visitor language.
    // translateMessage never throws: on failure the original text is still delivered.
    const sourceLocale = detectLocale(text, locale);
    // Fallback only: the language chosen in the visitor's interface always wins
    if (sender === 'visitor' && !session.visitorLocaleExplicit) {
      session.visitorLocale = sourceLocale;
    }
    const targetLocale =
      sender === 'visitor' ? WORKER_LOCALE : session.visitorLocale;
    const translation = await translateMessage(text, sourceLocale, targetLocale);

    // Guard: if the session was cleared/ended/replaced while awaiting translation, drop this stale write
    if (
      endedSessions.has(sessionId) ||
      sessions.get(sessionId) !== session ||
      session.instanceId !== reqInstanceId ||
      session.generation !== reqGeneration
    ) {
      sendJson(res, 410, {
        error: 'This conversation was cleared and ended before this message was stored.',
        code: 'stale_session_instance',
      });
      return;
    }

    // A retry may have arrived while we were translating
    if (clientMessageId && session.seenClientMessageIds.has(clientMessageId)) {
      const existing = session.seenClientMessageIds.get(clientMessageId);
      sendJson(res, 200, {
        message: existing,
        duplicate: true,
        receiptAt: existing.receiptAt,
      });
      return;
    }

    sequence += 1;
    const receiptAt = new Date().toISOString();
    const stored = {
      id: `relay-${session.id}-${Date.now()}-${sequence}`,
      clientMessageId,
      sender,
      text,
      timestamp: formatTimestamp(locale),
      receiptAt,
      locale: sourceLocale,
      translation,
      source: typeof body.source === 'string' ? body.source : undefined,
      promptId: typeof body.promptId === 'string' ? body.promptId : undefined,
      isSimulated: false,
    };

    session.lastActivityAt = Date.now();
    session.messages.push(stored);
    if (clientMessageId) {
      session.seenClientMessageIds.set(clientMessageId, stored);
    }

    // Enforce bounded per-session message retention
    while (session.messages.length > MAX_MESSAGES_PER_SESSION) {
      const removed = session.messages.shift();
      if (removed?.clientMessageId) {
        session.seenClientMessageIds.delete(removed.clientMessageId);
      }
    }

    broadcast(session, 'message', { sessionId: session.id, message: stored });

    sendJson(res, 201, {
      message: stored,
      duplicate: false,
      receiptAt,
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

server.listen(PORT, HOST, () => {
  console.log(`Project Unheard live relay listening on http://${HOST}:${PORT}`);
  console.log(`Translation: ${describeTranslationSetup()}`);
});
