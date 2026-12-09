import http from 'node:http';
import {
  WORKER_LOCALE,
  describeTranslationSetup,
  detectLocale,
  translateMessage,
} from './translation.mjs';

const HOST = process.env.RELAY_HOST || '127.0.0.1';
const PORT = Number(process.env.RELAY_PORT || 8787);

/**
 * In-memory session store:
 * sessionId -> {
 *   id: string,
 *   messages: RelayMessage[],
 *   seenClientMessageIds: Map<string, RelayMessage>,
 *   subscribers: Set<http.ServerResponse>,
 *   visitorLocale: 'en' | 'hi',   // language worker replies are translated into
 * }
 */
const sessions = new Map();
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

function getOrCreateSession(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      id: sessionId,
      messages: [],
      seenClientMessageIds: new Map(),
      subscribers: new Set(),
      visitorLocale: 'en',
      visitorLocaleExplicit: false,
    });
  }
  return sessions.get(sessionId);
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
    sendJson(res, 200, { ok: true, sessions: sessions.size });
    return;
  }

  const sessionMatch = pathname.match(
    /^\/api\/sessions\/([^/]+)\/(messages|events|visitor-locale)$/,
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

  const session = getOrCreateSession(sessionId);

  // SSE live subscription for a session
  if (req.method === 'GET' && resource === 'events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });

    session.subscribers.add(res);
    writeSseEvent(res, 'snapshot', {
      sessionId: session.id,
      messages: session.messages,
    });

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        session.subscribers.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      session.subscribers.delete(res);
    });
    return;
  }

  // Fetch current in-memory conversation for a session
  if (req.method === 'GET' && resource === 'messages') {
    sendJson(res, 200, {
      sessionId: session.id,
      messages: session.messages,
    });
    return;
  }

  // Visitor tells the relay which language they are reading in
  if (req.method === 'POST' && resource === 'visitor-locale') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    session.visitorLocale = body.locale === 'hi' ? 'hi' : 'en';
    session.visitorLocaleExplicit = true;
    sendJson(res, 200, { ok: true, visitorLocale: session.visitorLocale });
    return;
  }

  // Store a confirmed visitor message or worker reply (idempotent by clientMessageId)
  if (req.method === 'POST' && resource === 'messages') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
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

    session.messages.push(stored);
    if (clientMessageId) {
      session.seenClientMessageIds.set(clientMessageId, stored);
    }

    broadcast(session, 'message', { sessionId: session.id, message: stored });

    sendJson(res, 201, {
      message: stored,
      duplicate: false,
      receiptAt,
    });
    return;
  }

  // Clear in-memory conversation for a session
  if (req.method === 'DELETE' && resource === 'messages') {
    session.messages = [];
    session.seenClientMessageIds.clear();
    broadcast(session, 'reset', { sessionId: session.id });
    sendJson(res, 200, { ok: true, sessionId: session.id });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

server.listen(PORT, HOST, () => {
  console.log(`Project Unheard live relay listening on http://${HOST}:${PORT}`);
  console.log(`Translation: ${describeTranslationSetup()}`);
});
