import type { VisualPrompt } from '../types/communication';

export const VISUAL_PROMPTS: VisualPrompt[] = [
  {
    id: 'speak-alone',
    illustration: 'speak-alone',
    accent: 'lavender',
    category: {
      en: 'Privacy',
      hi: 'गोपनीयता',
    },
    message: {
      en: 'I’d like to speak with you alone',
      hi: 'मैं आपसे अकेले बात करना चाहता/चाहती हूँ',
    },
    shortHint: {
      en: 'Request a quiet, private room',
      hi: 'शांत और निजी कमरे का अनुरोध करें',
    },
    simulatedReply: {
      en: 'Of course. Let’s step into the private room beside this desk.',
      hi: 'बिल्कुल। आइए इस डेस्क के बगल वाले निजी कमरे में चलते हैं।',
    },
  },
  {
    id: 'need-interpreter',
    illustration: 'interpreter',
    accent: 'mint',
    category: {
      en: 'Sign language',
      hi: 'सांकेतिक भाषा',
    },
    message: {
      en: 'I need an interpreter.',
      hi: 'मुझे एक दुभाषिए (इंटरप्रेटर) की ज़रूरत है।',
    },
    shortHint: {
      en: 'Request an ISL interpreter',
      hi: 'ISL दुभाषिए के लिए कहें',
    },
    simulatedReply: {
      en: 'I’m requesting an ISL interpreter for you now. We can write here while we wait.',
      hi: 'मैं अभी आपके लिए ISL दुभाषिया बुला रहा/रही हूँ। इंतज़ार के दौरान हम यहाँ लिख सकते हैं।',
    },
  },
  {
    id: 'write-reply',
    illustration: 'write-reply',
    accent: 'indigo',
    category: {
      en: 'Communication',
      hi: 'संवाद',
    },
    message: {
      en: 'Please write or type your reply slowly.',
      hi: 'कृपया अपना जवाब धीरे-धीरे लिखकर या टाइप करके दें।',
    },
    shortHint: {
      en: 'Ask staff to reply in text',
      hi: 'लिखित उत्तर देने को कहें',
    },
    simulatedReply: {
      en: 'Sure, I’ll type clearly here so you can read at your own pace.',
      hi: 'जी हाँ, मैं यहाँ साफ़-साफ़ टाइप करूँगा/करूँगी ताकि आप आराम से पढ़ सकें।',
    },
  },
  {
    id: 'form-help',
    illustration: 'form-help',
    accent: 'mint',
    category: {
      en: 'Documents',
      hi: 'दस्तावेज़',
    },
    message: {
      en: 'I need help filling out a form or document.',
      hi: 'मुझे फ़ॉर्म या दस्तावेज़ भरने में मदद चाहिए।',
    },
    shortHint: {
      en: 'Step-by-step paperwork help',
      hi: 'फ़ॉर्म भरने में मदद लें',
    },
    simulatedReply: {
      en: 'I’d be glad to help with your form. Show me whenever you’re ready.',
      hi: 'मुझे फ़ॉर्म में मदद करके खुशी होगी। जब आप तैयार हों, कृपया दिखाएँ।',
    },
  },
  {
    id: 'appointment',
    illustration: 'appointment',
    accent: 'lavender',
    category: {
      en: 'Check-in',
      hi: 'चेक-इन',
    },
    message: {
      en: 'I have an appointment here today.',
      hi: 'आज यहाँ मेरी अपॉइंटमेंट है।',
    },
    shortHint: {
      en: 'Check in at the front desk',
      hi: 'रिसेप्शन पर चेक-इन करें',
    },
    simulatedReply: {
      en: 'Welcome! Share your name or appointment slip whenever you’re ready.',
      hi: 'स्वागत है! जब आप तैयार हों, अपना नाम या अपॉइंटमेंट पर्ची दिखाएँ।',
    },
  },
  {
    id: 'need-moment',
    illustration: 'need-moment',
    accent: 'indigo',
    category: {
      en: 'Pause',
      hi: 'विराम',
    },
    message: {
      en: 'Please wait a moment, I need a short break.',
      hi: 'कृपया थोड़ा रुकें, मुझे एक छोटा विराम चाहिए।',
    },
    shortHint: {
      en: 'Take a pause with no rush',
      hi: 'बिना जल्दबाज़ी के थोड़ा रुकें',
    },
    simulatedReply: {
      en: 'Take your time—no rush at all. Message me whenever you’re ready.',
      hi: 'आराम से समय लीजिए—कोई जल्दी नहीं है। जब तैयार हों, संदेश भेजें।',
    },
  },
];
