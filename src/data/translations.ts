import type { Locale } from '../types/communication';

export interface Translations {
  skipToMain: string;
  brandName: string;
  brandSubtitle: string;
  languageLabel: string;
  englishLabel: string;
  hindiLabel: string;
  steps: {
    compose: string;
    review: string;
    exchange: string;
  };
  viewThreadButton: string;
  compose: {
    heading: string;
    subline: string;
    entryNavLabel: string;
    quickMessagesTab: string;
    typeMessageTab: string;
    signCameraTab: string;
    featuredHeading: string;
    moreMessagesHeading: string;
    typeLabel: string;
    typePlaceholder: string;
    clearText: string;
    reviewButton: string;
    emptyWarning: string;
  };
  review: {
    heading: string;
    draftStatus: string;
    editorLabel: string;
    resetPrompt: string;
    backButton: string;
    sendButton: string;
    sendingButton: string;
    retrySendButton: string;
    sendErrorMessage: string;
  };
  exchange: {
    heading: string;
    youLabel: string;
    workerLabel: string;
    demoReplyLabel: string;
    waitingIndicator: (pendingCount: number) => string;
    messageWaitingLabel: string;
    receivedAtDeskLabel: string;
    replyFailedStatus: string;
    reviewAgainButton: string;
    quickMessagesButton: string;
    typeMessageButton: string;
    cameraButton: string;
    clearSessionButton: string;
    confirmClearTitle: string;
    confirmClearAction: string;
    cancelClearAction: string;
    sessionEndedNotice: string;
    startNewSessionButton: string;
    emptyState: string;
    translatedTag: string;
    machineTranslatedTag: string;
    originalLabel: string;
    translationFailed: string;
    outgoingTranslatedTag: string;
    outgoingMachineTag: string;
    outgoingTranslationFailed: string;
  };
  session: {
    liveBadge: (sessionId: string) => string;
    joinToggle: string;
    inputLabel: string;
    inputPlaceholder: string;
    joinButton: string;
    newRandomButton: string;
    copyWorkerLinkButton: string;
    copiedLinkFeedback: string;
    randomCodeNote: string;
    leaveButton: string;
  };
  camera: {
    heading: string;
    demoBadge: string;
    viewfinderLabel: string;
    idleHint: string;
    scanningLabel: string;
    startDemoButton: string;
    retryDemoButton: string;
    backButton: string;
    uncertainMessage: string;
    choosePromptButton: string;
    typeOwnButton: string;
  };
  footerNote: string;
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  en: {
    skipToMain: 'Skip to main content',
    brandName: 'Project Unheard',
    brandSubtitle: 'Visitor Desk',
    languageLabel: 'Interface language',
    englishLabel: 'English',
    hindiLabel: 'हिन्दी',
    steps: {
      compose: '1. Message',
      review: '2. Review',
      exchange: '3. Reply',
    },
    viewThreadButton: 'Conversation',
    compose: {
      heading: 'How can we help you communicate?',
      subline: 'You can review and edit every message before sending.',
      entryNavLabel: 'Choose how to communicate',
      quickMessagesTab: 'Quick messages',
      typeMessageTab: 'Type a message',
      signCameraTab: 'Sign camera · Demo',
      featuredHeading: 'Common requests',
      moreMessagesHeading: 'More messages',
      typeLabel: 'Write your message',
      typePlaceholder: 'Type here in English or Hindi…',
      clearText: 'Clear',
      reviewButton: 'Review message',
      emptyWarning: 'Please enter a message before reviewing.',
    },
    review: {
      heading: 'Review your message',
      draftStatus: 'Draft — not sent yet',
      editorLabel: 'Message to send',
      resetPrompt: 'Reset message',
      backButton: 'Back',
      sendButton: 'Send message',
      sendingButton: 'Sending…',
      retrySendButton: 'Try sending again',
      sendErrorMessage:
        'Message couldn’t be sent right now. Your draft is still here—please try again.',
    },
    exchange: {
      heading: 'Conversation',
      youLabel: 'You',
      workerLabel: 'Support Worker',
      demoReplyLabel: 'Demo reply',
      waitingIndicator: (pendingCount) =>
        pendingCount > 1
          ? `Waiting for ${pendingCount} support worker replies…`
          : 'Waiting for support worker reply…',
      messageWaitingLabel: 'Waiting for reply…',
      receivedAtDeskLabel: 'Received by desk',
      replyFailedStatus:
        'No reply received. Delivery couldn’t be confirmed—nothing was resent automatically.',
      reviewAgainButton: 'Review to send again',
      quickMessagesButton: 'Quick messages',
      typeMessageButton: 'Type a message',
      cameraButton: 'Sign camera · Demo',
      clearSessionButton: 'Clear & end conversation',
      confirmClearTitle:
        'Clear and end this conversation? All messages will be erased from both screens and relay memory, and any active camera will stop.',
      confirmClearAction: 'Confirm clear & end',
      cancelClearAction: 'Keep conversation',
      sessionEndedNotice:
        'Conversation cleared and ended. All messages were erased from this session and relay memory.',
      startNewSessionButton: 'Start new random session',
      emptyState: 'No messages yet. Pick a quick message or type one to begin.',
      translatedTag: 'Translated',
      machineTranslatedTag:
        'Automatic translation · may not be exact. Ask if anything is unclear.',
      originalLabel: 'Original',
      translationFailed:
        'Translation isn’t available right now. Showing the original message. You can ask for an interpreter or for a written reply.',
      outgoingTranslatedTag: 'Translated for the desk',
      outgoingMachineTag:
        'Desk sees an automatic translation · may not be exact',
      outgoingTranslationFailed:
        'Not translated. The desk received only your original message. If they can’t read it, ask for an interpreter or choose a quick message.',
    },
    session: {
      liveBadge: (sessionId) => `Live · ${sessionId}`,
      joinToggle: 'Join live desk session',
      inputLabel: 'Session code',
      inputPlaceholder: 'e.g. u-7k4m-9p2x-3q8n',
      joinButton: 'Join session',
      newRandomButton: 'New random session',
      copyWorkerLinkButton: 'Copy desk link',
      copiedLinkFeedback: 'Desk link copied',
      randomCodeNote:
        'Random codes reduce accidental collisions on a local desk, but do not replace full authentication.',
      leaveButton: 'Use mock demo',
    },
    camera: {
      heading: 'Sign camera · Demo',
      demoBadge: 'Simulated preview',
      viewfinderLabel: 'Simulated signing frame — no live video leaves this device',
      idleHint: 'Test what happens when a sign cannot be recognized clearly.',
      scanningLabel: 'Checking sign…',
      startDemoButton: 'Run camera demo',
      retryDemoButton: 'Try demo again',
      backButton: 'Back',
      uncertainMessage: 'We couldn’t recognize that sign. Nothing was sent.',
      choosePromptButton: 'Choose visual prompts',
      typeOwnButton: 'Type a message',
    },
    footerNote: 'Project Unheard · In-memory session for support centre visitors',
  },
  hi: {
    skipToMain: 'मुख्य सामग्री पर जाएँ',
    brandName: 'प्रोजेक्ट अनहर्ड',
    brandSubtitle: 'आगंतुक डेस्क',
    languageLabel: 'भाषा चुनें',
    englishLabel: 'English',
    hindiLabel: 'हिन्दी',
    steps: {
      compose: '1. संदेश',
      review: '2. जाँचें',
      exchange: '3. उत्तर',
    },
    viewThreadButton: 'बातचीत',
    compose: {
      heading: 'हम आपकी बातचीत में कैसे मदद कर सकते हैं?',
      subline: 'भेजने से पहले आप हर संदेश को जाँच और बदल सकते हैं।',
      entryNavLabel: 'बातचीत का तरीका चुनें',
      quickMessagesTab: 'त्वरित संदेश',
      typeMessageTab: 'संदेश लिखें',
      signCameraTab: 'साइन कैमरा · डेमो',
      featuredHeading: 'मुख्य अनुरोध',
      moreMessagesHeading: 'अन्य संदेश',
      typeLabel: 'अपना संदेश लिखें',
      typePlaceholder: 'हिन्दी या अंग्रेज़ी में यहाँ लिखें…',
      clearText: 'मिटाएँ',
      reviewButton: 'संदेश जाँचें',
      emptyWarning: 'जाँचने से पहले कृपया एक संदेश लिखें।',
    },
    review: {
      heading: 'अपना संदेश जाँचें',
      draftStatus: 'ड्राफ़्ट — अभी भेजा नहीं गया',
      editorLabel: 'भेजने वाला संदेश',
      resetPrompt: 'मूल संदेश वापस लाएँ',
      backButton: 'वापस',
      sendButton: 'संदेश भेजें',
      sendingButton: 'भेजा जा रहा है…',
      retrySendButton: 'फिर से भेजें',
      sendErrorMessage:
        'यह संदेश अभी भेजा नहीं जा सका। आपका ड्राफ़्ट यहाँ सुरक्षित है—कृपया फिर से प्रयास करें।',
    },
    exchange: {
      heading: 'बातचीत',
      youLabel: 'आप',
      workerLabel: 'सहायता कर्मी',
      demoReplyLabel: 'डेमो उत्तर',
      waitingIndicator: (pendingCount) =>
        pendingCount > 1
          ? `${pendingCount} उत्तरों की प्रतीक्षा है…`
          : 'सहायता कर्मी के उत्तर की प्रतीक्षा है…',
      messageWaitingLabel: 'उत्तर की प्रतीक्षा है…',
      receivedAtDeskLabel: 'डेस्क तक पहुँचा',
      replyFailedStatus:
        'कोई उत्तर नहीं मिला। संदेश पहुँचने की पुष्टि नहीं हो सकी—अपने आप दोबारा नहीं भेजा गया।',
      reviewAgainButton: 'दोबारा भेजने के लिए जाँचें',
      quickMessagesButton: 'त्वरित संदेश',
      typeMessageButton: 'संदेश लिखें',
      cameraButton: 'साइन कैमरा · डेमो',
      clearSessionButton: 'बातचीत मिटाएँ और समाप्त करें',
      confirmClearTitle:
        'क्या आप इस बातचीत को मिटाकर समाप्त करना चाहते हैं? दोनों स्क्रीन और अस्थायी रिले मेमोरी से सभी संदेश हट जाएँगे, और चालू कैमरा बंद हो जाएगा।',
      confirmClearAction: 'मिटाएँ और समाप्त करें',
      cancelClearAction: 'बातचीत जारी रखें',
      sessionEndedNotice:
        'बातचीत मिटाकर समाप्त कर दी गई है। इस सत्र और रिले मेमोरी से सभी संदेश हटा दिए गए हैं।',
      startNewSessionButton: 'नया रैंडम सत्र शुरू करें',
      emptyState: 'अभी कोई संदेश नहीं है। शुरू करने के लिए त्वरित संदेश चुनें या लिखें।',
      translatedTag: 'अनुवादित',
      machineTranslatedTag:
        'स्वचालित अनुवाद · पूरी तरह सही न हो। कुछ स्पष्ट न हो तो पूछें।',
      originalLabel: 'मूल संदेश',
      translationFailed:
        'अभी अनुवाद उपलब्ध नहीं है। मूल संदेश दिखाया गया है। आप दुभाषिए या लिखित उत्तर के लिए कह सकते हैं।',
      outgoingTranslatedTag: 'डेस्क के लिए अनुवादित',
      outgoingMachineTag: 'डेस्क को स्वचालित अनुवाद दिखा · पूरी तरह सही न हो',
      outgoingTranslationFailed:
        'अनुवाद नहीं हुआ। डेस्क को केवल आपका मूल संदेश मिला। अगर वे इसे न पढ़ सकें, तो दुभाषिए के लिए कहें या त्वरित संदेश चुनें।',
    },
    session: {
      liveBadge: (sessionId) => `लाइव · ${sessionId}`,
      joinToggle: 'लाइव डेस्क सत्र से जुड़ें',
      inputLabel: 'सत्र कोड',
      inputPlaceholder: 'उदा. u-7k4m-9p2x-3q8n',
      joinButton: 'सत्र से जुड़ें',
      newRandomButton: 'नया रैंडम सत्र',
      copyWorkerLinkButton: 'डेस्क लिंक कॉपी करें',
      copiedLinkFeedback: 'डेस्क लिंक कॉपी हो गया',
      randomCodeNote:
        'रैंडम कोड स्थानीय डेस्क पर गलती से टकराव कम करते हैं, लेकिन पूर्ण प्रमाणीकरण का विकल्प नहीं हैं।',
      leaveButton: 'डेमो मोड पर जाएँ',
    },
    camera: {
      heading: 'साइन कैमरा · डेमो',
      demoBadge: 'सिम्युलेटेड प्रीव्यू',
      viewfinderLabel: 'सिम्युलेटेड साइन फ़्रेम — कोई लाइव वीडियो डिवाइस से बाहर नहीं जाता',
      idleHint: 'देखें कि संकेत स्पष्ट न होने पर क्या होता है।',
      scanningLabel: 'संकेत जाँचा जा रहा है…',
      startDemoButton: 'कैमरा डेमो चलाएँ',
      retryDemoButton: 'फिर से आज़माएँ',
      backButton: 'वापस',
      uncertainMessage: 'हम उस संकेत को पहचान नहीं सके। कुछ भी भेजा नहीं गया।',
      choosePromptButton: 'चित्र संदेश चुनें',
      typeOwnButton: 'संदेश लिखें',
    },
    footerNote: 'प्रोजेक्ट अनहर्ड · सहायता केंद्र आगंतुकों के लिए अस्थायी सत्र',
  },
};
