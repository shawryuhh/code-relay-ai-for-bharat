import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const RELAY_ENTRY = path.join(REPO_ROOT, 'server', 'relayServer.mjs');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function startRelay(envOverrides = {}) {
  const port = await getFreePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [RELAY_ENTRY], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      RELAY_PORT: String(port),
      RELAY_HOST: '127.0.0.1',
      ...envOverrides,
    },
    stdio: 'ignore',
  });

  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return { base, proc, stop: () => proc.kill() };
    } catch {
      // Wait for listen
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error(`Relay failed to start on port ${port}`);
}

function openSseRaw(base, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(`${base}${urlPath}`, { headers }, (res) => {
      resolve({ statusCode: res.statusCode, headers: res.headers, close: () => req.destroy() });
    });
    req.on('error', reject);
  });
}

test('local relay enforces explicit session open, isolation, dedup, malformed URL resilience, and stale-retry 410 after tombstone expiry', async () => {
  const relay = await startRelay({
    RELAY_PUBLIC_MODE: '0',
    RELAY_SERVE_STATIC: '0',
    RELAY_ENDED_TOMBSTONE_TTL_MS: '1000',
  });

  try {
    // Malformed percent-encoded URL must return 400 without crashing relay
    const malformed = await fetch(`${relay.base}/api/sessions/%E0%A4%A/messages`);
    assert.equal(malformed.status, 400);

    // Unopened session rejects POST with 410 (no silent creation on POST /messages)
    const unopened = await fetch(`${relay.base}/api/sessions/u-test-unopened/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'visitor', text: 'Fictional test', locale: 'en' }),
    });
    assert.equal(unopened.status, 410);

    // Explicit open for Session A and Session B
    const openA = await (await fetch(`${relay.base}/api/sessions/u-sess-alpha/open`, { method: 'POST' })).json();
    const openB = await (await fetch(`${relay.base}/api/sessions/u-sess-beta/open`, { method: 'POST' })).json();
    assert.equal(openA.ok, true);
    assert.equal(openB.ok, true);

    // Send message with clientMessageId and verify retry deduplication
    const msgPayload = {
      clientMessageId: 'dedup-1',
      sender: 'visitor',
      text: 'मुझे आपसे अकेले में बात करनी है।',
      locale: 'hi',
      sessionInstanceId: openA.instanceId,
      sessionGeneration: openA.generation,
    };
    const r1 = await fetch(`${relay.base}/api/sessions/u-sess-alpha/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msgPayload),
    });
    assert.equal(r1.status, 201);
    const body1 = await r1.json();
    assert.equal(body1.duplicate, false);
    assert.equal(body1.message.translation.text, 'I need to speak with you alone.');

    const r2 = await fetch(`${relay.base}/api/sessions/u-sess-alpha/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msgPayload),
    });
    assert.equal(r2.status, 200);
    assert.equal((await r2.json()).duplicate, true);

    // Cross-session isolation: Session B has 0 messages
    const bMsgs = await (await fetch(`${relay.base}/api/sessions/u-sess-beta/messages`)).json();
    assert.equal(bMsgs.messages.length, 0);

    // Clear & end Session A -> wait past 1s tombstone expiry -> stale retry still rejected with 410!
    const delA = await fetch(`${relay.base}/api/sessions/u-sess-alpha/messages`, { method: 'DELETE' });
    assert.equal(delA.status, 200);
    await new Promise((r) => setTimeout(r, 1150));

    const staleRetry = await fetch(`${relay.base}/api/sessions/u-sess-alpha/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...msgPayload, clientMessageId: 'stale-2' }),
    });
    assert.equal(staleRetry.status, 410);
  } finally {
    relay.stop();
  }
});

test('public mode enforces capability tokens, zero query tokens, HttpOnly Secure cookies, headers, payload bounds, and proxy-safe rate limits', async () => {
  const relay = await startRelay({
    NODE_ENV: 'production',
    RELAY_PUBLIC_MODE: '1',
    RELAY_SERVE_STATIC: '0',
    RELAY_TRUST_PROXY: 'render',
    TRANSLATION_PROVIDER: 'mymemory', // Must be ignored in PUBLIC_MODE
    RELAY_RATE_LIMIT_CREATE: '6',
    RELAY_GLOBAL_RATE_LIMIT_CREATE: '10',
  });

  try {
    const hResp = await fetch(`${relay.base}/api/health`);
    const health = await hResp.json();
    assert.equal(health.mode, 'public-demo');
    assert.equal(health.translation, 'phrasebook-only-enforced');
    assert.equal(hResp.headers.get('access-control-allow-origin'), null);
    assert.equal(hResp.headers.get('x-frame-options'), 'DENY');
    assert.equal(hResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(hResp.headers.get('referrer-policy'), 'no-referrer');
    assert.match(hResp.headers.get('strict-transport-security') || '', /max-age=/);

    // Cross-origin POST & predictable session codes rejected with 403
    assert.equal(
      (await fetch(`${relay.base}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
        body: '{}',
      })).status,
      403,
    );
    assert.equal((await fetch(`${relay.base}/api/sessions/desk-1/messages`)).status, 403);

    // Mint server capability session
    const sResp = await fetch(`${relay.base}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(sResp.status, 201);
    const s = await sResp.json();
    assert.match(s.sessionId, /^u-/);
    assert.ok(s.accessToken.length >= 20);

    // Query-string token rejected with 400 query_token_forbidden
    const qTok = await fetch(`${relay.base}/api/sessions/${s.sessionId}/events?token=${encodeURIComponent(s.accessToken)}`);
    assert.equal(qTok.status, 400);
    assert.equal((await qTok.json()).code, 'query_token_forbidden');

    // Wrong token rejected with 403
    assert.equal(
      (await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
        headers: { 'X-Session-Token': 'invalid-token' },
      })).status,
      403,
    );

    // POST /auth exchanges X-Session-Token for HttpOnly SameSite=Strict Secure cookie; SSE connects via cookie
    const authResp = await fetch(`${relay.base}/api/sessions/${s.sessionId}/auth`, {
      method: 'POST',
      headers: { 'X-Session-Token': s.accessToken, 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(authResp.status, 200);
    const setCookie = authResp.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Strict'));
    assert.ok(setCookie.includes('Secure'));
    assert.ok(setCookie.includes(`Path=/api/sessions/${encodeURIComponent(s.sessionId)}`));

    const sse = await openSseRaw(relay.base, `/api/sessions/${s.sessionId}/events`, {
      Cookie: setCookie.split(';')[0],
    });
    assert.equal(sse.statusCode, 200);
    sse.close();

    // Oversized body (413), over-length message (400), wrong Content-Type (415), invalid JSON (400)
    assert.equal(
      (await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': s.accessToken },
        body: JSON.stringify({ sender: 'visitor', text: 'x'.repeat(9000), locale: 'en' }),
      })).status,
      413,
    );
    assert.equal(
      (await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': s.accessToken },
        body: JSON.stringify({ sender: 'visitor', text: 'x'.repeat(1200), locale: 'en' }),
      })).status,
      400,
    );
    assert.equal(
      (await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', 'X-Session-Token': s.accessToken },
        body: 'hello',
      })).status,
      415,
    );
    assert.equal(
      (await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': s.accessToken },
        body: '{invalid',
      })).status,
      400,
    );

    // DELETE clears session and expires cookie
    const delResp = await fetch(`${relay.base}/api/sessions/${s.sessionId}/messages`, {
      method: 'DELETE',
      headers: { 'X-Session-Token': s.accessToken },
    });
    assert.equal(delResp.status, 200);
    assert.ok((delResp.headers.get('set-cookie') || '').includes('Max-Age=0'));

    // Rotating True-Client-IP must NOT bypass per-IP create limit (ignored!)
    let hitPerIp429 = false;
    for (let i = 0; i < 8; i += 1) {
      const r = await fetch(`${relay.base}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'True-Client-IP': `203.0.113.${i}` },
        body: '{}',
      });
      if (r.status === 429) {
        hitPerIp429 = true;
        assert.ok(r.headers.get('retry-after'), '429 response must include Retry-After');
        break;
      }
    }
    assert.equal(hitPerIp429, true, 'Rotating True-Client-IP must not bypass per-IP rate limit');
  } finally {
    relay.stop();
  }
});

test('isolated global rate limiter rejects a fresh IP with 429 once global quota is exhausted below every per-IP limit', async () => {
  // Fresh relay with per-IP limit = 3 and global limit = 5.
  // No single IP ever reaches its per-IP limit of 3; the 6th request comes from a brand-new IP.
  const relay = await startRelay({
    NODE_ENV: 'production',
    RELAY_PUBLIC_MODE: '1',
    RELAY_SERVE_STATIC: '0',
    RELAY_TRUST_PROXY: 'render',
    RELAY_RATE_LIMIT_CREATE: '3',
    RELAY_GLOBAL_RATE_LIMIT_CREATE: '5',
  });

  try {
    const allowedIps = [
      '198.51.100.1',
      '198.51.100.1', // 2nd from .1 (< per-IP cap 3)
      '198.51.100.2',
      '198.51.100.2', // 2nd from .2 (< per-IP cap 3)
      '198.51.100.3', // 1st from .3 (< per-IP cap 3; global count now = 5)
    ];

    for (const ip of allowedIps) {
      const r = await fetch(`${relay.base}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
        body: '{}',
      });
      assert.equal(r.status, 201, `Expected 201 before global limit reached for ${ip}, got ${r.status}`);
    }

    // 6th request from a brand-new IP (0 prior hits): can ONLY be rejected by the global limiter
    const blocked = await fetch(`${relay.base}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.4' },
      body: '{}',
    });
    assert.equal(blocked.status, 429, `Expected global 429 for brand-new IP, got ${blocked.status}`);
    assert.ok(blocked.headers.get('retry-after'), 'Global 429 must include Retry-After');
    assert.equal((await blocked.json()).code, 'rate_limited');
  } finally {
    relay.stop();
  }
});
