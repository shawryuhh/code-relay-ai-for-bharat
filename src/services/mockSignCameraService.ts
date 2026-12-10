import type {
  Locale,
  SignCameraAdapter,
  SignRecognitionResult,
} from '../types/communication';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const DEMO_SCENARIOS: Omit<SignRecognitionResult, 'capturedAt'>[] = [
  {
    status: 'uncertain',
    confidencePercent: 41,
    tentativeText: {
      en: 'I need an interpreter.',
      hi: 'मुझे एक दुभाषिए (इंटरप्रेटर) की ज़रूरत है।',
    },
    explanation: {
      en: 'Lighting or hand framing made the sign unclear. We did not send anything — please confirm or choose another way to share your message.',
      hi: 'रोशनी या हाथ की स्थिति के कारण संकेत पूरी तरह स्पष्ट नहीं था। कुछ भी भेजा नहीं गया है — कृपया पुष्टि करें या दूसरा विकल्प चुनें।',
    },
    candidates: [
      {
        promptId: 'need-interpreter',
        label: {
          en: 'I need an interpreter.',
          hi: 'मुझे एक दुभाषिए (इंटरप्रेटर) की ज़रूरत है।',
        },
        confidence: 41,
      },
      {
        promptId: 'speak-alone',
        label: {
          en: 'I’d like to speak with you alone',
          hi: 'मैं आपसे अकेले बात करना चाहता/चाहती हूँ',
        },
        confidence: 34,
      },
    ],
  },
  {
    status: 'uncertain',
    confidencePercent: 38,
    tentativeText: {
      en: 'I’d like to speak with you alone',
      hi: 'मैं आपसे अकेले बात करना चाहता/चाहती हूँ',
    },
    explanation: {
      en: 'Two similar signs were detected with low confidence. To keep your intent accurate, nothing was sent automatically.',
      hi: 'कम विश्वसनीयता के साथ दो मिलते-जुलते संकेत दिखे। आपकी बात सही रहे, इसलिए कुछ भी अपने आप नहीं भेजा गया।',
    },
    candidates: [
      {
        promptId: 'speak-alone',
        label: {
          en: 'I’d like to speak with you alone',
          hi: 'मैं आपसे अकेले बात करना चाहता/चाहती हूँ',
        },
        confidence: 38,
      },
      {
        promptId: 'write-reply',
        label: {
          en: 'Please write or type your reply slowly.',
          hi: 'कृपया अपना जवाब धीरे-धीरे लिखकर या टाइप करके दें।',
        },
        confidence: 31,
      },
    ],
  },
];

let scenarioCursor = 0;

/**
 * Mock sign-camera adapter returning an uncertain recognition result.
 * Teammates can replace this with a live MediaPipe/ISL recognition module
 * implementing `SignCameraAdapter`.
 */
export const mockSignCameraService: SignCameraAdapter = {
  async captureSignDemo(locale: Locale): Promise<SignRecognitionResult> {
    const delayMs = prefersReducedMotion() ? 220 : 950;
    await new Promise((resolve) => window.setTimeout(resolve, delayMs));

    const scenario = DEMO_SCENARIOS[scenarioCursor % DEMO_SCENARIOS.length];
    scenarioCursor += 1;

    const capturedAt = new Intl.DateTimeFormat(
      locale === 'hi' ? 'hi-IN' : 'en-IN',
      {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      },
    ).format(new Date());

    return {
      ...scenario,
      capturedAt,
    };
  },
};
