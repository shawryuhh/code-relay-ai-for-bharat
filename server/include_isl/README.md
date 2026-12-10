# Local INCLUDE ISL Recognizer (`server/include_isl`)

Experimental, localhost-only Indian Sign Language (ISL) isolated-word recognition service for Project Unheard.

> **Important scope & limitations**
> - This service runs an **experimental isolated-word recognizer** trained on the 263-word AI4Bharat INCLUDE vocabulary.
> - It does **not** translate full ISL grammar, continuous signing, or arbitrary out-of-vocabulary gestures.
> - Returned scores are **raw Transformer softmax outputs**, not calibrated confidence probabilities or accuracy percentages.
> - Every recognized suggestion requires **explicit human selection, editable review, and confirmation** before anything is sent to the support worker desk. Manual typing and visual prompt cards always remain available.

---

## 1. Prerequisites

### Python 3.12 (Isolated Virtual Environment)
The pinned `mediapipe==0.10.21` and `jax==0.4.38` stack requires **Python 3.12 (64-bit)**. Use a dedicated virtual environment outside git tracking (do **not** install into global Python or commit the venv).

### Windows Prerequisite: Microsoft Visual C++ Redistributable (x64)
On Windows, MediaPipe's native bindings (`_framework_bindings`) require the **Microsoft Visual C++ 2015–2022 Redistributable (x64)** (`MSVCP140.dll`, `VCRUNTIME140.dll`, `CONCRT140.dll`).

Install the official Microsoft-signed package if it is not already present:

```powershell
winget install --id Microsoft.VCRedist.2015+.x64 --exact
```

Do **not** download individual DLLs from third-party websites or copy files manually into `System32`.

---

## 2. Official Model Checkpoint & Verification

Download the official `augs_transformer.pth` checkpoint published by AI4Bharat's `include-no-cnn` project (Weights & Biases artifact):

- **Official URL:** `https://api.wandb.ai/files/abdur-ai4bharat/include-no-cnn/1nywb73r/augs_transformer.pth`
- **Expected size:** `205,805,173` bytes (~196.3 MiB)
- **Expected SHA-256:** `13fc65e0a4c15baff3285b533fc90299a44546f41b548531dfe7494a636b3215`

Verify the checksum before running the service:

**Windows PowerShell:**
```powershell
(Get-FileHash -Algorithm SHA256 .\augs_transformer.pth).Hash.ToLower()
# Must equal: 13fc65e0a4c15baff3285b533fc90299a44546f41b548531dfe7494a636b3215
```

**macOS:**
```bash
shasum -a 256 ./augs_transformer.pth
```

**Linux:**
```bash
sha256sum ./augs_transformer.pth
```

Store the checkpoint outside version control (or at `server/include_isl/augs_transformer.pth`, which is ignored by `.gitignore`) and point `INCLUDE_CHECKPOINT` to it. **Never commit `.pth` checkpoints, virtual environments, or visitor recordings to git.**

### Model Licensing & Attribution
- **Upstream repository:** [AI4Bharat / ISL (`include-no-cnn`)](https://github.com/AI4Bharat/ISL) — **MIT License**
- **Dataset & paper:** Advaith Sridhar, Rohith Gandhi Ganesan, Pratyush Kumar, and Mitesh Khapra, *"INCLUDE: A Large Scale Dataset for Indian Sign Language Recognition"*, ACM Multimedia 2020 (CC BY 4.0 dataset).
- The 263-class label map (`labels.json`) and Transformer architecture (`model.py`) mirror the upstream `include-no-cnn` implementation.

---

## 3. Environment Setup & Dependency Installation

**Windows PowerShell (Python 3.12):**
```powershell
py -3.12 -m venv .venv-include
.\.venv-include\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r server\include_isl\requirements.txt
```

**macOS / Linux (Python 3.12):**
```bash
python3.12 -m venv .venv-include
source .venv-include/bin/activate
python -m pip install --upgrade pip
pip install -r server/include_isl/requirements.txt
```

Quick import check:
```bash
python -c "import numpy, scipy, cv2, mediapipe, jax; print('OK')"
```

---

## 4. Starting the Services

Unheard uses three local processes when INCLUDE recognition is enabled:

| Service | Default Address | Purpose |
| --- | --- | --- |
| Local INCLUDE recognizer | `http://127.0.0.1:8791` | Local MediaPipe + INCLUDE Transformer inference |
| Unheard live relay | `http://127.0.0.1:8787` | In-memory session relay & offline phrasebook translation |
| Unheard frontend (Vite dev/preview) | `http://127.0.0.1:4173` (preview) / `5173` (dev) | Visitor (`/`), Worker (`/worker`), Practice (`/practice`) |

### Step A — Start the local Python recognition service
**PowerShell:**
```powershell
$env:INCLUDE_CHECKPOINT = "C:\path\to\augs_transformer.pth"
# Optional: $env:INCLUDE_PORT = "8791"
.\.venv-include\Scripts\python.exe server\include_isl\server.py
```

**macOS / Linux:**
```bash
INCLUDE_CHECKPOINT=/path/to/augs_transformer.pth python server/include_isl/server.py
```

Verify readiness:
```bash
curl http://127.0.0.1:8791/include-local/health
```
The endpoint returns HTTP `200` with `{ "ok": true, "ready": true, "model": "include-transformer-large", "vocabularySize": 263, "busy": false, ... }` and remains responsive even while a recognition job is running.

### Step B — Start the live relay (offline phrasebook-only by default)
```bash
npm run relay
# Optional custom port (PowerShell): $env:RELAY_PORT = "8790"; npm run relay
```

### Step C — Build or run the frontend with `VITE_INCLUDE_LOCAL=true`
**PowerShell (production preview):**
```powershell
$env:VITE_INCLUDE_LOCAL = "true"
# If using custom ports, set RELAY_PORT and/or INCLUDE_PORT before starting Vite:
# $env:RELAY_PORT = "8790"; $env:INCLUDE_PORT = "8791"
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

**macOS / Linux:**
```bash
VITE_INCLUDE_LOCAL=true npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Verify both proxied backends through the frontend:
- `GET http://127.0.0.1:4173/api/health`
- `GET http://127.0.0.1:4173/include-local/health`

To disable the experimental INCLUDE UI and restore the standard camera demo, unset `VITE_INCLUDE_LOCAL` (or set it to `false`) and rebuild.

### Optional Windows Helper Script (`scripts/start-demo.ps1`)
For Windows demos, a safe non-destructive helper script checks prerequisites, port availability, Python 3.12 imports, and the official checkpoint SHA-256 without installing system software or terminating unrelated processes:

```powershell
# Verify prerequisites only (no servers started)
.\scripts\start-demo.ps1 -CheckOnly

# Core mode (no Python or checkpoint required)
.\scripts\start-demo.ps1

# Combined mode with experimental local INCLUDE recognition
.\scripts\start-demo.ps1 -EnableInclude `
  -PythonExe .\.venv-include\Scripts\python.exe `
  -CheckpointPath C:\path\to\augs_transformer.pth
```

---

## 5. Configuration Reference

### Backend (`server/include_isl/server.py` & `recognize.py`)

| Environment Variable | Default | Description |
| --- | --- | --- |
| `INCLUDE_CHECKPOINT` | `server/include_isl/augs_transformer.pth` | Path to verified `augs_transformer.pth` weights |
| `INCLUDE_HOST` | `127.0.0.1` | Bind address (kept localhost-only by default) |
| `INCLUDE_PORT` | `8791` | HTTP listen port |
| `INCLUDE_MAX_CONCURRENT` | `1` | Maximum concurrent inference jobs |
| `INCLUDE_MAX_QUEUE` | `2` | Maximum queued inference requests before returning HTTP `503 service_busy` |
| `INCLUDE_SOCKET_TIMEOUT` | `30.0` | Per-connection socket read/write timeout (seconds) |
| `INCLUDE_MAX_DIM` | `960` | Aspect-preserving downscale cap (longest edge in pixels) before MediaPipe (`0` disables downscaling) |
| `INCLUDE_MIN_TRACKING_FRAMES` | `5` | Minimum frames with valid pose + >=1 valid hand together |
| `INCLUDE_MIN_TRACKING_RATIO` | `0.25` | Minimum ratio of jointly tracked frames (`pose + hand`) |
| `INCLUDE_MIN_GLOBAL_MOTION` | `0.15` | Minimum body-normalized hand movement energy (global gate) |
| `INCLUDE_MIN_FINGER_MOTION` | `0.25` | Minimum wrist-relative finger articulation energy (preserves small-movement signs) |
| `INCLUDE_MIN_SCORE` | `0.65` | Minimum raw top-1 softmax score before abstaining (`uncertain`) |
| `INCLUDE_MIN_MARGIN` | `0.0` | Optional additional `top1 - top2` margin requirement |

### Frontend & Vite Proxy

| Environment Variable | Default | Description |
| --- | --- | --- |
| `VITE_INCLUDE_LOCAL` | unset (`false`) | Set to `true` at build/dev time to enable the local INCLUDE UI |
| `VITE_INCLUDE_TIMEOUT_MS` | `35000` | Client request timeout in ms (clamped `5000`–`120000`) |
| `RELAY_PORT` | `8787` | Relay port proxied at `/api` by `vite.config.ts` |
| `INCLUDE_PORT` | `8791` | INCLUDE port proxied at `/include-local` by `vite.config.ts` |

---

## 6. Supported Video Formats & Limits

- **Supported containers/MIME types:** `video/webm`, `video/mp4`, `video/quicktime` (in-browser recording prefers `video/webm;codecs=vp8`, falling back to `video/webm` or `video/mp4` depending on browser `MediaRecorder` support).
- **Maximum payload size:** `20 MiB` (`20,971,520` bytes).
- **Maximum clip duration:** `6.76 seconds` (`169` frames sampled at `25 Hz`). Clips exceeding this duration are rejected during pre-validation before MediaPipe runs.
- **Maximum video resolution:** `1920 × 1080` (`2,073,600` pixels). Accepted clips are downscaled to at most `960 px` on the longest side (preserving aspect ratio and MediaPipe's `[0, 1]` landmark convention).
- **Privacy & temporary files:** Uploaded clips are processed strictly locally in an OS temporary directory and deleted immediately in a `finally` block on both success and error. Visitor recordings are never persisted.

---

## 7. Multi-Signal Rejection & Experimental Limitations

To reduce false positives on blank, stationary, or poorly tracked recordings, `recognize.py` applies three sequential gates before returning suggestions:

1. **Tracking coverage (`insufficient-tracking`):** Requires at least `INCLUDE_MIN_TRACKING_FRAMES` (default `5`) and `INCLUDE_MIN_TRACKING_RATIO` (default `25%`) of sampled frames to contain **both** a valid pose and at least one valid hand. Prevents isolated accidental hand detections from being interpolated across a whole clip.
2. **Motion analysis (`insufficient-motion`):** Computes body-scale-normalized hand motion (`global_motion`) and wrist-relative finger articulation (`finger_motion`). A clip passes if **either** exceeds its threshold, rejecting frozen frames while preserving legitimate signs with small wrist movement or finger-only articulation.
3. **Raw-score abstention (`uncertain`):** Abstains (returns `suggestions: []`) when the raw top-1 softmax score is below `INCLUDE_MIN_SCORE` (default `0.65`) or `top1 - top2 < INCLUDE_MIN_MARGIN`.

**Known limitations (do not overclaim):**
- Thresholds are heuristic and experimental; raw softmax scores are **not** calibrated confidence probabilities.
- **High-motion out-of-vocabulary gestures** (for example, clapping or vigorous non-signing hand movements) can still satisfy tracking, motion, and raw-score gates and produce a confident-looking wrong word from the 263-word vocabulary.
- Performance depends heavily on camera framing (upper body + both hands clearly visible), lighting, and similarity to the INCLUDE training signer distribution.
- Clicking **Cancel** in the browser aborts the HTTP request and restores the UI immediately, but the local Python thread may finish its current in-progress clip before freeing the inference slot.

---

## 8. Offline Translation Defaults, Consent & Session Privacy

Unheard is privacy-preserving by default:
- **Explicit camera consent & withdrawal:** Visitors must opt in via an English/Hindi consent notice before starting the camera, recording, or uploading clips; **Type my message** and **Choose a card** remain unblocked at all times. Unchecking consent stops camera tracks and cancels browser requests immediately; if local CPU inference has already started, backend processing may finish before the temporary clip is deleted in the `finally` block.
- **Local-only recognition:** Sign video clips are sent only to `127.0.0.1:8791` via Vite's local `/include-local` proxy and deleted immediately after processing—never persisted.
- **Offline phrasebook translation by default:** `server/translation.mjs` defaults to `TRANSLATION_PROVIDER=none` (phrasebook-only). **No visitor message text is sent to MyMemory, Google, or any external service unless explicitly opted in** (`TRANSLATION_PROVIDER=mymemory` or `TRANSLATION_PROVIDER=google`).
- **Clear & end conversation + bounded retention:** Both Visitor and Worker screens provide a confirmed **Clear & end conversation** control that erases relay RAM, stops the visitor's camera, and blocks stale retries. Sessions are created explicitly (`POST /open` or `GET /events`) with unique random `instanceId` tokens so stale `POST` retries cannot silently recreate ended, expired, evicted, or post-restart sessions.
- **Session codes:** Cryptographically random session codes (`u-xxxx-xxxx-xxxx`, ~60 bits entropy) reduce accidental collisions on a local desk, but do **not** constitute full authentication or TLS.
- **Graceful degradation:** Unknown phrases and forced translation failures (`npm run relay:translation-fail`) still deliver the visitor's original text intact with clear status notices on both screens.

---

## 9. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ImportError: DLL load failed while importing _framework_bindings` on Windows | Missing Microsoft Visual C++ 2015–2022 x64 Redistributable | Install via `winget install --id Microsoft.VCRedist.2015+.x64 --exact` and open a new terminal |
| `FileNotFoundError` on startup | Missing `augs_transformer.pth` | Download the official checkpoint, verify SHA-256, and set `INCLUDE_CHECKPOINT` |
| `Port already in use` | Another process holds `8791`, `8787`, or `4173` | Set `INCLUDE_PORT` and/or `RELAY_PORT` and pass `--port <free-port>` to Vite |
| Browser shows *"Local sign recognition service is offline"* | `server.py` not running or wrong `INCLUDE_PORT` | Start `server.py` and verify `GET /include-local/health` returns `200` |
| HTTP `503 service_busy` | Too many simultaneous requests | Wait a few seconds for the active clip to finish; check `/include-local/health` (`busy`, `queued`) |
| Frequent `insufficient-tracking` results | Hands/shoulders out of frame or dim lighting | Step back so torso and hands stay centered inside the camera preview with even front lighting |
| Recording unavailable in browser | Browser lacks `MediaRecorder` support | Use **Upload a short video** or switch to **Quick messages** / **Type a message** |

---

## 10. Reproducible Hackathon Demonstration Procedure

1. **Start all three local services** (INCLUDE on `8791`, relay on `8787` in default offline mode, Vite preview built with `VITE_INCLUDE_LOCAL=true` on `4173`).
2. **Confirm health:** Open `http://127.0.0.1:4173/api/health` and `http://127.0.0.1:4173/include-local/health` — both should report `ok: true`.
3. **Open two browser tabs** with a fresh cryptographically random session code (click **New random session** → **Copy desk link**, or use the URLs printed by `scripts/start-demo.ps1`):
   - Visitor: `http://127.0.0.1:4173/?session=u-xxxx-xxxx-xxxx`
   - Support Worker Desk: `http://127.0.0.1:4173/worker?session=u-xxxx-xxxx-xxxx`
4. **Demonstrate the human-in-the-loop sign flow (Visitor tab):**
   - Select **Sign camera** -> check the **Privacy & camera consent** box -> **Start camera** (or **Upload a short video** using a verified INCLUDE clip such as `MVI_9289.MOV` (`loud`), `hello`, or `thank you`).
   - Record one isolated sign (up to ~6 seconds) and click **Stop & recognize**.
   - Review the returned top-3 word suggestions (or abstention notice if no sign / frozen frame was recorded).
   - Select a suggestion -> verify it opens the **Review your message** screen as an editable draft (**nothing is sent automatically**).
   - Edit the draft (e.g. into `"I need to speak with you alone."` or a Hindi phrase) and click **Send message**.
5. **Confirm two-way relay & offline translation:**
   - Verify the **Worker tab** receives the message live with translation + original text.
   - Send a worker reply (e.g. `"Yes, please come with me to a private room."`) and confirm it appears on the **Visitor tab** (translated when the visitor switches to हिन्दी).
6. **Demonstrate safe fallbacks:**
   - Stop `server.py` (or test an unrecognised/stationary clip) to show that **Quick messages** and **Type a message** remain immediately usable without interruption.
