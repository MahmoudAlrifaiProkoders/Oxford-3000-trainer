import { normalizeText } from './spelling';

export interface SpeechRecognitionCallbacks {
  onStatus: (message: string, tone: 'neutral' | 'ok' | 'warn') => void;
  onEnd?: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  [index: number]: SpeechRecognitionAlternativeLike;
  length: number;
}

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  maxAlternatives: number;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

/**
 * Pronounces an English word using en-US Web Speech API.
 */
export function speakWord(text: string, rate: number = 0.9): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    // Prefer an en-US voice if the browser exposes voices
    const voices = window.speechSynthesis.getVoices();
    const usVoice = voices.find((v) => v.lang.toLowerCase() === 'en-us');
    if (usVoice) utterance.voice = usVoice;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/**
 * Optional pronunciation helper using SpeechRecognition.
 * Clearly never claims to score pronunciation quality and never blocks progress.
 */
export function listenForPronunciation(
  acceptedAnswers: string[],
  callbacks: SpeechRecognitionCallbacks
): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onStatus('متصفحك لا يدعم التعرّف على الصوت. الفظها بصوتك وتابع.', 'neutral');
    return null;
  }

  const normalizedTargets = new Set(acceptedAnswers.map((a) => normalizeText(a)));
  const rec = new Ctor();
  rec.lang = 'en-US';
  rec.maxAlternatives = 3;
  rec.interimResults = false;

  callbacks.onStatus('عم أسمعك…', 'neutral');

  rec.onresult = (event) => {
    const first = event.results[0];
    if (!first) return;
    const heard: string[] = [];
    for (let i = 0; i < first.length; i++) {
      heard.push(normalizeText(first[i].transcript));
    }
    const matched = heard.some((h) => normalizedTargets.has(h));
    if (matched) {
      callbacks.onStatus('التقطت الكلمة بوضوح — تذكّر أن هذا تمرين مساعد فقط.', 'ok');
    } else {
      callbacks.onStatus(`سمعت: «${heard[0] ?? ''}» — يمكنك المحاولة مجدداً أو المتابعة.`, 'warn');
    }
  };

  rec.onerror = () => {
    callbacks.onStatus('المايك غير متاح حالياً. الفظها بصوتك وتابع.', 'neutral');
  };

  rec.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    rec.start();
    return () => {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if recognition already ended
      }
    };
  } catch {
    callbacks.onStatus('المايك غير متاح حالياً. الفظها بصوتك وتابع.', 'neutral');
    return null;
  }
}
