# Project Unheard (`code-relay-ai-for-bharat`)

Mobile-first visitor communication web app for Deaf visitors at a support centre, built with React, TypeScript, and Vite.

## Implemented Visitor Flow (`feat/visitor-flow`)

1. **English / Hindi switching**: Instant interface toggle between English (`en`) and Hindi (`hi`).
2. **Direct opening choices**: Immediate top-level access to **Quick messages**, **Type a message**, and **Sign camera · Demo**, featuring the private-conversation and interpreter cards plus a compact **More messages** section.
3. **Editable review screen**: Single draft status (`Draft — not sent yet`), editable text field, and explicit **Send message** confirmation.
4. **In-memory message exchange**: Outgoing visitor messages alongside short, natural support-worker replies marked with a single **Demo reply** label.
5. **Sign camera demo**: Demonstrates an uncertain recognition state (*"We couldn’t recognize that sign. Nothing was sent."*) with direct fallback buttons for visual prompts and typing.

## Teammate Integration Points

- **Message relay (`src/types/communication.ts` -> `SupportRelayAdapter`)**: Replace `src/services/mockRelayService.ts` with a real staff-desk API or WebSocket client and pass it to `<App relayAdapter={...} />`.
- **Sign recognition camera (`src/types/communication.ts` -> `SignCameraAdapter`)**: Replace `src/services/mockSignCameraService.ts` with live ISL / MediaPipe inference and pass it to `<App cameraAdapter={...} />`.

## Local Development & Previewing States

```bash
npm install
npm run relay   # Starts the minimal in-memory live relay on http://127.0.0.1:8787
npm run dev     # Or npm run build && npm run preview (proxies /api to 127.0.0.1:8787)
```

### Live Two-Tab Session
With `npm run relay` and `npm run preview` (or `npm run dev`) running, open both tabs on the same session ID (e.g. `desk-1`):
- Visitor: `/?session=desk-1`
- Support Worker Desk: `/worker?session=desk-1`

### Standalone Mock Previews
Append `?relay=` to `/` (without `?session=`) to test mock send/reply failure states using `createMockRelayService`:

- Normal reply (default): `/`
- Immediate send failure (stays on Review with draft preserved): `/?relay=send-error`
- Immediate send failure once, then succeeds on retry: `/?relay=send-error-once`
- Failed reply after send starts (outgoing message stays visible, delivery unconfirmed): `/?relay=reply-error`
- First reply fails, second reply succeeds (for multi-message testing): `/?relay=reply-error-once`
- Slow reply (2.4s delay, for multi-message and session-reset testing): `/?relay=slow-reply`

## Translation (`feat/translation`)

The live relay translates every message before delivering it:

- **Visitor → worker:** the visitor's language (detected from the script typed, so Hindi typed in the English UI still works) → English.
- **Worker → visitor:** English → the visitor's current interface language.
- The **original text is always kept** and shown under the translation on both screens.

Translation order (`server/translation.mjs`):

1. **Phrasebook**: exact matches for the quick messages, the demo sentence `मुझे आपसे अकेले में बात करनी है।` and common worker replies. Works offline. *Hindi wording still needs a fluent reviewer.*
2. **Machine translation: off by default.** No message leaves the machine unless you opt in explicitly:
   - default: phrasebook only (offline). Anything else is delivered untranslated with a clear notice.
   - `npm run relay:external-translation` (or `TRANSLATION_PROVIDER=mymemory`): free MyMemory API. **Sends message text to a third party**, and it can mistranslate (e.g. "room four" became "four rooms ahead"). Not for real visitors.
   - `TRANSLATION_PROVIDER=google` + `GOOGLE_TRANSLATE_API_KEY`.
3. **Failure**: the message is still delivered with its original text, plus a clear notice on both screens. The visitor's own message shows **both** "Received by desk" and "Not translated. The desk received only your original message". Nothing is dropped or guessed.

Labels shown: phrasebook → "Translated"; machine → "Automatic translation · may not be exact".

### Demo the failure path

```bash
npm run relay:translation-fail   # every translation fails on purpose
```

### Test the main scenario

1. `npm run relay` and `npm run dev`
2. Visitor: `/?session=desk-1`, switch to हिन्दी, type `मुझे आपसे अकेले में बात करनी है।`, review, send
3. Worker: `/worker?session=desk-1` shows "I need to speak with you alone." plus the Hindi original
4. Worker replies `Would you like me to arrange a private conversation?` and the visitor sees it in Hindi

## Experimental Local INCLUDE ISL Recognition (`VITE_INCLUDE_LOCAL=true`)

An optional, localhost-only isolated-word ISL recognizer (AI4Bharat INCLUDE 263-word Transformer + MediaPipe) is available in [`server/include_isl/`](server/include_isl/README.md).

- **Opt-in feature flag:** Disabled by default. Build or run Vite with `VITE_INCLUDE_LOCAL=true` to enable the consolidated local camera recognition UI.
- **Explicit camera consent & withdrawal:** Visitors must check an English/Hindi privacy consent box before starting the camera, recording, or uploading a video clip; manual typing and visual prompt cards remain always available without consent. Unchecking consent immediately stops camera tracks and cancels browser requests (if a clip is already running locally, backend processing may finish before the temporary clip is deleted).
- **Human confirmation:** Video clips are processed strictly on `127.0.0.1` and deleted immediately after inference. Recognized words are shown only as editable draft suggestions and are never sent automatically.
- **Full setup, checkpoint SHA-256 verification, Windows VC++ prerequisite, configurable ports, limitations, and demo steps:** see [`server/include_isl/README.md`](server/include_isl/README.md).

## Privacy, Session Lifecycle & Limitations

- **Clear & end conversation (both screens):** Both Visitor and Support Worker screens include a confirmed **Clear & end conversation** action (`DELETE /api/sessions/:id/messages`) that erases messages from relay RAM, resets both screens, stops any active visitor camera, and blocks stale retries.
- **Bounded retention & idle expiry:** The in-memory relay caps concurrent sessions (`RELAY_MAX_SESSIONS`, default `100`) and messages per session (`RELAY_MAX_MESSAGES_PER_SESSION`, default `200`), automatically expires disconnected idle sessions (`RELAY_SESSION_IDLE_TTL_MS`, default 30 min) without deleting active SSE sessions, and prevents stale `POST` retries from silently recreating ended, expired, evicted, or post-restart sessions (via explicit session creation on `POST /open` or `GET /events` plus per-instance `sessionInstanceId` + `sessionGeneration` validation).
- **Random session codes (not full authentication):** Visitor, Worker, and `scripts/start-demo.ps1` generate cryptographically random session codes (`u-xxxx-xxxx-xxxx`, ~60 bits of entropy) with one-click link copying to reduce accidental collisions on a local desk. Random codes do **not** replace user/staff authentication, role-based access control, or HTTPS/TLS in production.
- **Offline defaults & remaining limits:** Translation defaults to offline phrasebook-only (`TRANSLATION_PROVIDER=none`, zero external calls). Browser font/MediaPipe hand-overlay assets still reference public CDNs (core messaging works without them), and full phrasebook entries outside the reviewed demo lines still await final fluent Hindi sign-off.

## Public Prototype Deployment (Render Free)

To host the core visitor/worker web app and hardened single-origin Node.js relay publicly on Render Free (`$0`, with `VITE_PUBLIC_DEMO=true` and `RELAY_PUBLIC_MODE=1`, keeping real local INCLUDE recognition in the recorded local demo), see [`docs/DEPLOY_RENDER.md`](docs/DEPLOY_RENDER.md) and [`render.yaml`](render.yaml).



