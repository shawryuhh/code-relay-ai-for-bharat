# Project Unheard submission materials

AI for Bharat · Web2 · Governance & Public Services

The integrated prototype is on [main](https://github.com/shawryuhh/code-relay-ai-for-bharat/tree/main) after [PR #1](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/1) (`51b006c`) and [PR #2](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/2) merged. Use the [local prototype setup](https://github.com/shawryuhh/code-relay-ai-for-bharat/blob/main/README.md#5-quick-start) for local INCLUDE rehearsal, and share the live hosted core prototype at **[https://unheard-demo.onrender.com](https://unheard-demo.onrender.com)** for judges (Render Free may take ~30–50 seconds to wake after inactivity; hosted mode provides browser hand-landmark tracking while full 263-word INCLUDE inference runs locally).

## Pitch deck guide

| Slide | Presenter cue |
| --- | --- |
| 1. Project Unheard | Introduce the visitor and worker roles. The cover links to the prototype setup. |
| 2. A visitor needs to speak in private | Explain the fictional visitor’s request before describing the tool. |
| 3. The visitor decides what to send | Show that the worker receives the message only after the visitor reviews and confirms it. |
| 4. Live demo and failure recovery | Show the complete offline Hindi–English exchange, a sign suggestion, and the stationary-clip test that returns no suggestions. |
| 5. Translation and recognition limits | Explain the offline phrasebook, original-text delivery and the fixed 263-word ISL vocabulary. |
| 6. Camera consent and session privacy | Explain camera opt-in and withdrawal, ending the session, and the limits of random pairing codes. |
| 7. Start with the first request | Close with the visitor’s ability to choose a format, review a message and continue if recognition fails. |

## Agent Card

| Field | Description |
| --- | --- |
| Name and purpose | Project Unheard helps visitors and support workers communicate at a support centre. The demo follows a fictional Deaf visitor asking to speak in private. |
| Inputs and outputs | The visitor can type, choose a visual card, or opt in to local sign recognition. The support worker receives confirmed messages and can reply. Both screens preserve original text alongside a translation where available. |
| Translation scope | The built-in phrasebook translates matched English and Hindi phrases offline by default. Script detection handles Hindi typed while the UI is in English. An external translation provider requires explicit configuration and receives message text. |
| Translation failure | The relay still delivers the original text and shows a translation notice. The worker can ask for clarification or arrange interpreter assistance. |
| Sign recognition scope | Experimental AI4Bharat INCLUDE and MediaPipe recognition has a fixed vocabulary of 263 isolated words. Continuous signing and unfamiliar signs fall outside its scope. Tracking, motion and uncertainty checks can return no suggestion, and suggestions can be wrong. |
| Review and fallback | A selected sign suggestion opens an editable draft. Only explicit Send delivers a visitor message. Text and visual cards remain available without camera consent. The interpreter card asks the worker to arrange human help. |
| Camera consent and clips | An English/Hindi consent notice requires opt-in before the camera starts or the visitor records or uploads a clip. Withdrawing consent stops the camera, discards unfinished recordings and cancels the browser request. Local inference already underway may finish before its temporary clip is removed. |
| Session lifecycle | Either screen can confirm **Clear & end conversation**. This clears messages from both screens and relay memory, stops an active visitor camera and prevents stale sends from restoring that session. The in-memory relay caps sessions and messages and expires disconnected idle sessions after 30 minutes by default. |
| Pairing and access limits | In local rehearsal, random session codes (`u-xxxx-xxxx-xxxx`) pair visitor and worker on `localhost` without TLS. In the hosted public prototype (`https://unheard-demo.onrender.com`), pairing runs over HTTPS using server-minted 128-bit capability links (`#token=` scrubbed from the address bar and exchanged for `HttpOnly; SameSite=Strict; Secure` cookies) with predictable codes rejected. Neither replaces production identity verification or role-based access control. Use fictional messages for the demo. |
| Evidence | [Merged PR #1](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/1) reports both production builds and local regressions passed, including offline translation and original-text delivery on failure, sign-to-draft review, recognition abstention and visual-card recovery, consent withdrawal, and session cleanup. On the small held-out clip set, the recognizer returned a suggestion for 5 of 10 clips and got 4 of those 5 right. |

## Demo script (2 minutes 50 seconds)

Use the final `main` build. Start the default offline relay and follow the [local INCLUDE setup](https://github.com/shawryuhh/code-relay-ai-for-bharat/blob/main/server/include_isl/README.md) with `VITE_INCLUDE_LOCAL=true`. Open the visitor and worker screens using the same fresh random session code. Have the approved `MVI_9289.MOV` and the stationary failure clip available locally. Rehearse both on the recording machine. The script leaves 10 seconds below the team’s reported three-minute cap.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:12 | Show the visitor and worker tabs. | “A Deaf visitor at a support centre wants to speak with the worker without her companion present.” |
| 0:12–0:43 | Switch the visitor screen to Hindi. Type “मुझे आपसे अकेले में बात करनी है।” Open review, show the editable draft, then press **Send**. Show the worker’s English translation and Hindi original. | “She decides what to share. The worker receives the request only after she confirms it.” |
| 0:43–1:05 | The worker types “Of course. Can we talk in a separate room?” and sends it. Show “ज़रूर। क्या हम किसी अलग कमरे में बात करें?” with the English original on the visitor screen. | “She reads the reply in Hindi. Both sides can see the original. These phrases translate offline.” |
| 1:05–1:45 | Open **Sign camera**. Show the privacy notice and opt in. Choose `MVI_9289.MOV`. Select the expected suggestion, show that the draft is editable, and leave it unsent. | “Camera use is optional. This experimental model suggests isolated words. She can review and edit the draft before sending.” |
| 1:45–2:32 | Return to sign input and upload the stationary test clip. Wait for the actual no-suggestions result. Show the worker thread stayed unchanged. Choose **Choose a card**, select the interpreter request, review it, send it and show it at the worker desk. | “This time there’s no suggestion and the system sends nothing. She can still use a card to ask for an interpreter.” |
| 2:32–2:50 | Confirm **Clear & end conversation** from either screen. Show the two screens reset. | “Either participant can clear and end the conversation. The pairing code connects the screens and has limited security.” |

### Exact wording and recording checks

| Part | Original | Offline translation |
| --- | --- | --- |
| Private request | मुझे आपसे अकेले में बात करनी है। | I need to speak with you alone. |
| Worker reply | Of course. Can we talk in a separate room? | ज़रूर। क्या हम किसी अलग कमरे में बात करें? |

- [ ] Time the complete run. Keep the actual stationary-clip rejection and card recovery in the recording.
- [ ] Confirm permission to show the selected sign clip. Check the expected suggestion with Sakshi and keep both clips ready locally.
- [ ] Use `npm run relay:translation-fail` in a separate rehearsal if needed to show that the original is delivered with a notice. The stationary-clip path is the failure in the main recording.
- [ ] Check the team’s registered submission portal for the official slide template, Agent Card fields and upload format. The prepared pitch has seven slides.
- [x] Recheck the live public prototype link (`https://unheard-demo.onrender.com`) from a judge’s perspective (all 15 live verification areas passed; allow ~30–50 s if Render Free is waking from idle).
