import type { ConversationMessage } from '../types/communication';

let workerSeq = 0;

function formatWorkerTime(): string {
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function nextId(prefix: string): string {
  workerSeq += 1;
  return `${prefix}-${Date.now()}-${workerSeq}`;
}

/**
 * Local mock seed for the Support Worker Desk (`/worker`).
 * Kept separate from visitor state so backend relay and translation
 * can be wired in here later without changing the UI structure.
 */
export function createInitialWorkerThread(): ConversationMessage[] {
  return [
    {
      id: nextId('incoming-visitor'),
      sender: 'visitor',
      text: 'I’d like to speak with you alone.',
      timestamp: formatWorkerTime(),
      source: 'prompt',
      promptId: 'speak-alone',
      isSimulated: true,
      locale: 'en',
    },
  ];
}

export function createWorkerReplyMessage(text: string): ConversationMessage {
  return {
    id: nextId('worker-reply'),
    sender: 'support-worker',
    text: text.trim(),
    timestamp: formatWorkerTime(),
    isSimulated: false,
    locale: 'en',
  };
}
