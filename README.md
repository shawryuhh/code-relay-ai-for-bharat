# Project Unheard

**Code Relay 5.0 — AI for Bharat | Governance & Public Services**

> **Live Public Prototype:** **[https://unheard-demo.onrender.com](https://unheard-demo.onrender.com)**
> **Demo Video:** [Watch Project Unheard on YouTube](https://youtu.be/KDHx3k6bdCA?si=EtTp9-z2BlH66C44)
> Deployed on Render Free (`$0`) from [`feat/public-demo-deploy`](https://github.com/shawryuhh/code-relay-ai-for-bharat/tree/feat/public-demo-deploy) (merged into `main` via [PR #2](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/2); live runtime verified across all 15 areas).

Project Unheard is a calm, accessible web communication prototype that helps Deaf and hard-of-hearing visitors communicate directly with frontline support workers at public service desks (such as citizen service centres, municipal offices, welfare counters, and clinics) without relying on an accompanying third party to speak on their behalf.

- **Local Experimental ISL Recognizer Docs:** [`server/include_isl/README.md`](server/include_isl/README.md)
- **Public Deployment Guide:** [`docs/DEPLOY_RENDER.md`](docs/DEPLOY_RENDER.md)
- **First-City Pilot, Cost Estimates & Scaling:** [`docs/PILOT_AND_SCALING.md`](docs/PILOT_AND_SCALING.md)

---

## Quick Demo for Judges

> **Cold-start note:** The live prototype runs on Render Free (`$0`) and spins down after ~15 minutes of inactivity. The first request after idle may take approximately **30–50 seconds** to wake up (starting with fresh empty RAM).

1. **Open the public prototype:** [https://unheard-demo.onrender.com](https://unheard-demo.onrender.com)
2. **Click `New random session`** in the footer to mint a private, in-memory paired session.
3. **Click `Copy desk link`** in the footer.
4. **Open the copied link in a second browser tab** (or on a second device) to open the paired **Support Worker Desk** (`/worker`).
5. **Exchange fictional messages only** using the visitor and worker interfaces:
   - Switch the Visitor tab to **हिन्दी**, type `मुझे आपसे अकेले में बात करनी है।`, review, and send → Worker desk shows `I need to speak with you alone.` alongside the original Hindi.
   - Reply `Of course. Can we talk in a separate room?` from the Worker desk → Visitor sees `ज़रूर। क्या हम किसी अलग कमरे में बात करें?` alongside the original English.
   - Send any unlisted phrase to verify offline phrasebook fallback (original text delivered intact with a clear translation-unavailable notice).
   - Open **Sign camera** to inspect explicit privacy consent, **client-side browser hand tracking** over HTTPS, and instant consent withdrawal.
   - Click **Clear & end conversation** on either screen to erase the session from both tabs and server RAM immediately.

*Scope note: The hosted prototype runs **on-device browser hand-landmark tracking only** (no sign-word classification). Actual 263-word **local INCLUDE ISL inference** runs locally with `VITE_INCLUDE_LOCAL=true` and is demonstrated in the recorded video.*

---

## 1. Problem Statement & Intended Users

When a Deaf or hard-of-hearing citizen visits a public service desk where staff do not know Indian Sign Language (ISL), sensitive requests—such as asking to speak privately without an accompanying family member or companion—often stall or lose privacy. Existing communication tools frequently depend on third-party cloud APIs, auto-send unreliable speech/sign predictions, or lack bilingual Hindi–English support.

Project Unheard is built for two primary users working across separate screens:
- **Deaf or hard-of-hearing visitors (`/`)**: Compose messages using visual quick-message cards, manual typing in English or Hindi, or an optional local sign-language camera, review and edit every draft, and explicitly press **Send**.
- **Frontline support workers (`/worker`)**: Receive confirmed messages in real time with offline Hindi–English translation alongside the visitor's original text, and reply immediately in plain language.

---

## 2. Working Features

- **Separate Visitor & Support Worker Interfaces**: Dedicated mobile-first visitor screen (`/`) with instant English/Hindi UI toggling and a paired support worker desk (`/worker`).
- **Real-Time Bidirectional SSE Relay**: Lightweight in-memory Node.js relay (`server/relayServer.mjs`) streaming messages over Server-Sent Events (SSE) with idempotent `clientMessageId` retry deduplication.
- **Experimental Local INCLUDE ISL Recognition (263 Isolated Words)**: Opt-in (`VITE_INCLUDE_LOCAL=true`), localhost-only Python recognizer (`server/include_isl/`) using MediaPipe landmarks and the pretrained AI4Bharat INCLUDE Transformer with multi-signal tracking, motion, and score-abstention gates.
- **Editable Suggestions & Mandatory Human Confirmation**: Every prompt card, typed message, or recognized sign opens an editable review screen (`Draft — not sent yet`). Nothing is ever sent automatically.
- **Offline-Default Hindi–English Phrasebook Translation**: `server/translation.mjs` defaults to `TRANSLATION_PROVIDER=none` (zero outbound network calls), detects Hindi vs. English from the typed script, translates in both directions, and always preserves the original message text alongside translations.
- **Visual Cards & Manual Text Fallbacks**: Quick-message cards (privacy, interpreter, slow written replies, form help, appointments, short break) and free-text typing remain available at all times—even without camera consent or when local recognition is offline.
- **Camera Practice Mode (`/practice`)**: Browser MediaPipe hand-tracking sandbox supporting local `practice-model.json` open-hand-vs-fist experiments with inline zero-hand detection feedback.
- **Privacy, Consent Withdrawal & Conversation Deletion**: Explicit English/Hindi privacy consent gate before camera activation, instant consent withdrawal that stops camera tracks, and confirmed **Clear & end conversation** controls on both screens that erase relay RAM, reset both tabs, and reject stale retries (`HTTP 410`).
- **Secure Session Pairing (Distinguished from Production Auth)**: Local sessions use cryptographically random `u-xxxx-xxxx-xxxx` codes (~60 bits entropy); public demo mode mints server-issued 128-bit pairing capabilities passed via `#token=` URL fragments (immediately scrubbed from the address bar) and exchanged for path-scoped `HttpOnly; SameSite=Strict; Secure` cookies. Pairing links prevent casual guessing and cross-session access, **but do not replace production staff authentication or RBAC**.

---

## 3. Public Prototype vs. Full Local Application

| Capability | Public Prototype (`https://unheard-demo.onrender.com`) | Full Local App (`VITE_INCLUDE_LOCAL=true`) |
| --- | --- | --- |
| Visitor (`/`), Worker (`/worker`), Practice (`/practice`) | Live over HTTPS (Render Free, `$0`) | Live on `http://127.0.0.1:4173` |
| Two-way SSE relay & offline Hindi–English phrasebook | Live (`RELAY_PUBLIC_MODE=1`, offline enforced) | Live (`TRANSLATION_PROVIDER=none` default) |
| Server-minted `#token=` + `HttpOnly` cookie pairing | Enabled (rejects predictable codes like `desk-1` with `403`) | Random `u-xxxx-xxxx-xxxx` session codes (or API-minted) |
| Browser MediaPipe hand-tracking preview & consent gate | Live over HTTPS (**browser hand-landmark tracking only**, no sign-word classification) | Live locally |
| Real INCLUDE 263-word Python inference | **Not hosted** (honestly labeled in UI; demonstrated in recorded video) | **Live locally** on `http://127.0.0.1:8791` |
| Simulated recognition presented as AI inference | **Never** (removed; honest hosted notice shown instead) | **Never** (real local model only) |

**Why Python INCLUDE recognition is not hosted on Render Free:** Running MediaPipe Holistic + NumPy/SciPy + the `196.3 MiB` `augs_transformer.pth` checkpoint requires `> 900 MB` RAM and `~6.5–10 s` of CPU time per clip, exceeding Render Free's `512 MB` RAM limit and shared CPU budget. Rather than faking AI inference or adding paid cloud infrastructure, the hosted prototype delivers the complete core communication, translation, privacy, and browser hand-tracking experience while keeping real INCLUDE inference reproducible locally.

### Hosted Security Controls & Branch Scope

- **Branch alignment:** `main` integrates the full core application, offline translation, privacy lifecycle controls, `/practice` mode, opt-in local INCLUDE recognizer ([PR #1](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/1)), and single-origin Render Free hardening ([PR #2](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/2), `render.yaml`, `docs/DEPLOY_RENDER.md`). `https://unheard-demo.onrender.com` runs live on Render Free from `feat/public-demo-deploy`.
- **Hosted session capability tokens:** In public mode, sessions can only be created via `POST /api/sessions`, which mints a random `u-xxxx-xxxx-xxxx` code paired with a 128-bit `accessToken`. Pairing links pass the token in the `#token=` URL fragment (never sent in HTTP requests or access logs), scrub it immediately from the address bar via `history.replaceState()`, and exchange `X-Session-Token` via `POST /api/sessions/:id/auth` for a path-scoped `HttpOnly; SameSite=Strict; Secure` cookie for SSE. Any `/api/sessions/*` request containing `?token=` is rejected with `400 query_token_forbidden`, and predictable/unauthorized codes (such as `desk-1`) are rejected with `403`.
- **HTTPS, security headers & trusted proxy limits:** Served over single-origin HTTPS with `Strict-Transport-Security`, HTML `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (+ `<meta name="referrer" content="no-referrer">`), `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Cross-Origin-Opener-Policy: same-origin`, no wildcard CORS, cross-origin `POST`/`DELETE` rejection (`403`), Render trusted-proxy extraction (`CF-Connecting-IP` + right-indexed `X-Forwarded-For`, ignoring client-spoofable `True-Client-IP`), and per-IP + IP-independent global rate limits.
- **Enforced offline phrasebook-only translation:** `RELAY_PUBLIC_MODE=1` hard-forces `TRANSLATION_PROVIDER=none` inside `server/translation.mjs` regardless of environment variables or CLI flags (`0` outbound translation calls).
- **Remaining hosted security limitations:** Pairing links are bearer capabilities (not production staff authentication or RBAC); the copied link exists in whichever clipboard/chat channel is used to share it and briefly in the initial tab URL before JS executes `history.replaceState()`; tokens stay in tab-scoped `sessionStorage` until Clear & end or tab close; UI fonts and camera-only MediaPipe WASM load from public CDNs; and volatile RAM clears on Render Free spin-down. Use **fictional information only**.

---

## 4. Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (Client-Side · React + TypeScript + Vite)"]
    V["Visitor Screen (/) & Practice (/practice)"]
    MP["MediaPipe HandLandmarker (On-Device Preview)"]
    R["Editable Review & Explicit Send"]
    W["Support Worker Desk (/worker)"]
    V --> MP
    V --> R
  end

  subgraph Relay["Relay Server (Node.js · Hosted on Render or Local 127.0.0.1:8787)"]
    API["HTTP API + SSE (/api/sessions/*)"]
    MEM["Volatile In-Memory Store (Bounded + Idle Expiry)"]
    TR["Offline Phrasebook Translator (EN <-> HI)"]
    API --> MEM
    API --> TR
  end

  subgraph LocalAI["Optional Local AI Service (127.0.0.1:8791 · Local Only)"]
    PY["Python 3.12 ThreadingHTTPServer"]
    PRE["OpenCV Validation + 960px Downscale + MediaPipe Pose/Hands"]
    INF["NumPy / SciPy INCLUDE Transformer (263 Words) + Multi-Signal Gates"]
    PY --> PRE --> INF
  end

  R -- "Confirmed POST (X-Session-Token)" --> API
  API -- "Live SSE Stream (HttpOnly Cookie)" --> V
  API -- "Live SSE Stream (HttpOnly Cookie)" --> W
  W -- "Confirmed Reply POST" --> API
  V -. "VITE_INCLUDE_LOCAL=true (Local Proxy /include-local)" .-> PY
  INF -. "Top-3 Editable Draft Suggestions or Abstention" .-> V
```

- **Browser layer (React 19, TypeScript 5.7, Vite 6):** Handles bilingual UI rendering, explicit consent gating, mandatory editable message review, and optional on-device MediaPipe hand-tracking overlays (`@mediapipe/tasks-vision`).
- **Relay layer (`server/relayServer.mjs`, `server/translation.mjs`):** Zero-database Node.js HTTP + SSE server storing active conversations only in volatile RAM. In public mode (`RELAY_PUBLIC_MODE=1`, `RELAY_SERVE_STATIC=1`), the same Node.js process serves the built `dist/` bundle and `/api/*` on a single HTTPS origin with strict same-origin checks, CSP/HSTS headers, `HttpOnly` cookie SSE auth, and per-IP + global rate limits.
- **Local-only AI layer (`server/include_isl/`):** Optional Python 3.12 service bound strictly to `127.0.0.1:8791`. Validates clip size/resolution/duration in `O(1)` memory before MediaPipe extraction, downscales to `960 px` max edge, runs pure NumPy/SciPy Transformer inference over the SHA-256-verified `augs_transformer.pth` checkpoint (parsed via a restricted `pickle.Unpickler` whitelist), applies multi-signal rejection gates, and deletes the temporary video in a `finally` block.

---

## 5. Quick Start

### Prerequisites
- **Core app:** Node.js `20+` LTS and `npm` (no Python or model weights required).
- **Full local INCLUDE mode (optional):** Python `3.12` (64-bit) in an isolated virtual environment, plus the official `augs_transformer.pth` checkpoint. On Windows, MediaPipe also requires the Microsoft Visual C++ 2015–2022 x64 Redistributable.

### A. Core Application Setup (Windows & macOS)

```bash
git clone https://github.com/shawryuhh/code-relay-ai-for-bharat.git
cd code-relay-ai-for-bharat
npm ci
npm run build
```

Start the relay and frontend preview in two terminals:

```bash
# Terminal 1 — In-memory relay (offline phrasebook-only by default)
npm run relay

# Terminal 2 — Frontend preview proxied to http://127.0.0.1:8787
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

**Windows one-command helper (checks prerequisites and ports without touching unrelated processes):**
```powershell
.\scripts\start-demo.ps1 -CheckOnly   # Verify environment only
.\scripts\start-demo.ps1              # Launch core relay + preview with a random session URL
```

Open `http://127.0.0.1:4173/` and click **New random session** → **Copy desk link** to pair a worker tab.

### B. Full INCLUDE-Enabled Local Setup

Full configuration, environment variables, and troubleshooting are documented in **[`server/include_isl/README.md`](server/include_isl/README.md)**.

#### 1. Download and verify the official checkpoint
- **Official URL:** `https://api.wandb.ai/files/abdur-ai4bharat/include-no-cnn/1nywb73r/augs_transformer.pth`
- **Expected size:** `205,805,173` bytes (`~196.3 MiB`)
- **Expected SHA-256:** `13fc65e0a4c15baff3285b533fc90299a44546f41b548531dfe7494a636b3215`

Verify before running (the server also enforces this SHA-256 on startup):

```powershell
# Windows PowerShell
(Get-FileHash -Algorithm SHA256 .\augs_transformer.pth).Hash.ToLower()
```

```bash
# macOS
shasum -a 256 ./augs_transformer.pth
```

Store `augs_transformer.pth` outside git tracking (or at `server/include_isl/augs_transformer.pth`, which is gitignored).

#### 2. Windows PowerShell setup & launch
```powershell
# Install Microsoft VC++ x64 Redistributable if MediaPipe reports missing DLLs
winget install --id Microsoft.VCRedist.2015+.x64 --exact

# Create isolated Python 3.12 virtual environment
py -3.12 -m venv .venv-include
.\.venv-include\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r server\include_isl\requirements.txt

# Launch all three services via safe helper script
.\scripts\start-demo.ps1 -EnableInclude `
  -PythonExe .\.venv-include\Scripts\python.exe `
  -CheckpointPath .\augs_transformer.pth
```

#### 3. macOS setup & launch
```bash
# Create isolated Python 3.12 virtual environment
python3.12 -m venv .venv-include
source .venv-include/bin/activate
python -m pip install --upgrade pip
pip install -r server/include_isl/requirements.txt

# Terminal 1 — Local INCLUDE recognizer (port 8791)
INCLUDE_CHECKPOINT=./augs_transformer.pth python server/include_isl/server.py

# Terminal 2 — Offline-default live relay (port 8787)
npm run relay

# Terminal 3 — Frontend built with VITE_INCLUDE_LOCAL=true (port 4173)
VITE_INCLUDE_LOCAL=true npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Verify readiness at `http://127.0.0.1:4173/api/health` and `http://127.0.0.1:4173/include-local/health`.

---

## 6. Demo & Failure Handling

### Verified Hindi–English Scripted Exchange
1. **Visitor (हिन्दी UI)** composes and confirms:
   `मुझे आपसे अकेले में बात करनी है।`
2. **Support Worker Desk** receives:
   - Translation (`Translated from Hindi · phrasebook`): **`I need to speak with you alone.`**
   - Preserved original: `Original (Hindi): मुझे आपसे अकेले में बात करनी है।`
3. **Support Worker** replies:
   `Of course. Can we talk in a separate room?`
4. **Visitor** receives:
   - Translation (`अनुवादित`): **`ज़रूर। क्या हम किसी अलग कमरे में बात करें?`**
   - Preserved original: `मूल संदेश: Of course. Can we talk in a separate room?`

### Verified INCLUDE Demo Clip (`MVI_9289.MOV` — `loud`)
Tested against the hardened local INCLUDE pipeline without altering thresholds:
- **Clip metadata:** `1920×1080`, `25 fps`, `55` frames (`2.20 s`), `12,174,960` bytes, SHA-256 `eca4bbca9bc5dce2d0ed16847eae7089d7b56d81ab94d3c1b2905f7c8e200086`.
- **Gate telemetry:** `43/55` (`78.2%`) joint pose+hand tracking coverage; body-normalized global motion `5.21`, finger motion `4.11`.
- **Top-3 raw softmax outputs:** `loud` (`0.9256`), `camera` (`0.0561`), `healthy` (`0.0076`), margin `0.8695`.
- **End-to-end result:** Accepted on `3/3` independent attempts (`8.46 s`, `9.97 s`, `12.37 s` wall time). Selecting `loud` populated the editable review screen (`autoSent: false`), allowing review/editing before confirmed delivery and worker reply.

### Verified Failure-Handling Drills
- **Insufficient-motion / frozen-frame rejection:** Stationary clips fail the motion gate, return `0` suggestions, show an accessible alert (*"Not enough hand movement was detected. Nothing was sent…"*), leave the worker thread untouched, and allow immediate fallback to visual cards or typing.
- **Service-offline fallback:** When `server.py` is stopped, the UI displays *"Local sign recognition service is offline. Start it on port 8791, or use Type a message / Choose a card"*, while typed messages and prompt cards continue delivering live.
- **Translation failure recovery:** Unlisted phrases or forced failures (`npm run relay:translation-fail`) still deliver the original text intact with distinct **"Received by desk"** (`डेस्क तक पहुँचा`) and **"Not translated"** notices—never misrepresenting translation failure as delivery failure.

### Application Screenshots *(Fictional Test Messages Only)*

| Visitor Screen (Live HTTPS · Hindi ↔ English & Offline Notice) | Support Worker Desk (Live HTTPS · Translation + Original) |
| :---: | :---: |
| ![Visitor screen showing fictional Hindi and English exchange with offline notice](docs/screenshots/visitor-hindi-exchange.png) | ![Support worker desk showing English translation, Hindi original, and reply](docs/screenshots/worker-desk-exchange.png) |

| Sign Camera Privacy & Consent Gate (Local INCLUDE Mode) | Confirmed Clear & End Conversation (Live HTTPS Worker Desk) |
| :---: | :---: |
| ![Sign camera screen requiring explicit privacy consent before camera start](docs/screenshots/camera-consent-local-include.png) | ![Worker desk showing conversation cleared and ended with disabled input](docs/screenshots/session-cleared-worker.png) |

---

## 7. Privacy & Limitations

### Data Lifecycle

| Data | Where Processed | Who Can See It | When Deleted |
| --- | --- | --- | --- |
| Live webcam frames (preview) | Visitor's browser only | Visitor only (never transmitted) | Immediately per frame; tracks stop on Stop camera, consent withdrawal, navigation, or Clear & end |
| Short sign video clip (`VITE_INCLUDE_LOCAL=true` only) | Localhost Python service (`127.0.0.1:8791`) | Local process only | Immediately in `finally` block after inference (success or failure); never persisted |
| Confirmed text messages | In-memory Node.js relay (`server/relayServer.mjs`) | Paired Visitor & Worker tabs for that session | Immediately on **Clear & end conversation**, after `30 min` disconnected idle expiry, or on server restart (zero disk/DB persistence) |
| External translation APIs | **Disabled by default** (`TRANSLATION_PROVIDER=none`, hard-enforced in public mode) | None | N/A (zero message text leaves the relay unless explicitly opted in locally) |

### Consent Withdrawal & Session Lifecycle Guarantees
- **Consent withdrawal during active inference:** Unchecking the camera consent box immediately stops webcam tracks, discards active browser recordings, and aborts the client HTTP request so stale suggestions can never appear. If local Python CPU inference has already started, backend processing may finish its current clip before deleting the temporary file—this behavior is explicitly disclosed in the UI privacy notice.
- **Session expiry & stale-message protection:** Active sessions with live SSE subscribers are kept alive; disconnected sessions expire after `30 min` (`RELAY_SESSION_IDLE_TTL_MS`). Sessions are bounded in memory (`100` max sessions, `100`–`200` messages/session). Explicit session creation and per-instance `sessionInstanceId` + `sessionGeneration` checks prevent stale `POST` retries from recreating ended, expired, evicted, or post-restart sessions (`HTTP 410`).

### Honest Technical Limitations
- **Closed-set isolated-word vocabulary:** INCLUDE recognizes **263 isolated English words only**—not continuous ISL grammar, facial expressions, or regional variants.
- **Uncalibrated scores & high-motion OOV false positives:** Returned values are raw Transformer softmax scores, not calibrated probabilities. Multi-signal gating rejects stationary and 0-hand clips, but vigorous non-signing hand movements (e.g., clapping) can still satisfy tracking, motion, and score gates and return an incorrect in-vocabulary word.
- **CPU latency:** Local CPU inference takes `~6.5–10 s` per clip (`INCLUDE_MAX_DIM=960`). Browser **Cancel** restores UI controls immediately while the single local Python worker finishes its active clip.
- **Limited offline translation vocabulary:** Offline phrasebook mode covers the core desk prompts, demo exchange, and common worker replies; unlisted sentences are delivered untranslated with clear notices. Non-demo Hindi phrasebook entries still await full fluent sign-off before clinical/production use.
- **Connectivity, CDN assets & offline scope:** After initial local setup and build, local core messaging and phrasebook translation can operate without internet connectivity (zero external translation calls). The hosted public prototype (`https://unheard-demo.onrender.com`) requires internet connectivity to reach Render. UI fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) and browser MediaPipe WASM/model files (`cdn.jsdelivr.net` / `storage.googleapis.com`, loaded only after explicit camera consent) depend on public CDNs (core text/card messaging works if CDNs are blocked). **Durable offline queueing / background synchronization after network drops is not implemented** and remains future scope.
- **No production authentication/RBAC:** Capability pairing links (`#token=`) isolate temporary demo sessions but are bearer links—anyone holding a copied link can access that session until cleared or expired. Public demo users must enter **fictional information only**.

---

## 8. Testing & Validation

All figures below come from verified runs against the actual codebase, official INCLUDE clips, and live Render deployment. Tuning-set numbers are kept strictly separate from independent held-out validation—**`95.2%` is not advertised as general recognition accuracy**.

### Local INCLUDE Evaluation (`INCLUDE_MAX_DIM=960`, Multi-Signal Gating)

| Dataset Split | Clips / Signs | Accepted (Coverage) | Accepted Top-1 Accuracy | Raw Un-Gated Top-1 | Median / Worst Latency |
| --- | --- | --- | --- | --- | --- |
| **Phase 2 tuning set** *(used to evaluate thresholds)* | 24 clips / 13 signs | 21 / 24 (`87.5%`) | 20 / 21 (`95.2%`) | 21 / 24 (`87.5%`, parity with `1080p`) | `7.52 s` / `10.13 s` *(down from `48.71 s` baseline)* |
| **Independent held-out validation** *(disjoint unseen signs)* | 10 clips / 10 signs | 5 / 10 (`50.0%`) | 4 / 5 (`80.0%`; `night → morning` error) | 6 / 10 (`60.0%`) | `6.76 s` / `9.59 s` |
| **Negative / stationary / OOV clips** | 10 clips | 1 / 10 accepted (`9/10` rejected) | N/A | `nonsign_clapping.webm` → `temple` (`0.8703`) | `> 6.76 s` invalid clip rejected in `0.043 s` |

### Automated Portable Regression Tests (`npm test`)
Run the zero-dependency Node.js regression suite locally (no Python, model checkpoint, or external network access required):

```bash
npm test
```

Covers [`tests/translation.test.mjs`](tests/translation.test.mjs) (offline phrasebook bidirectional matching, script detection, reverse aliases, `0` outbound `fetch()` calls, public-mode offline enforcement, forced failure) and [`tests/relay-security.test.mjs`](tests/relay-security.test.mjs) (explicit session open, retry deduplication, cross-session isolation, malformed URL `400`, stale retry `410` after tombstone expiry, public capability tokens, `400 query_token_forbidden`, `HttpOnly; SameSite=Strict; Secure` cookie SSE auth, payload/length/MIME limits, `True-Client-IP` spoofing rejection, and global aggregate `429` rate limiting).

### Application, Privacy & Live Deployment Verification
- **Production builds (`npm ci --include=dev` under `NODE_ENV=production`):** Passed across all three build flags (`VITE_PUBLIC_DEMO=true`, `VITE_INCLUDE_LOCAL=true`, and default core build).
- **Translation privacy spy:** Verified `0` outbound `fetch()` calls in default offline and `--translation-fail` modes.
- **Concurrency & lifecycle:** 4-way burst returned `[200, 200, 200, 503 service_busy]` while `/include-local/health` responded in `7.1–49.2 ms`; stale `POST` retries after tombstone expiry, eviction, and restart all returned `HTTP 410`.
- **Live Render HTTPS verification (`https://unheard-demo.onrender.com`):** Passed all 15 verification areas—`/`, `/worker`, `/practice`, `/api/health`, server-minted `#token=` pairing, zero tokens across `66` Chrome network requests, `HttpOnly; SameSite=Strict; Secure` cookie SSE auth, `400 query_token_forbidden`, `403` on predictable `desk-1` and cross-origin `POST`, Aanya's scripted Hindi–English exchange, unknown-phrase offline notice, HTTPS camera + MediaPipe HandLandmarker initialization & consent withdrawal, worker- and visitor-initiated Clear & end, desktop (`1280×900`) and mobile (`390×844`) zero-overflow checks, and `0` requests to `localhost` or external translation APIs.

---

## 9. AI for Bharat Design Pillars

| Pillar | Where It Applies & Why It Matters | Implemented Today | Planned Improvements |
| --- | --- | --- | --- |
| **Privacy & Consent** *(Compulsory)* | At camera entry and conversation close, where Deaf visitors may share sensitive personal requests at a public desk. | Explicit EN/HI camera consent gate with instant withdrawal; volatile RAM-only relay with confirmed Clear & end on both screens; `30 min` idle expiry; immediate temp-video deletion; zero external translation calls by default; zero tokens in URL query strings (`#token=` + `HttpOnly` cookies). | Staff login/RBAC, institutional audit logs, and self-hosted fonts/MediaPipe assets for air-gapped centres. |
| **Inclusive Access** | Throughout visitor intake (`/`) across literacy levels, language preferences, and input modalities. | Full English/Hindi interface toggle; visual quick-message cards with icons; manual text typing; optional sign camera; accessible `role="alert"` / `role="status"` announcements; zero-overflow mobile & desktop layouts. | Additional Indian regional languages, fluent community-reviewed phrasebooks, and continuous ISL / Deaf-led usability testing. |
| **Low-Bandwidth & Offline** | At public service desks with unreliable connectivity or restricted government networks. | Local core messaging, SSE relay, and Hindi–English phrasebook can operate without internet connectivity after setup (zero database or external translation APIs); lightweight static bundle (`~143 kB` gzipped JS); local INCLUDE runs on `127.0.0.1` without cloud GPUs. *(Hosted prototype requires internet connectivity; UI fonts and camera hand-tracking overlays reference public CDNs; durable offline sync is not yet implemented.)* | Self-hosted fonts & MediaPipe WASM/model bundles, PWA service-worker caching, and durable offline message queueing/synchronization for intermittent links. |
| **Auditability & Human Oversight** | Before any message reaches a support worker, preventing mistranslations or AI false positives from causing harm. | Mandatory editable review step (`Draft — not sent yet`); zero auto-sending; original text always visible alongside translations; distinct delivery vs. translation failure notices; multi-signal AI abstention when tracking, motion, or raw score is weak. | Optional user-consented session export / case handoff ticket with explicit redaction controls. |
| **Interoperability & Scale / Operations** | When integrating Unheard into existing desk workflows and operating safely across concurrent visitors. | Clean adapter interfaces (`SupportRelayAdapter`, `SignCameraAdapter`), standard HTTP/JSON + SSE endpoints, `/api/health` and `/include-local/health` probes, bounded session/message/SSE/concurrency limits, per-IP + global rate limiting, reproducible `render.yaml` & `scripts/start-demo.ps1`. | Horizontal pub/sub relay backing (e.g., Redis), queue/ticketing webhook integrations, and multi-desk staff routing. See **[`docs/PILOT_AND_SCALING.md`](docs/PILOT_AND_SCALING.md)** for our first-city pilot plan, cost estimates, and peak-day assumptions. |

---

## 10. Team Contributions, Acknowledgements & Licensing

### Team Contributions
- **Shaurya (`shawryuhh`)**: Visitor and Support Worker Desk UI, editable draft review flow, live SSE relay integration, reliability/privacy/security hardening, Render Free public deployment, and end-to-end verification.
- **Sakshi (`sakshi-thombre`)**: Browser webcam & MediaPipe hand-landmark tracking, `/practice` open-hand-vs-fist trainer and model workflow, and experimental local INCLUDE ISL integration (`server/include_isl/`).
- **Amulya (`Amulya Kancharla`)**: Offline-default Hindi–English phrasebook translation layer (`server/translation.mjs`), script-based language detection, and graceful translation-failure handling.
- **Aanya**: User research, Governance & Public Services problem framing, Hindi demo wording review, and hackathon submission documentation (maintained separately on `origin/docs/aanya-submission`).

### Acknowledgements & Licenses
- **AI4Bharat INCLUDE (`include-no-cnn`)**: Pretrained 263-word Transformer checkpoint, architecture reference, and label map — **MIT License** (preserved in [`server/include_isl/LICENSE`](server/include_isl/LICENSE)).
- **INCLUDE Dataset & Paper**: Advaith Sridhar, Rohith Gandhi Ganesan, Pratyush Kumar, and Mitesh Khapra, *"INCLUDE: A Large Scale Dataset for Indian Sign Language Recognition"*, ACM Multimedia 2020 (CC BY 4.0).
- **Open-Source Stack**: React, TypeScript, Vite, Node.js, Google MediaPipe (`@mediapipe/tasks-vision`, `mediapipe`), NumPy, SciPy, OpenCV, and JAX.
