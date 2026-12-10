import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORKER_LOCALE,
  describeTranslationSetup,
  detectLocale,
  translateMessage,
} from './translation.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const PUBLIC_MODE =
  process.env.RELAY_PUBLIC_MODE === '1' ||
  process.env.RELAY_PUBLIC_MODE === 'true';
const SERVE_STATIC =
  PUBLIC_MODE ||
  process.env.RELAY_SERVE_STATIC === '1' ||
  process.env.RELAY_SERVE_STATIC === 'true';
const HOST = process.env.RELAY_HOST || (PUBLIC_MODE ? '0.0.0.0' : '127.0.0.1');
const PORT = Number(process.env.PORT || process.env.RELAY_PORT || 8787);
const ALLOWED_ORIGIN = (process.env.RELAY_ALLOWED_ORIGIN || '').trim();
const TRUST_PROXY_MODE = (process.env.RELAY_TRUST_PROXY || '').trim().toLowerCase();
const TRUST_PROXY_HOPS = Math.max(1, Number(process.env.RELAY_TRUST_PROXY_HOPS || 2));

const MAX_SESSIONS = Math.max(2, Number(process.env.RELAY_MAX_SESSIONS || 100));
const MAX_MESSAGES_PER_SESSION = Math.max(
  10,
  Number(process.env.RELAY_MAX_MESSAGES_PER_SESSION || (PUBLIC_MODE ? 100 : 200)),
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

const MAX_JSON_BYTES = Math.max(
  1024,
  Number(process.env.RELAY_MAX_JSON_BYTES || (PUBLIC_MODE ? 8 * 1024 : 16 * 1024)),
);
const MAX_MESSAGE_LENGTH = Math.max(
  100,
  Number(process.env.RELAY_MAX_MESSAGE_LENGTH || 1000),
);
const REQUEST_BODY_TIMEOUT_MS = Math.max(
  1000,
  Number(process.env.RELAY_REQUEST_TIMEOUT_MS || 10_000),
);

// Rate limiting & SSE connection caps
const RATE_WINDOW_MS = Math.max(
  1000,
  Number(process.env.RELAY_RATE_WINDOW_MS || 60_000),
);
const RATE_LIMIT_CREATE = Math.max(
  1,
  Number(process.env.RELAY_RATE_LIMIT_CREATE || 12),
);
const RATE_LIMIT_CONNECT = Math.max(
  1,
  Number(process.env.RELAY_RATE_LIMIT_CONNECT || 24),
);
const RATE_LIMIT_WRITE = Math.max(
  1,
  Number(process.env.RELAY_RATE_LIMIT_WRITE || 40),
);
const RATE_LIMIT_DELETE = Math.max(
  1,
  Number(process.env.RELAY_RATE_LIMIT_DELETE || 20),
);
// Defense-in-depth global (IP-independent) aggregate rate limits
const GLOBAL_RATE_LIMIT_CREATE = Math.max(
  RATE_LIMIT_CREATE,
  Number(process.env.RELAY_GLOBAL_RATE_LIMIT_CREATE || 40),
);
const GLOBAL_RATE_LIMIT_CONNECT = Math.max(
  RATE_LIMIT_CONNECT,
  Number(process.env.RELAY_GLOBAL_RATE_LIMIT_CONNECT || 80),
);
const GLOBAL_RATE_LIMIT_WRITE = Math.max(
  RATE_LIMIT_WRITE,
  Number(process.env.RELAY_GLOBAL_RATE_LIMIT_WRITE || 200),
);
const GLOBAL_RATE_LIMIT_DELETE = Math.max(
  RATE_LIMIT_DELETE,
  Number(process.env.RELAY_GLOBAL_RATE_LIMIT_DELETE || 60),
);
const MAX_SSE_PER_IP = Math.max(
  1,
  Number(process.env.RELAY_MAX_SSE_PER_IP || 6),
);
const MAX_SSE_GLOBAL = Math.max(
  2,
  Number(process.env.RELAY_MAX_SSE_GLOBAL || 150),
);

const SESSION_CODE_ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789';
const SPA_ROUTES = new Set(['/', '/worker', '/practice']);
const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const PUBLIC_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/**
 * In-memory session store (volatile RAM only; nothing written to disk):
 * sessionId -> {
 *   id: string,
 *   accessToken: string | null,   // server-minted 128-bit capability token (required in PUBLIC_MODE)
 *   instanceId: string,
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
/** Ended session tombstones: sessionId -> { endedAt, accessToken } */
const endedSessions = new Map();
/** Sliding-window rate-limit buckets: `${bucket}:${ip}` -> number[] timestamps */
const rateBuckets = new Map();
/** Active SSE connections per client IP */
const activeSseByIp = new Map();
let totalActiveSse = 0;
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

function generateSessionId() {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += SESSION_CODE_ALPHABET[bytes[i] % SESSION_CODE_ALPHABET.length];
  }
  return `u-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function generateCapabilityToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function timingSafeTokenEqual(expected, presented) {
  if (typeof expected !== 'string' || typeof presented !== 'string') return false;
  if (!expected || !presented) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(presented, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sessionCookieName(sessionId) {
  return `unheard_sess_${sessionId.replace(/[^a-z0-9_]/g, '_')}`;
}

function parseCookies(headerValue) {
  const out = new Map();
  if (typeof headerValue !== 'string' || !headerValue) return out;
  for (const part of headerValue.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out.set(key, val);
  }
  return out;
}

function isSecureRequest(req) {
  if (req.socket?.encrypted) return true;
  if (TRUST_PROXY_MODE && isPrivateProxyIp(req.socket?.remoteAddress)) {
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
      return true;
    }
  }
  return false;
}

function buildSessionCookieHeader(req, sessionId, token, maxAgeSec) {
  const name = sessionCookieName(sessionId);
  const pathScope = `/api/sessions/${encodeURIComponent(sessionId)}`;
  const parts = [
    `${name}=${token}`,
    'HttpOnly',
    'SameSite=Strict',
    `Path=${pathScope}`,
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/**
 * Extract capability token ONLY from HTTP header (`X-Session-Token`) or the
 * path-scoped HttpOnly cookie (`unheard_sess_<id>`). Never accepts `?token=` query
 * strings on API endpoints so capability secrets cannot leak into HTTP access logs.
 */
function extractPresentedToken(req, sessionId) {
  const headerToken = req.headers['x-session-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim().slice(0, 128);
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies.get(sessionCookieName(sessionId));
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim().slice(0, 128);
  }
  return '';
}

function isPrivateProxyIp(rawIp) {
  if (!rawIp) return false;
  const ip = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  if (ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) {
    return true;
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  if (parts[0] === 10 || parts[0] === 127) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT / Render internal
  return false;
}

/**
 * Determine client IP safely without trusting arbitrary client-spoofed proxy headers.
 * - Default (RELAY_TRUST_PROXY unset): always uses socket.remoteAddress.
 * - Render mode (RELAY_TRUST_PROXY=render): only inspects proxy headers when the direct
 *   TCP peer is a private/internal proxy IP. Prefers CF-Connecting-IP (overwritten by
 *   Cloudflare edge on all Cloudflare-fronted Render traffic; intentionally does NOT trust
 *   True-Client-IP, which is only overwritten on Cloudflare Enterprise plans), then falls
 *   back to right-indexed X-Forwarded-For hop—never leftmost X-Forwarded-For.
 */
function getClientIp(req) {
  const remote = req.socket?.remoteAddress || 'unknown';
  if (!TRUST_PROXY_MODE || TRUST_PROXY_MODE === '0' || TRUST_PROXY_MODE === 'false') {
    return remote;
  }
  if (!isPrivateProxyIp(remote)) {
    return remote;
  }
  if (TRUST_PROXY_MODE === 'render') {
    const cfIp =
      typeof req.headers['cf-connecting-ip'] === 'string'
        ? req.headers['cf-connecting-ip'].trim()
        : '';
    if (cfIp && net.isIP(cfIp)) {
      return cfIp;
    }
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const chain = xff
      .split(',')
      .map((item) => item.trim())
      .filter((item) => net.isIP(item) !== 0);
    if (chain.length > 0) {
      const idx = Math.max(0, chain.length - TRUST_PROXY_HOPS);
      return chain[idx];
    }
  }
  return remote;
}

function peekRateLimit(bucket, ip, limit, now) {
  const key = `${bucket}:${ip}`;
  const timestamps = rateBuckets.get(key);
  if (!timestamps) return { allowed: true, retryAfterSec: 0 };
  const cutoff = now - RATE_WINDOW_MS;
  while (timestamps.length > 0 && timestamps[0] <= cutoff) {
    timestamps.shift();
  }
  if (timestamps.length >= limit) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((timestamps[0] + RATE_WINDOW_MS - now) / 1000),
    );
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordRateHit(bucket, ip, now) {
  const key = `${bucket}:${ip}`;
  let timestamps = rateBuckets.get(key);
  if (!timestamps) {
    if (rateBuckets.size > 5000) {
      pruneRateBuckets(now);
    }
    timestamps = [];
    rateBuckets.set(key, timestamps);
  }
  timestamps.push(now);
}

function checkRateLimitWithGlobal(bucket, ip, perIpLimit, globalLimit) {
  const now = Date.now();
  const perIp = peekRateLimit(bucket, ip, perIpLimit, now);
  if (!perIp.allowed) return perIp;
  const globalCheck = peekRateLimit(`global:${bucket}`, 'all', globalLimit, now);
  if (!globalCheck.allowed) return globalCheck;
  recordRateHit(bucket, ip, now);
  recordRateHit(`global:${bucket}`, 'all', now);
  return { allowed: true, retryAfterSec: 0 };
}

function pruneRateBuckets(now = Date.now()) {
  const cutoff = now - RATE_WINDOW_MS;
  for (const [key, list] of rateBuckets.entries()) {
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }
    if (list.length === 0) {
      rateBuckets.delete(key);
    }
  }
}

function pruneExpiredSessions(now = Date.now()) {
  pruneRateBuckets(now);

  for (const [id, info] of endedSessions.entries()) {
    if (now - info.endedAt >= ENDED_TOMBSTONE_TTL_MS) {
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
  return false;
}

const sweepIntervalMs = Math.min(60_000, Math.max(500, Math.floor(IDLE_TTL_MS / 2)));
const sweepTimer = setInterval(() => pruneExpiredSessions(), sweepIntervalMs);
sweepTimer.unref?.();

function createMintedSession() {
  pruneExpiredSessions();
  if (!evictOldestIdleSessionIfFull()) {
    return 'FULL';
  }
  let sessionId = generateSessionId();
  for (let attempts = 0; attempts < 5 && (sessions.has(sessionId) || endedSessions.has(sessionId)); attempts += 1) {
    sessionId = generateSessionId();
  }
  const now = Date.now();
  const created = {
    id: sessionId,
    accessToken: generateCapabilityToken(),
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

/** Local non-public mode only: open or join a session by user-chosen code. */
function openOrJoinLocalSession(sessionId) {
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
    accessToken: null,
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
  endedSessions.set(sessionId, {
    endedAt: now,
    accessToken: existing?.accessToken ?? null,
  });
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

function getExpectedOrigin(req) {
  const host = req.headers.host;
  if (!host) return '';
  const protoHeader =
    TRUST_PROXY_MODE && isPrivateProxyIp(req.socket?.remoteAddress)
      ? req.headers['x-forwarded-proto']
      : undefined;
  const proto =
    typeof protoHeader === 'string' && protoHeader.split(',')[0].trim() === 'https'
      ? 'https'
      : 'http';
  return `${proto}://${host}`;
}

function isOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin navigations / non-browser clients without Origin
  if (!PUBLIC_MODE) return true;
  if (ALLOWED_ORIGIN && origin === ALLOWED_ORIGIN) return true;
  const expected = getExpectedOrigin(req);
  if (expected && origin === expected) return true;
  // Also accept matching host regardless of http/https behind TLS-terminating proxy
  try {
    const parsed = new URL(origin);
    if (req.headers.host && parsed.host === req.headers.host) return true;
  } catch {
    return false;
  }
  return false;
}

function buildSecurityHeaders(req, isHtml = false) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };

  if (PUBLIC_MODE) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    if (isHtml) {
      headers['Content-Security-Policy'] = PUBLIC_CSP;
    }
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGIN && origin === ALLOWED_ORIGIN) {
      headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
      headers.Vary = 'Origin';
    }
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Session-Token';
  }
  return headers;
}

function sendJson(req, res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...buildSecurityHeaders(req, false),
    ...extraHeaders,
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

class RequestError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function readJsonBody(req) {
  const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType && contentType !== 'application/json') {
    req.resume();
    return Promise.reject(
      new RequestError(415, 'unsupported_media_type', 'Expected Content-Type: application/json'),
    );
  }
  const declaredLen = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_JSON_BYTES) {
    req.resume();
    return Promise.reject(
      new RequestError(413, 'payload_too_large', `Request body exceeds ${MAX_JSON_BYTES} bytes`),
    );
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new RequestError(408, 'request_timeout', 'Request body timed out'));
      req.destroy();
    }, REQUEST_BODY_TIMEOUT_MS);

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BYTES) {
        chunks.length = 0;
        req.resume();
        finish(
          reject,
          new RequestError(413, 'payload_too_large', `Request body exceeds ${MAX_JSON_BYTES} bytes`),
        );
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        finish(resolve, raw ? JSON.parse(raw) : {});
      } catch {
        finish(reject, new RequestError(400, 'invalid_json', 'Invalid JSON body'));
      }
    });
    req.on('error', () => {
      finish(reject, new RequestError(400, 'request_error', 'Failed to read request body'));
    });
  });
}

function serveStaticFile(req, res, pathname) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', ...buildSecurityHeaders(req) });
    res.end('Bad Request');
    return;
  }
  if (cleanPath.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', ...buildSecurityHeaders(req) });
    res.end('Bad Request');
    return;
  }

  const normalizedRoute = cleanPath.replace(/\/+$/, '') || '/';
  const isSpaRoute = SPA_ROUTES.has(normalizedRoute);
  const relPath = isSpaRoute ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relPath);

  // Strict path traversal boundary check
  if (resolved !== DIST_DIR && !resolved.startsWith(DIST_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...buildSecurityHeaders(req) });
    res.end('Forbidden');
    return;
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...buildSecurityHeaders(req) });
    res.end('Not Found');
    return;
  }

  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...buildSecurityHeaders(req) });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const isHtml = ext === '.html';
  const cacheControl =
    !isHtml && cleanPath.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-store';

  res.writeHead(200, {
    'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    ...buildSecurityHeaders(req, isHtml),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(resolved);
  stream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(() => {
    // Do not log request bodies, session IDs, or capability tokens
    if (!res.headersSent) {
      sendJson(req, res, 500, { error: 'Internal relay error', code: 'internal_error' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
});

server.headersTimeout = 10_000;
server.keepAliveTimeout = 65_000;
server.requestTimeout = 0; // Individual body reads enforce REQUEST_BODY_TIMEOUT_MS; SSE stays open

async function handleRequest(req, res) {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;
  const clientIp = getClientIp(req);

  if (req.method === 'OPTIONS') {
    if (PUBLIC_MODE && !isOriginAllowed(req)) {
      sendJson(req, res, 403, { error: 'Origin not allowed', code: 'origin_not_allowed' });
      return;
    }
    res.writeHead(204, {
      ...buildSecurityHeaders(req, false),
      ...(PUBLIC_MODE && ALLOWED_ORIGIN
        ? {
            'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, X-Session-Token',
          }
        : {}),
    });
    res.end();
    return;
  }

  // Static frontend routes when single-origin static serving is enabled
  if (!pathname.startsWith('/api')) {
    if (SERVE_STATIC && (req.method === 'GET' || req.method === 'HEAD')) {
      serveStaticFile(req, res, pathname);
      return;
    }
    sendJson(req, res, 404, { error: 'Not found', code: 'not_found' });
    return;
  }

  // Strict same-origin check on state-changing API requests in public mode
  if (PUBLIC_MODE && (req.method === 'POST' || req.method === 'DELETE') && !isOriginAllowed(req)) {
    sendJson(req, res, 403, { error: 'Cross-origin request rejected', code: 'origin_not_allowed' });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    pruneExpiredSessions();
    sendJson(req, res, 200, {
      ok: true,
      mode: PUBLIC_MODE ? 'public-demo' : 'local',
      translation: PUBLIC_MODE ? 'phrasebook-only-enforced' : 'phrasebook-default',
      sessions: sessions.size,
      activeSse: totalActiveSse,
      endedTombstones: endedSessions.size,
      limits: {
        maxSessions: MAX_SESSIONS,
        maxMessagesPerSession: MAX_MESSAGES_PER_SESSION,
        idleTtlMs: IDLE_TTL_MS,
        maxJsonBytes: MAX_JSON_BYTES,
        maxMessageLength: MAX_MESSAGE_LENGTH,
      },
    });
    return;
  }

  // Server-minted session creation (mandatory creation path in PUBLIC_MODE; also works locally)
  if (req.method === 'POST' && pathname === '/api/sessions') {
    const rl = checkRateLimitWithGlobal(
      'create',
      clientIp,
      RATE_LIMIT_CREATE,
      GLOBAL_RATE_LIMIT_CREATE,
    );
    if (!rl.allowed) {
      sendJson(
        req,
        res,
        429,
        { error: 'Too many sessions created. Please wait a moment.', code: 'rate_limited' },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return;
    }

    const created = createMintedSession();
    if (created === 'FULL') {
      sendJson(req, res, 503, {
        error: 'Relay session capacity reached. Please try again shortly.',
        code: 'relay_capacity',
      });
      return;
    }

    const cookieMaxAge = Math.max(60, Math.ceil(IDLE_TTL_MS / 1000));
    sendJson(
      req,
      res,
      201,
      {
        ok: true,
        sessionId: created.id,
        accessToken: created.accessToken,
        instanceId: created.instanceId,
        generation: created.generation,
      },
      {
        'Set-Cookie': buildSessionCookieHeader(
          req,
          created.id,
          created.accessToken,
          cookieMaxAge,
        ),
      },
    );
    return;
  }

  const sessionMatch = pathname.match(
    /^\/api\/sessions\/([^/]+)\/(auth|open|messages|events|visitor-locale)$/,
  );

  if (!sessionMatch) {
    sendJson(req, res, 404, { error: 'Not found', code: 'not_found' });
    return;
  }

  const sessionId = normalizeSessionId(sessionMatch[1]);
  const resource = sessionMatch[2];
  const presentedToken = extractPresentedToken(req, sessionId);

  if (!sessionId) {
    sendJson(req, res, 400, { error: 'Valid session ID is required', code: 'invalid_session' });
    return;
  }

  // Reject query-string tokens on API routes in public mode to prevent URL log leakage
  if (PUBLIC_MODE && url.searchParams.has('token')) {
    sendJson(req, res, 400, {
      error: 'Capability tokens must be sent via X-Session-Token header or HttpOnly session cookie, not URL query strings.',
      code: 'query_token_forbidden',
    });
    return;
  }

  // In PUBLIC_MODE, authorize capability token BEFORE any session action (prevents enumeration & unauthorized access)
  if (PUBLIC_MODE) {
    pruneExpiredSessions();
    const activeCandidate = sessions.get(sessionId);
    const endedCandidate = endedSessions.get(sessionId);

    if (activeCandidate && !activeCandidate.ended) {
      if (!timingSafeTokenEqual(activeCandidate.accessToken, presentedToken)) {
        sendJson(req, res, 403, {
          error: 'Valid server-issued session pairing link is required.',
          code: 'unauthorized_session',
        });
        return;
      }
    } else if (endedCandidate) {
      if (!timingSafeTokenEqual(endedCandidate.accessToken, presentedToken)) {
        sendJson(req, res, 403, {
          error: 'Valid server-issued session pairing link is required.',
          code: 'unauthorized_session',
        });
        return;
      }
      if (req.method === 'DELETE' && resource === 'messages') {
        sendJson(
          req,
          res,
          200,
          { ok: true, sessionId, ended: true },
          { 'Set-Cookie': buildSessionCookieHeader(req, sessionId, '', 0) },
        );
        return;
      }
      if (req.method === 'GET' && resource === 'messages') {
        sendJson(req, res, 200, { sessionId, messages: [], ended: true, active: false });
        return;
      }
      sendJson(req, res, 410, {
        error: 'This conversation was cleared and ended. Start a new live session to continue.',
        code: 'session_ended',
      });
      return;
    } else {
      // Unknown, expired, evicted, or arbitrary predictable session ID (e.g. "desk-1"):
      // reject uniformly with 403 so arbitrary codes can never be created or enumerated.
      sendJson(req, res, 403, {
        error: 'Valid server-issued session pairing link is required.',
        code: 'unauthorized_session',
      });
      return;
    }
  }

  // Exchange X-Session-Token header for a path-scoped HttpOnly SSE cookie (zero tokens in URLs)
  if (req.method === 'POST' && resource === 'auth') {
    const rl = checkRateLimitWithGlobal(
      'connect',
      clientIp,
      RATE_LIMIT_CONNECT,
      GLOBAL_RATE_LIMIT_CONNECT,
    );
    if (!rl.allowed) {
      sendJson(
        req,
        res,
        429,
        { error: 'Too many connection attempts. Please wait a moment.', code: 'rate_limited' },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return;
    }
    const active = getActiveSession(sessionId);
    if (!active) {
      sendJson(req, res, 410, {
        error: 'This session is no longer active.',
        code: 'session_ended',
      });
      return;
    }
    const cookieMaxAge = Math.max(60, Math.ceil(IDLE_TTL_MS / 1000));
    const extra = active.accessToken
      ? {
          'Set-Cookie': buildSessionCookieHeader(
            req,
            sessionId,
            active.accessToken,
            cookieMaxAge,
          ),
        }
      : {};
    sendJson(
      req,
      res,
      200,
      {
        ok: true,
        sessionId: active.id,
        instanceId: active.instanceId,
        generation: active.generation,
      },
      extra,
    );
    return;
  }

  // Clear and end conversation immediately (erases messages, clears cookie & blocks stale writes)
  if (req.method === 'DELETE' && resource === 'messages') {
    const rl = checkRateLimitWithGlobal(
      'delete',
      clientIp,
      RATE_LIMIT_DELETE,
      GLOBAL_RATE_LIMIT_DELETE,
    );
    if (!rl.allowed) {
      sendJson(
        req,
        res,
        429,
        { error: 'Too many requests. Please wait a moment.', code: 'rate_limited' },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return;
    }
    endAndEraseSession(sessionId);
    sendJson(
      req,
      res,
      200,
      { ok: true, sessionId, ended: true },
      { 'Set-Cookie': buildSessionCookieHeader(req, sessionId, '', 0) },
    );
    return;
  }

  // Explicit session open/join or SSE subscribe
  if (
    (req.method === 'POST' && resource === 'open') ||
    (req.method === 'GET' && resource === 'events')
  ) {
    const rl = checkRateLimitWithGlobal(
      'connect',
      clientIp,
      RATE_LIMIT_CONNECT,
      GLOBAL_RATE_LIMIT_CONNECT,
    );
    if (!rl.allowed) {
      sendJson(
        req,
        res,
        429,
        { error: 'Too many connection attempts. Please wait a moment.', code: 'rate_limited' },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return;
    }

    const session = PUBLIC_MODE
      ? getActiveSession(sessionId)
      : openOrJoinLocalSession(sessionId);

    if (session === null) {
      sendJson(req, res, 410, {
        error: 'This conversation was cleared and ended. Start a new session to continue.',
        code: 'session_ended',
      });
      return;
    }
    if (session === 'FULL') {
      sendJson(req, res, 503, {
        error: 'Relay session capacity reached. Please try again shortly.',
        code: 'relay_capacity',
      });
      return;
    }

    if (req.method === 'POST' && resource === 'open') {
      sendJson(req, res, 200, {
        ok: true,
        sessionId: session.id,
        instanceId: session.instanceId,
        generation: session.generation,
      });
      return;
    }

    // Enforce global & per-IP SSE connection caps
    const currentIpSse = activeSseByIp.get(clientIp) || 0;
    if (totalActiveSse >= MAX_SSE_GLOBAL) {
      sendJson(req, res, 503, {
        error: 'Relay connection capacity reached. Please try again shortly.',
        code: 'relay_capacity',
      });
      return;
    }
    if (currentIpSse >= MAX_SSE_PER_IP) {
      sendJson(req, res, 429, {
        error: 'Too many open live connections from this network. Close unused tabs and try again.',
        code: 'too_many_connections',
      });
      return;
    }

    totalActiveSse += 1;
    activeSseByIp.set(clientIp, currentIpSse + 1);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...buildSecurityHeaders(req, false),
    });

    session.subscribers.add(res);
    session.lastActivityAt = Date.now();
    writeSseEvent(res, 'snapshot', {
      sessionId: session.id,
      instanceId: session.instanceId,
      generation: session.generation,
      messages: session.messages,
    });

    let cleaned = false;
    const cleanupSse = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(keepalive);
      session.subscribers.delete(res);
      session.lastActivityAt = Date.now();
      totalActiveSse = Math.max(0, totalActiveSse - 1);
      const nextCount = (activeSseByIp.get(clientIp) || 1) - 1;
      if (nextCount <= 0) activeSseByIp.delete(clientIp);
      else activeSseByIp.set(clientIp, nextCount);
    };

    const keepalive = setInterval(() => {
      if (session.ended) {
        cleanupSse();
        return;
      }
      try {
        session.lastActivityAt = Date.now();
        res.write(': keepalive\n\n');
      } catch {
        cleanupSse();
      }
    }, 15000);

    req.on('close', cleanupSse);
    res.on('close', cleanupSse);
    return;
  }

  // Non-creating session operations: NEVER silently recreate expired, evicted, or post-restart sessions
  const session = getActiveSession(sessionId);

  if (req.method === 'GET' && resource === 'messages') {
    if (!session) {
      sendJson(req, res, 200, {
        sessionId,
        messages: [],
        ended: true,
        active: false,
      });
      return;
    }
    session.lastActivityAt = Date.now();
    sendJson(req, res, 200, {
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
    sendJson(req, res, 410, {
      error: 'This session is no longer active. Start a new session to continue.',
      code: endedSessions.has(sessionId) ? 'session_ended' : 'session_not_active',
    });
    return;
  }

  // Rate limit write endpoints (both per-IP and global aggregate)
  if (req.method === 'POST' && (resource === 'messages' || resource === 'visitor-locale')) {
    const rl = checkRateLimitWithGlobal(
      'write',
      clientIp,
      RATE_LIMIT_WRITE,
      GLOBAL_RATE_LIMIT_WRITE,
    );
    if (!rl.allowed) {
      sendJson(
        req,
        res,
        429,
        { error: 'Too many messages sent. Please wait a moment.', code: 'rate_limited' },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return;
    }
  }

  // Visitor tells the relay which language they are reading in
  if (req.method === 'POST' && resource === 'visitor-locale') {
    const reqInstanceId = session.instanceId;
    const reqGeneration = session.generation;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const status = err instanceof RequestError ? err.statusCode : 400;
      const code = err instanceof RequestError ? err.code : 'bad_request';
      sendJson(req, res, status, { error: err.message, code });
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
      sendJson(req, res, 410, {
        error: 'This conversation was cleared, expired, or replaced.',
        code: 'stale_session_instance',
      });
      return;
    }
    session.lastActivityAt = Date.now();
    session.visitorLocale = body.locale === 'hi' ? 'hi' : 'en';
    session.visitorLocaleExplicit = true;
    sendJson(req, res, 200, { ok: true, visitorLocale: session.visitorLocale });
    return;
  }

  // Store a confirmed visitor message or worker reply
  if (req.method === 'POST' && resource === 'messages') {
    const reqInstanceId = session.instanceId;
    const reqGeneration = session.generation;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const status = err instanceof RequestError ? err.statusCode : 400;
      const code = err instanceof RequestError ? err.code : 'bad_request';
      sendJson(req, res, status, { error: err.message, code });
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
      sendJson(req, res, 410, {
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
      sendJson(req, res, 400, {
        error: 'sender and non-empty text are required',
        code: 'invalid_message',
      });
      return;
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      sendJson(req, res, 400, {
        error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
        code: 'message_too_long',
      });
      return;
    }

    if (clientMessageId && session.seenClientMessageIds.has(clientMessageId)) {
      const existing = session.seenClientMessageIds.get(clientMessageId);
      sendJson(req, res, 200, {
        message: existing,
        duplicate: true,
        receiptAt: existing.receiptAt,
      });
      return;
    }

    const sourceLocale = detectLocale(text, locale);
    if (sender === 'visitor' && !session.visitorLocaleExplicit) {
      session.visitorLocale = sourceLocale;
    }
    const targetLocale =
      sender === 'visitor' ? WORKER_LOCALE : session.visitorLocale;
    const translation = await translateMessage(text, sourceLocale, targetLocale);

    if (
      endedSessions.has(sessionId) ||
      sessions.get(sessionId) !== session ||
      session.instanceId !== reqInstanceId ||
      session.generation !== reqGeneration
    ) {
      sendJson(req, res, 410, {
        error: 'This conversation was cleared and ended before this message was stored.',
        code: 'stale_session_instance',
      });
      return;
    }

    if (clientMessageId && session.seenClientMessageIds.has(clientMessageId)) {
      const existing = session.seenClientMessageIds.get(clientMessageId);
      sendJson(req, res, 200, {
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

    while (session.messages.length > MAX_MESSAGES_PER_SESSION) {
      const removed = session.messages.shift();
      if (removed?.clientMessageId) {
        session.seenClientMessageIds.delete(removed.clientMessageId);
      }
    }

    broadcast(session, 'message', { sessionId: session.id, message: stored });

    sendJson(req, res, 201, {
      message: stored,
      duplicate: false,
      receiptAt,
    });
    return;
  }

  sendJson(req, res, 405, { error: 'Method not allowed', code: 'method_not_allowed' });
}

server.listen(PORT, HOST, () => {
  console.log(
    `Project Unheard relay listening on http://${HOST}:${PORT} (mode=${PUBLIC_MODE ? 'public-demo' : 'local'}, static=${SERVE_STATIC})`,
  );
  console.log(`Translation: ${describeTranslationSetup()}`);
});
