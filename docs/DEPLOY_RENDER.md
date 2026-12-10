# Deploying Project Unheard Core Prototype to Render Free ($0)

This guide deploys the **Core Application** (Visitor `/`, Support Worker Desk `/worker`, Camera Practice `/practice`, single-origin Node.js SSE relay, and offline Hindi/English phrasebook translation) on a single **Render Free ($0/month)** web service with **no database, no paid resources, and no external translation APIs**.

> **Scope note:** Real local CPU INCLUDE ISL sign recognition (`server/include_isl/`) requires >900 MB RAM and is intentionally **not** hosted on the 512 MB Render Free tier. In public demo mode (`VITE_PUBLIC_DEMO=true`), the Sign Camera screen clearly notes that INCLUDE inference is demonstrated in the recorded video while live browser hand-tracking preview, privacy consent, quick cards, manual typing, and two-way translated desk relay work live.

---

## 1. Architecture & Public Security Controls

In public mode (`RELAY_PUBLIC_MODE=1`, `RELAY_SERVE_STATIC=1`), `server/relayServer.mjs` serves both the static `dist/` bundle and `/api/*` on **one HTTPS origin**:

- **Server-minted pairing capabilities (zero query-string tokens):** Only `POST /api/sessions` can create sessions, minting a readable random `sessionId` (`u-xxxx-xxxx-xxxx`) paired with a 128-bit `accessToken` (`crypto.randomBytes(16)`). Arbitrary predictable codes (such as `desk-1`) or missing/wrong tokens are uniformly rejected with HTTP `403`.
  - Pairing links place the token in the **URL hash fragment** (`#token=...`) rather than the query string (`?token=...`). Fragments are never transmitted in HTTP requests (absent from Render/Cloudflare access logs) and never sent in `Referer` headers.
  - On page load, `extractAndScrubSessionToken()` moves the token into tab-scoped `sessionStorage` and immediately strips `#token=` from the address bar/history via `window.history.replaceState()`.
  - Before opening SSE, the client exchanges `X-Session-Token` via `POST /api/sessions/:id/auth` for a path-scoped `HttpOnly; SameSite=Strict; Secure` cookie (`Path=/api/sessions/<id>`), so `EventSource('/api/sessions/<id>/events')` carries **no token in the URL**. Any `/api/sessions/*` request containing `?token=` in public mode is explicitly rejected with HTTP `400 query_token_forbidden`.
- **Honest security scope & remaining token limitations:** Capability pairing links prevent predictable session creation and unauthorized guessing of active sessions, **but do not constitute production-grade staff authentication or RBAC**. A prominent English/Hindi banner asks users to enter **fictional information only**. Remaining capability-exposure boundaries:
  1. The copied pairing link is still a bearer secret in whichever channel is used to share it (clipboard, chat, screenshot).
  2. Before `main.tsx` executes `history.replaceState()`, `#token=` is briefly present in the initial tab URL (accessible to browser extensions or history-sync hooks that capture before script boot).
  3. The token stays in tab-scoped `sessionStorage` (until Clear & end or tab close) so reloads preserve the session.
  4. Third-party assets (`fonts.googleapis.com` / `fonts.gstatic.com`, and `cdn.jsdelivr.net` / `storage.googleapis.com` only after explicit camera consent) never receive `Referer` headers (`Referrer-Policy: no-referrer` + `<meta name="referrer" content="no-referrer">`), though enabling the camera executes pinned MediaPipe WASM from `cdn.jsdelivr.net` in the page origin (post-hackathon hardening: self-host MediaPipe assets).
- **Offline phrasebook enforced:** `RELAY_PUBLIC_MODE=1` hard-forces `TRANSLATION_PROVIDER=none` inside `server/translation.mjs` regardless of env/CLI flags.
- **Same-origin & security headers:** Cross-origin state-changing `POST`/`DELETE` requests are rejected (`403`), wildcard CORS is disabled, and all responses set `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Strict-Transport-Security`, and a strict `Content-Security-Policy` on HTML responses.
- **Trusted proxy & defense-in-depth rate limiting:** With `RELAY_TRUST_PROXY=render`, client IP extraction inspects proxy headers **only** when the direct TCP peer is a private/RFC1918/CGNAT proxy IP. It uses `CF-Connecting-IP` (overwritten by Cloudflare's edge on Render ingress) and falls back to right-indexed `X-Forwarded-For` (`chain[chain.length - RELAY_TRUST_PROXY_HOPS]`)—never leftmost `X-Forwarded-For`, and **intentionally does NOT trust `True-Client-IP`** (which Cloudflare only overwrites on Enterprise plans). In addition to per-IP sliding-window limits (`429`) and SSE caps (`6/IP`, `150` global), **IP-independent global aggregate rate limits** (`create: 40/min`, `connect: 80/min`, `write: 200/min`, `delete: 60/min`) enforce upper bounds even if an attacker rotates IPs or spoofs headers.
- **Request bounds & lifecycle:** `8 KB` max JSON body (`413`), `1,000`-char max message length (`400`), `10 s` body timeout (`408`), bounded sessions (`100`) & messages (`100`/session), 30-min idle expiry, and per-instance `instanceId` validation blocking stale retries (`410`).

---

## 2. Deploying on Render Free ($0) via Dashboard

1. Sign in to [Render](https://dashboard.render.com/) (Free account; no paid plan required).
2. Click **New +** -> **Web Service** (or **Blueprint** to auto-import `render.yaml`).
3. Connect GitHub repository `shawryuhh/code-relay-ai-for-bharat` and select the target branch (e.g., `main` after merging `feat/public-demo-deploy`, or `feat/public-demo-deploy` for staging).
4. If configuring manually (instead of Blueprint), use these exact settings:
   - **Runtime:** `Node`
   - **Instance Type:** **Free ($0/month)**
   - **Build Command:** `npm ci --include=dev && VITE_PUBLIC_DEMO=true npm run build` *(Note: `--include=dev` is required because `NODE_ENV=production` is set in Render env vars during builds and would otherwise skip `typescript` and `vite`.)*
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:**
     - `NODE_VERSION` = `22`
     - `NODE_ENV` = `production`
     - `VITE_PUBLIC_DEMO` = `true`
     - `RELAY_HOST` = `0.0.0.0`
     - `RELAY_SERVE_STATIC` = `1`
     - `RELAY_PUBLIC_MODE` = `1`
     - `RELAY_TRUST_PROXY` = `render`
     - `TRANSLATION_PROVIDER` = `none`
     - `RELAY_MAX_SESSIONS` = `100`
     - `RELAY_MAX_MESSAGES_PER_SESSION` = `100`
     - `RELAY_SESSION_IDLE_TTL_MS` = `1800000`
     - `RELAY_ENDED_TOMBSTONE_TTL_MS` = `900000`
5. Click **Create Web Service**. Wait ~1–2 minutes for the build and health check to turn green.

---

## 3. Verifying the Deployed Public URL

Once Render displays `https://<your-service>.onrender.com`:

1. Open `https://<your-service>.onrender.com/api/health` -> verify `{"ok":true,"mode":"public-demo","translation":"phrasebook-only-enforced",...}`.
2. Open `https://<your-service>.onrender.com/` -> verify the public hackathon demo banner appears, click **New random session** (mints a server capability link), then click **Copy desk link**.
3. Open the copied desk link in a second tab -> verify two-way Hindi <-> English phrasebook exchange (`मुझे आपसे अकेले में बात करनी है।` <-> `Of course. Can we talk in a separate room?`).
4. Open `https://<your-service>.onrender.com/?session=desk-1` -> verify unauthorized/predictable session rejection banner appears.
5. Open **Sign camera** -> verify explicit privacy consent gate and honest hosted-preview notice (no simulated AI claims).
6. Click **Clear & end conversation** -> verify confirmation, erasure on both tabs, and stopped camera tracks.

> **Render Free Tier Cold Start Note:** Free services spin down after ~15 minutes of inactivity. The first request after spin-down takes ~30–50 seconds to wake up and starts with fresh empty RAM (aligning with ephemeral session privacy).
