# Project Unheard submission draft

AI for Bharat · Web2 · Governance & Public Services

Technical reference: [integration PR #1](https://github.com/shawryuhh/code-relay-ai-for-bharat/pull/1) at `3d6afd7`. The PR targets `main` and was open at this review. The demo uses a fictional support-centre visit.

## Pitch deck guide

| Slide | Audience takeaway | Presenter cue |
| --- | --- | --- |
| 1. Project Unheard | An accessible way to ask for help at a support centre. | Introduce the visitor and worker roles. |
| 2. A visitor needs to speak in private | A Deaf visitor needs to ask for a private conversation before explaining why she came. | Introduce the fictional scenario. |
| 3. The visitor decides what to send | A typed message, quick card, or supported sign suggestion opens a review step. | Show that the worker thread stays empty until Send. |
| 4. Live demo in two scenes | The Hindi–English exchange keeps the original text. A sign suggestion goes through editable review. | Show the private request first. Use a rehearsed clip for the sign scene and show the text or card fallback. |
| 5. Translation and recognition limits | The phrasebook works offline. The experimental ISL recognizer has a fixed vocabulary of 263 isolated words. | Explain original delivery on translation failure, uncertainty and the interpreter request. |
| 6. What we need to verify before recording | The integrated flow has been tested. The team still needs to confirm the clip and rehearse the recording. | Keep setup and review details in the speaker notes. |

## Agent Card draft

| Field | Description |
| --- | --- |
| Name and purpose | Project Unheard helps visitors and support workers communicate at a support centre. The demonstration follows a Deaf visitor asking to speak in private. |
| Intended users | Visitors who face communication barriers and support workers using a separate desk screen. The tested scenario uses fictional messages in a prototype. |
| Inputs and outputs | Visitors can type, choose a visual card, or opt in to experimental local sign recognition. The support worker receives a confirmed message and can reply from the worker screen. The visitor interface supports English and Hindi. |
| English–Hindi translation | The relay uses a built-in phrasebook for matched phrases by default. It detects Hindi typed in the English visitor interface and translates worker replies into the visitor’s selected language when a match exists. Both screens retain the original text. An external provider requires explicit configuration and receives the message text. |
| ISL recognition | The optional localhost recognizer uses AI4Bharat INCLUDE and MediaPipe. Its fixed vocabulary covers 263 isolated words. It has no continuous-sign or open-vocabulary mode. Tracking, motion and uncertainty checks can decline a clip. The model can still suggest the wrong word. |
| Human confirmation and assistance | A selected sign suggestion opens an editable draft. The relay only sends a visitor message after explicit confirmation. Text and quick cards remain available when recognition is uncertain, unavailable or unsuitable. A quick card can request an interpreter from the support worker. |
| Translation failure | The relay delivers the original text with a visible translation notice. The worker can seek clarification or arrange interpreter assistance. |
| Session and media handling | The localhost relay holds confirmed messages in memory by session code. Start fresh requests a session reset. With local sign recognition enabled, the local service clears its temporary clip files after processing. Broader consent and deletion controls are outside this demonstration. |
| Evaluation and limits | The integration PR reports both production builds passing and browser checks for sign suggestion, edit and send, the bilingual exchange, and failure recovery. On the reported held-out set, the recognizer gave a suggestion for 5 of 10 clips and got 4 of those 5 suggestions right. These are small-sample clip results. |
| Pending sign-off | Confirm the demo clip and expected word with Sakshi. Get a fluent Hindi speaker’s feedback on the final exchange. Align the Agent Card fields and recording length with the event’s official requirements. |

## 90-second demo script

Prepare the integration PR locally. Start the offline relay with `npm run relay` and the UI with `npm run dev`. For the sign scene, follow the [local INCLUDE setup](https://github.com/shawryuhh/code-relay-ai-for-bharat/blob/3d6afd71fc43ee260578efe44ebc32db36b769e9/server/include_isl/README.md) in `server/include_isl/README.md`, start the local recognizer, and enable `VITE_INCLUDE_LOCAL=true` for Vite before rehearsal. Open `/?session=demo-private` and `/worker?session=demo-private` on the same app origin with a fresh, matching session code. Have `MVI_9289.MOV` ready on the recording machine. The original QuickTime clip is 2.2 seconds, 1920 × 1080, and about 11.6 MiB, which fits the upload limits. Confirm the intended sign and get permission to show the clip in the recording.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00–0:10 | Show the visitor and worker tabs. | “A Deaf visitor at a support centre wants to ask to speak with a worker without her companion present.” |
| 0:10–0:33 | In the visitor tab, switch to **हिन्दी**. Type “मुझे आपसे अकेले में बात करनी है।” and open review. Show the worker thread before pressing **Send**, then send. Show “I need to speak with you alone.” beside the original Hindi. | “She reviews the request before sending. The worker sees it in English and can still see her original.” |
| 0:33–0:51 | In the worker tab, type “Would you like me to arrange a private conversation?” and send. On the visitor screen, show “क्या मैं आपके लिए निजी बातचीत की व्यवस्था करूँ?” and the original English. | “The reply appears in Hindi. This exchange uses the offline phrasebook.” |
| 0:51–1:18 | On the visitor screen open **Sign camera** and select **Choose a clip** (Hindi: **वीडियो चुनें**). Upload `MVI_9289.MOV`. If the suggestion matches the word confirmed for this clip, select it and show the editable draft. Leave the draft unsubmitted. | “The experimental recognizer suggests a word from a fixed vocabulary of 263 isolated words. She can check and edit the suggestion before she sends it.” |
| 1:18–1:30 | Return to the camera options or show the camera fallback and select **Choose a card** or **Type a message**. | “If the camera is uncertain, she can keep going with a quick card or text, and she can use a card to ask for an interpreter.” |

Rehearse the exact clip on the recording machine with local INCLUDE enabled. If the clip returns no suggestion, returns a different word, or the local service is unavailable, switch to a card or text and explain what happened. For an optional translation-failure rehearsal, stop the normal relay, start `npm run relay:translation-fail`, and repeat the Hindi send in a fresh session. Check that the original arrives and the translation notice appears. Keep this check outside the 90-second recording unless the rubric asks for it.

## English and Hindi wording review

These exact phrases are supported by the offline phrasebook in the integration commit. The two lines still need fluent-speaker feedback before the team records.

| Placement | English | Hindi |
| --- | --- | --- |
| Visitor’s private request | I need to speak with you alone. | मुझे आपसे अकेले में बात करनी है। |
| Worker’s reply | Would you like me to arrange a private conversation? | क्या मैं आपके लिए निजी बातचीत की व्यवस्था करूँ? |

Ask the reviewer whether both lines sound respectful and clear in this setting. Ask a Deaf reviewer where they would expect to find the private request, what they would want visible if someone is standing nearby, and whether they can find the text and card alternatives. For the sign review, record the intended meaning, expected label and feedback from a fluent ISL user or qualified interpreter. Use fictional messages and obtain permission before sharing a clip.

## Rehearsal and submission checklist

| Owner | Check | Status |
| --- | --- | --- |
| Shaurya and Aanya | Run the complete script on the recording machine with both tabs in the same session. Check that the draft stays private until Send and both translations retain their originals. | The PR reports the integrated flow passed. The timed team rehearsal is pending. |
| Amulya and Aanya | Confirm both exact lines in offline mode. Force translation failure and check that the original arrives with a separate notice. | The phrasebook lines were checked directly. The PR reports the original-text fallback passed in the browser. |
| Sakshi and Aanya | Confirm the intended word for `MVI_9289.MOV`. Rehearse the clip and verify the editable draft or the text/card fallback. | The PR reports the sign-to-draft and fallback tests passed. The demo clip has been selected and its file properties verified. The intended word, recognition result for this clip, and review are pending. |
| Aanya | Compare the pitch deck and Agent Card to the official rubric, confirm recording length, and incorporate final language and sign feedback. | Pending. |
