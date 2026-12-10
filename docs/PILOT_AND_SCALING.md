# First-City Pilot Plan, Cost Estimates & Scaling Approach

This document outlines a realistic first-city pilot and staged scaling path for Project Unheard. **Planning estimates and future scope are explicitly separated from measured prototype performance and currently implemented capabilities.**

---

## 1. Implemented Today vs. Required for Real-Citizen Pilot

| Capability | Status Today (Verified Prototype) | Required Before Real-Citizen Pilot (Future Scope) |
| --- | --- | --- |
| Visitor (`/`) & Worker (`/worker`) bilingual UI | **Implemented & live** (`https://unheard-demo.onrender.com`) | Deaf-community usability testing across literacy levels |
| In-memory Node.js SSE relay & Clear & end | **Implemented & functionally verified** (configured caps: `100` sessions, `150` SSE streams, `30 min` idle expiry) | Sustained multi-user load testing, institutional retention policy & formal privacy DPIA |
| Offline-default Hindi–English phrasebook | **Implemented & enforced** (`0` outbound calls; demo lines reviewed) | Full fluent review + regional languages (Marathi, Tamil, Bengali, etc.) |
| Session isolation & pairing | **Implemented** (server-minted `#token=` + `HttpOnly; SameSite=Strict; Secure` cookie) | **Staff authentication / SSO & RBAC** (replacing bearer pairing links) |
| Static assets & MediaPipe hand overlay | **Implemented** (public CDNs with CSP + `no-referrer`) | **Self-hosted fonts & MediaPipe WASM/models** for restricted gov networks |
| Local INCLUDE 263-word ISL recognizer | **Implemented locally** (`127.0.0.1:8791`, `~6.5–10 s/clip` CPU) | Larger ISL vocabulary, ONNX/quantized speedup, and continuous-signing research |

---

## 2. First-City Pilot Scope & Peak-Day Load Assumptions *(Estimates)*

> **Note:** Traffic figures below are **planning estimates** for a 90-day pilot, not measured production usage.

- **Target footprint:** **1 Indian city / district**, **10 public service desks** (e.g., 3 District Collectorate counters, 3 Municipal Citizen Service Centres, 2 Civil Hospital reception desks, 2 Legal Aid / Women & Child Helpline desks).
- **Estimated daily & peak-hour load:**
  - `15–25` assisted communication sessions per desk per day → **`150–250` sessions/day** city-wide.
  - Peak-hour concurrency (10:30 AM – 1:00 PM): **`10–15` simultaneous active sessions** (`20–30` concurrent SSE streams; 2 tabs per session).
  - Average payload: `~15–25` short text messages/session (`< 4 KB` per session) → **`< 100 KB` active conversation memory** at peak.
- **Configured software limits vs. measured load capacity:**
  - The single-process Node.js relay enforces **configured software limits** of `100` concurrent sessions (`100` messages/session), `150` global SSE connections, `8 KB` max JSON body, and per-IP + global sliding-window rate limits.
  - Those configured ceilings sit above the estimated 10-desk concurrency target (`10–15` sessions / `20–30` SSE streams), **but they are protective configuration bounds—not measured production load capacity**. No multi-user stress or soak benchmark has been run against Render Free or a production VM; sustained concurrent load testing on target pilot hardware is required before a live citizen rollout.

---

## 3. Estimated Operating Costs *(Illustrative Estimates, Not Vendor Quotes)*

| Stage | Infrastructure | Estimated Monthly Cloud OPEX | Notes |
| --- | --- | --- | --- |
| **Stage 0: Hackathon Evaluation** *(Implemented)* | Render Free (`512 MB` RAM, `$0`), volatile RAM, offline phrasebook | **`$0` (`₹0`)** | Spins down after ~15 min idle (`30–50 s` cold start); fictional data only. |
| **Stage 1: First-City Core Pilot (10 Desks)** *(Estimated)* | 1 always-on India-region container/VM (`1 GB` RAM, `0.5–1` vCPU, HTTPS/TLS) + custom domain + uptime checks + self-hosted static assets; offline phrasebook (`$0` API fees) | **`~$10–$20 / mo`** (`~₹850–₹1,700 / mo`) | Reuses existing counter PCs; optional visitor tablets (`~₹6,000–₹10,000` one-time CAPEX/desk) if desks lack a visitor screen. |
| **Stage 1B: Optional Local Desk ISL Inference** *(Experimental)* | Existing desk workstation CPU running `server/include_isl/` on `127.0.0.1` (`~1 GB` RAM) | **`$0` incremental cloud cost** | Keeps video on-device; measured CPU latency is `~6.5–10 s/clip` (requires opt-in & human review). |
| **Stage 2: Multi-City / State Scale (100–500 Desks)** *(Future Scope)* | 2–3 stateless Node.js relay replicas behind HTTPS load balancer + managed Redis Pub/Sub (for cross-node SSE fan-out) + OIDC/SSO integration + metrics/alerting | **`~$80–$250 / mo`** (`~₹6,800–₹21,000 / mo`) | Eliminates single-node SPOF and supports `1,000+` concurrent SSE streams; messages remain ephemeral in Redis TTL memory unless policy requires consented handoff tickets. |

---

## 4. Scaling & Operational Evolution *(Future Scope)*

1. **Zero-CDN offline bundle:** Bundle `Plus Jakarta Sans`, `Noto Sans Devanagari`, and MediaPipe `.wasm`/`.task` binaries directly into `dist/` (or a PWA cache) so desks on restricted NIC/SWAN government intranets operate with zero external internet dependencies.
2. **Institutional authentication & desk routing:** Replace public bearer pairing links with staff SSO/OIDC login, desk-bound QR codes rotated per visitor, and role-based access control while keeping visitor intake account-free and low-friction.
3. **Horizontal SSE scaling:** Introduce Redis Pub/Sub behind the existing `server/relayServer.mjs` contract so multiple relay replicas can serve city- or state-wide desks without sticky-session fragility.
4. **Edge AI efficiency:** Benchmark quantized ONNX / WebGPU inference for isolated ISL signs to move local CPU latency from `~6.5–10 s` toward `< 2 s` without shipping visitor video to cloud GPUs.
