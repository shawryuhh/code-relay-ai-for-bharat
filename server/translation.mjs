/**
 * Translation layer for the live relay.
 *
 * Order of attempts for every message:
 *   1. Demo phrasebook (exact phrase match, instant, works offline).
 *   2. Machine translation, ONLY if explicitly enabled. By default no message
 *      ever leaves this machine. Opt in with TRANSLATION_PROVIDER or
 *      --translation-provider=<name>:
 *        - "none" (default): phrasebook only, fully offline.
 *        - "mymemory": free public API, no key. Sends message text to a third party.
 *        - "google": Google Cloud Translation v2, needs GOOGLE_TRANSLATE_API_KEY.
 *   3. If everything fails, the message is still delivered with its
 *      original text and status "failed". Messages are never dropped.
 *
 * Demo switch: `npm run relay:translation-fail` (or TRANSLATION_FORCE_FAIL=1) makes every translation fail so the
 * failure path can be shown on stage.
 */

const PUBLIC_MODE =
  process.env.RELAY_PUBLIC_MODE === '1' ||
  process.env.RELAY_PUBLIC_MODE === 'true';
const providerFlag = process.argv
  .find((arg) => arg.startsWith('--translation-provider='))
  ?.split('=')[1];
// In public mode, external translation is hard-disabled regardless of env or CLI flags.
const PROVIDER = PUBLIC_MODE
  ? 'none'
  : (providerFlag || process.env.TRANSLATION_PROVIDER || 'none').toLowerCase();
const GOOGLE_KEY = process.env.GOOGLE_TRANSLATE_API_KEY || '';
const FORCE_FAIL =
  process.env.TRANSLATION_FORCE_FAIL === '1' ||
  process.argv.includes('--translation-fail');
const TIMEOUT_MS = Number(process.env.TRANSLATION_TIMEOUT_MS || 5000);

/** The support worker desk works in English for this prototype. */
export const WORKER_LOCALE = 'en';

/**
 * Demo phrasebook. Hindi wording must be checked by a fluent reviewer
 * before it is called "reviewed" in the pitch.
 * Keep in sync with src/data/prompts.ts (messages + simulated replies).
 */
const PHRASEBOOK = [
  // Primary demo sentence
  { en: 'I need to speak with you alone.', hi: 'मुझे आपसे अकेले में बात करनी है।' },

  // Visitor quick messages (src/data/prompts.ts)
  { en: 'I’d like to speak with you alone', hi: 'मैं आपसे अकेले बात करना चाहता/चाहती हूँ' },
  { en: 'I need an interpreter.', hi: 'मुझे एक दुभाषिए (इंटरप्रेटर) की ज़रूरत है।' },
  { en: 'Please write or type your reply slowly.', hi: 'कृपया अपना जवाब धीरे-धीरे लिखकर या टाइप करके दें।' },
  { en: 'I need help filling out a form or document.', hi: 'मुझे फ़ॉर्म या दस्तावेज़ भरने में मदद चाहिए।' },
  { en: 'I have an appointment here today.', hi: 'आज यहाँ मेरी अपॉइंटमेंट है।' },
  { en: 'Please wait a moment, I need a short break.', hi: 'कृपया थोड़ा रुकें, मुझे एक छोटा विराम चाहिए।' },

  // Worker replies used in prompts.ts simulations
  { en: 'Of course. Let’s step into the private room beside this desk.', hi: 'बिल्कुल। आइए इस डेस्क के बगल वाले निजी कमरे में चलते हैं।' },
  { en: 'I’m requesting an ISL interpreter for you now. We can write here while we wait.', hi: 'मैं अभी आपके लिए ISL दुभाषिया बुला रहा/रही हूँ। इंतज़ार के दौरान हम यहाँ लिख सकते हैं।' },
  { en: 'Sure, I’ll type clearly here so you can read at your own pace.', hi: 'जी हाँ, मैं यहाँ साफ़-साफ़ टाइप करूँगा/करूँगी ताकि आप आराम से पढ़ सकें।' },
  { en: 'I’d be glad to help with your form. Show me whenever you’re ready.', hi: 'मुझे फ़ॉर्म में मदद करके खुशी होगी। जब आप तैयार हों, कृपया दिखाएँ।' },
  { en: 'Welcome! Share your name or appointment slip whenever you’re ready.', hi: 'स्वागत है! जब आप तैयार हों, अपना नाम या अपॉइंटमेंट पर्ची दिखाएँ।' },
  { en: 'Take your time—no rush at all. Message me whenever you’re ready.', hi: 'आराम से समय लीजिए—कोई जल्दी नहीं है। जब तैयार हों, संदेश भेजें।' },

  // Common worker replies for the private-conversation demo
  // Note: Hindi wording below includes Aanya's reviewed demo updates; full phrasebook still awaits final fluent sign-off.
  { en: 'Of course. Can we talk in a separate room?', hi: 'ज़रूर। क्या हम किसी अलग कमरे में बात करें?' },
  {
    en: 'Would you like me to arrange a private conversation?',
    hi: 'क्या मैं आपके लिए निजी बातचीत की व्यवस्था करूँ?',
    hiAliases: ['क्या आप चाहेंगी कि मैं आपके साथ निजी बातचीत की व्यवस्था करूँ?'],
  },
  { en: 'Yes, please come with me to a private room.', hi: 'जी हाँ, कृपया मेरे साथ निजी कमरे में चलिए।' },
  {
    en: 'Your companion will wait outside.',
    hi: 'आपके साथ जो आए हैं, वे बाहर इंतज़ार करेंगे।',
    hiAliases: ['आपके साथ आए व्यक्ति बाहर इंतज़ार करेंगे।'],
  },
  { en: 'Are you safe right now?', hi: 'क्या आप अभी सुरक्षित हैं?' },
  { en: 'I am calling an interpreter for you.', hi: 'मैं आपके लिए दुभाषिया बुला रहा/रही हूँ।' },
  { en: 'Please wait here, I will be right back.', hi: 'कृपया यहीं रुकिए, मैं अभी वापस आता/आती हूँ।' },
  {
    en: 'Can you tell me more?',
    hi: 'कृपया इसके बारे में थोड़ा और बताइए।',
    hiAliases: [
      'क्या आप मुझे इसके बारे में और जानकारी दे सकते/सकती हैं?',
      'क्या आप मुझे और बता सकती हैं?',
    ],
  },
  { en: 'Yes, please.', hi: 'हाँ, कृपया।' },
  { en: 'Yes.', hi: 'हाँ।' },
  { en: 'No.', hi: 'नहीं।' },
  { en: 'Thank you.', hi: 'धन्यवाद।' },
];

export function normalizePhrase(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.!?।,]+$/u, '')
    .trim();
}

const phrasebookIndex = { en: new Map(), hi: new Map() };
for (const entry of PHRASEBOOK) {
  phrasebookIndex.en.set(normalizePhrase(entry.en), entry);
  phrasebookIndex.hi.set(normalizePhrase(entry.hi), entry);
  for (const alias of entry.hiAliases ?? []) {
    phrasebookIndex.hi.set(normalizePhrase(alias), entry);
  }
}

const DEVANAGARI = /[ऀ-ॿ]/;

/**
 * Uses the script actually typed, so a visitor who types Hindi while the UI
 * is in English is still translated correctly.
 */
export function detectLocale(text, fallback) {
  if (DEVANAGARI.test(text)) return 'hi';
  if (/[a-z]/i.test(text)) return 'en';
  return fallback === 'hi' ? 'hi' : 'en';
}

function lookupPhrasebook(text, sourceLocale, targetLocale) {
  const entry = phrasebookIndex[sourceLocale]?.get(normalizePhrase(text));
  return entry ? entry[targetLocale] : null;
}

async function translateWithMyMemory(text, sourceLocale, targetLocale) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', `${sourceLocale}|${targetLocale}`);

  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`MyMemory HTTP ${response.status}`);

  const payload = await response.json();
  const translated = payload?.responseData?.translatedText;
  if (
    Number(payload?.responseStatus) !== 200 ||
    typeof translated !== 'string' ||
    !translated.trim() ||
    /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)
  ) {
    throw new Error(payload?.responseDetails || 'MyMemory returned no translation');
  }
  return translated.trim();
}

async function translateWithGoogle(text, sourceLocale, targetLocale) {
  if (!GOOGLE_KEY) throw new Error('GOOGLE_TRANSLATE_API_KEY is not set');

  const response = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(GOOGLE_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: text,
        source: sourceLocale,
        target: targetLocale,
        format: 'text',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`Google Translate HTTP ${response.status}`);

  const payload = await response.json();
  const translated = payload?.data?.translations?.[0]?.translatedText;
  if (typeof translated !== 'string' || !translated.trim()) {
    throw new Error('Google Translate returned no translation');
  }
  return translated.trim();
}

const MACHINE_PROVIDERS = {
  mymemory: translateWithMyMemory,
  google: translateWithGoogle,
};

/**
 * Returns a MessageTranslation object (see src/types/communication.ts).
 * Never throws.
 */
export async function translateMessage(text, sourceLocale, targetLocale) {
  const base = { sourceLocale, targetLocale };

  if (sourceLocale === targetLocale) {
    return { ...base, status: 'not-needed' };
  }

  if (FORCE_FAIL) {
    return {
      ...base,
      status: 'failed',
      error: 'Translation disabled for demo (TRANSLATION_FORCE_FAIL=1)',
    };
  }

  const fromPhrasebook = lookupPhrasebook(text, sourceLocale, targetLocale);
  if (fromPhrasebook) {
    return { ...base, status: 'phrasebook', text: fromPhrasebook, provider: 'phrasebook' };
  }

  const provider = MACHINE_PROVIDERS[PROVIDER];
  if (!provider) {
    return {
      ...base,
      status: 'failed',
      error: 'Not in the phrasebook and external translation is off',
    };
  }

  try {
    const translated = await provider(text, sourceLocale, targetLocale);
    return { ...base, status: 'machine', text: translated, provider: PROVIDER };
  } catch (err) {
    console.warn(`[translation] ${PROVIDER} failed: ${err?.message || err}`);
    return { ...base, status: 'failed', error: 'Translation service unavailable' };
  }
}

export function describeTranslationSetup() {
  if (FORCE_FAIL) return 'FORCED FAILURE (demo mode)';
  if (PUBLIC_MODE) {
    return 'phrasebook only (offline enforced in public mode; no messages sent to external services)';
  }
  if (!MACHINE_PROVIDERS[PROVIDER]) {
    return 'phrasebook only (offline, no messages sent to external services)';
  }
  if (PROVIDER === 'google' && !GOOGLE_KEY) return 'phrasebook + google (missing API key!)';
  return `phrasebook + ${PROVIDER} (EXTERNAL: message text is sent to ${PROVIDER})`;
}
