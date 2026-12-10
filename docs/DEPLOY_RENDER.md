# Deploying Project Unheard Core Prototype to Render Free ($0)

This guide deploys the **Core Application** (Visitor `/`, Support Worker Desk `/worker`, Camera Practice `/practice`, single-origin Node.js SSE relay, and offline Hindi/English phrasebook translation) on a single **Render Free ($0/month)** web service with **no database, no paid resources, and no external translation APIs**.

> **Scope note:** Real local CPU INCLUDE ISL sign recognition (`server/include_isl/`) requires >900 MB RAM and is intentionally **not** hosted on the 512 MB Render Free tier. In public demo mode (`VITE_PUBLIC_DEMO=true`), the Sign Camera screen clearly notes that INCLUDE inference is demonstrated in the recorded video while live browser hand-tracking preview, privacy consent, quick cards, manual typing, and two-way translated desk relay work live.

---

## 1. Architecture & Public Security Controls

In public mode (`RELAY_PUBLIC_MODE=1`, `RELAY_SERVE_STATIC=1`), `server/relayServer.mjs` serves both the static `dist/` bundle and `/api/*` on **one HTTPS origin**:

- **Server-minted pairing capabilities:** Only `POST /api/sessions` can create sessions, minting a readable random `sessionId` (`u-xxxx-xxxx-xxxx`) paired with a 128-bit `accessToken` (`crypto.randomBytes(16)`). Arbitrary predictable codes (such as `desk-1`) or missing/wrong tokens are uniformly rejected with HTTP `403`.
- **Honest security scope:** Capability pairing links prevent predictable session creation and unauthorized guessing of active sessions, **but do not constitute production-grade staff authentication or RBAC**. A prominent English/Hindi banner asks users to enter **fictional information only**.
- **Offline phrasebook enforced:** `RELAY_PUBLIC_MODE=1` hard-forces `TRANSLATION_PROVIDER=none` inside `server/translation.mjs` regardless of env/CLI flags.
- **Same-origin & security headers:** Cross-origin state-changing `POST`/`DELETE` requests are rejected (`403`), wildcard CORS is disabled, and all responses set `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Strict-Transport-Security`, and a strict `Content-Security-Policy` on HTML responses.
- **Trusted proxy & rate limiting:** With `RELAY_TRUST_PROXY=render`, client IP extraction only trusts edge headers (`True-Client-IP` / `CF-Connecting-IP`, else right-indexed `X-Forwarded-For` hop) when the TCP peer is a private/internal proxy IP. Per-IP sliding-window rate limits (`429`) and per-IP/global SSE connection caps (`6/IP`, `150` global) protect the single-process relay.
- **Request bounds & lifecycle:** `8 KB` max JSON body (`413`), `1,000`-char max message length (`400`), `10 s` body timeout (`408`), bounded sessions (`100`) & messages (`100`/session), 30-min idle expiry, and per-instance `instanceId` validation blocking stale retries (`410`).

---

## 2. Deploying on Render Free ($0) via Dashboard

1. Sign in to [Render](https://dashboard.render.com/) (Free account; no paid plan required).
2. Click **New +** -> **Web Service** (or **Blueprint** to auto-import `render.yaml`).
3. Connect GitHub repository `shawryuhh/code-relay-ai-for-bharat` and select the target branch (e.g., `main` after merging `feat/public-demo-deploy`, or `feat/public-demo-deploy` for staging).
4. If configuring manually (instead of Blueprint), use these exact settings:
   - **Runtime:** `Node`
   - **Instance Type:** **Free ($0/month)**
   - **Build Command:** `npm ci && VITE_PUBLIC_DEMO=true npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:**
     - `NODE_ENV` = `production`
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
