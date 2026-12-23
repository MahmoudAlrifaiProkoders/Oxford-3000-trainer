import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkSpelling,
  getAcceptedAnswers,
  getWordSlots,
  stripDividers,
} from '../engine/spelling';
import type { SessionOutcome } from '../engine/scheduler';
import { listenForPronunciation, speakWord } from '../engine/speech';
import type { WordCard } from '../types';

interface WordCardViewProps {
  card: WordCard;
  isNewCard: boolean;
  onComplete: (outcome: SessionOutcome) => void;
  onFlagError: () => void;
  hasOverride: boolean;
}

type CardStep = 0 | 1 | 2;

export function WordCardView({
  card,
  isNewCard,
  onComplete,
  onFlagError,
  hasOverride,
}: WordCardViewProps) {
  // New cards: 0 (Recognize) -> 1 (Recall) -> 2 (Type from audio)
  // Review cards: 1 (Recall) -> 2 (Type from audio)
  const initialStep: CardStep = isNewCard ? 0 : 1;
  const [step, setStep] = useState<CardStep>(initialStep);
  const [hintLevel, setHintLevel] = useState<number>(0);
  const [typed, setTyped] = useState<string>('');
  const [feedback, setFeedback] = useState<{
    kind: 'idle' | 'ok' | 'typo' | 'wrong' | 'revealed' | 'mic';
    message: string;
    highlightWord?: string;
    diffIndex?: number;
  }>({ kind: 'idle', message: '' });
  const [isCelebrating, setIsCelebrating] = useState(false);

  // Outcome flags accumulated for FSRS grading
  const outcomeRef = useRef<SessionOutcome>({
    dontKnow: false,
    usedReveal: false,
    usedTranslation: false,
    hadHardError: false,
    hadTypo: false,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const boxWrapRef = useRef<HTMLLabelElement | null>(null);
  const stopMicRef = useRef<(() => void) | null>(null);
  const busyRef = useRef(false);

  const acceptedAnswers = useMemo(
    () => getAcceptedAnswers(card.word, card.altSpellings),
    [card.word, card.altSpellings]
  );

  const displayTarget = acceptedAnswers[0] ?? card.word;
  const wordSlots = useMemo(() => getWordSlots(displayTarget), [displayTarget]);
  const hasDividers = useMemo(
    () => wordSlots.some((s) => s.type === 'fixed'),
    [wordSlots]
  );

  // Reset state whenever card changes
  useEffect(() => {
    stopMicRef.current?.();
    stopMicRef.current = null;
    setStep(isNewCard ? 0 : 1);
    setHintLevel(0);
    setTyped('');
    setFeedback({ kind: 'idle', message: '' });
    setIsCelebrating(false);
    busyRef.current = false;
    outcomeRef.current = {
      dontKnow: false,
      usedReveal: false,
      usedTranslation: false,
      hadHardError: false,
      hadTypo: false,
    };
  }, [card.id, isNewCard]);

  // Cleanup active mic on unmount
  useEffect(() => {
    return () => {
      stopMicRef.current?.();
    };
  }, []);

  // Auto-play audio and focus spelling input when entering step 2
  useEffect(() => {
    if (step === 2) {
      speakWord(displayTarget, 0.9);
      const t = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 80);
      return () => window.clearTimeout(t);
    }
  }, [step, displayTarget]);

  const handleNextHint = useCallback(() => {
    setHintLevel((prev) => {
      if (prev >= 4) return prev;
      const next = prev + 1;
      if (next === 1) speakWord(displayTarget, 0.9);
      if (next === 4) outcomeRef.current.usedTranslation = true;
      return next;
    });
  }, [displayTarget]);

  const handleDontKnow = useCallback(() => {
    outcomeRef.current.dontKnow = true;
    outcomeRef.current.usedTranslation = true;
    setHintLevel(4);
  }, []);

  const goToStep = useCallback((next: CardStep) => {
    stopMicRef.current?.();
    stopMicRef.current = null;
    setFeedback({ kind: 'idle', message: '' });
    setTyped('');
    setStep(next);
  }, []);

  const handleCheck = useCallback(() => {
    if (busyRef.current) return;
    const raw = typed;
    if (!raw.trim()) return;

    const result = checkSpelling(raw, acceptedAnswers);

    if (result.status === 'correct') {
      busyRef.current = true;
      setIsCelebrating(true);
      setFeedback({ kind: 'ok', message: 'صح ✓' });
      const finalOutcome = { ...outcomeRef.current };
      window.setTimeout(() => {
        busyRef.current = false;
        onComplete(finalOutcome);
      }, 650);
      return;
    }

    if (result.status === 'typo') {
      outcomeRef.current.hadTypo = true;
      setFeedback({
        kind: 'typo',
        message: 'قريبة جداً! انتبه لهذا الحرف واكتبها مرة ثانية.',
        highlightWord: stripDividers(result.expected),
        diffIndex: result.diffIndex,
      });
    } else {
      outcomeRef.current.hadHardError = true;
      setFeedback({
        kind: 'wrong',
        message: 'مو هي، اسمعها وجرّب كمان مرة.',
      });
    }

    setTyped('');
    inputRef.current?.focus();
  }, [typed, acceptedAnswers, onComplete]);

  const handleReveal = useCallback(() => {
    outcomeRef.current.usedReveal = true;
    setFeedback({
      kind: 'revealed',
      message: 'اكتبها الآن مرة ثانية لتثبيتها.',
      highlightWord: displayTarget,
    });
    setTyped('');
    inputRef.current?.focus();
  }, [displayTarget]);

  const handleMic = useCallback(() => {
    stopMicRef.current?.();
    stopMicRef.current = listenForPronunciation(acceptedAnswers, {
      onStatus: (message, tone) => {
        setFeedback({
          kind: tone === 'ok' ? 'ok' : tone === 'warn' ? 'typo' : 'mic',
          message,
        });
      },
      onEnd: () => {
        stopMicRef.current = null;
      },
    });
  }, [acceptedAnswers]);

  // Desktop keyboard shortcuts: R = normal audio, S = slow audio, H = hint (step 2)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.altKey || e.ctrlKey || e.metaKey) return;

      if (!isTyping) {
        if (e.key.toLowerCase() === 'r') {
          e.preventDefault();
          speakWord(displayTarget, 0.9);
        } else if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          speakWord(displayTarget, 0.55);
        } else if (step === 1 && e.key.toLowerCase() === 'h' && hintLevel < 4) {
          e.preventDefault();
          handleNextHint();
        } else if (e.key === 'Enter' && step === 0) {
          e.preventDefault();
          goToStep(1);
        } else if (e.key === 'Enter' && step === 1 && hintLevel === 4) {
          e.preventDefault();
          goToStep(2);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayTarget, step, hintLevel, handleNextHint, goToStep]);

  const typedLetters = stripDividers(typed);

  function renderLetterBoxes() {
    if (hasDividers) {
      return (
        <div className="boxes" aria-hidden="true">
          {wordSlots.map((slot, idx) => {
            if (slot.type === 'fixed') {
              return (
                <span key={`f-${idx}`} className="fixed">
                  {slot.char === ' ' ? '\u00a0' : slot.char}
                </span>
              );
            }
            const ch = typedLetters[slot.index] ?? '';
            return (
              <span key={`l-${idx}`} className={`cell ${ch ? '' : 'empty'}`}>
                {ch}
              </span>
            );
          })}
        </div>
      );
    }

    return (
      <div className="boxes" aria-hidden="true">
        {[...typedLetters].map((ch, idx) => (
          <span key={`c-${idx}`} className="cell">
            {ch}
          </span>
        ))}
        <span className="cell empty" />
      </div>
    );
  }

  return (
    <section className={`card ${isCelebrating ? 'is-ok' : ''}`}>
      <div className="card-top-row">
        <span className="badge">
          {card.level} · {card.pos.join(' / ')}
          {hasOverride ? ' · معدّلة' : ''}
        </span>
        <button type="button" className="icon-btn ghost" onClick={onFlagError}>
          في غلط
        </button>
      </div>

      {/* Step 0: Recognize (new words only) */}
      {step === 0 && (
        <>
          <div className="card-scroll centered">
            <h1 className="word-display">{displayTarget}</h1>
            <p className="ipa">{card.ipa}</p>
            <div className="btn-row">
              <button
                type="button"
                className="btn"
                onClick={() => speakWord(displayTarget, 0.9)}
              >
                🔊 اسمع
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => speakWord(displayTarget, 0.55)}
              >
                🐢 ببطء
              </button>
              <button type="button" className="btn" onClick={handleMic}>
                🎤 الفظها
              </button>
            </div>
            {feedback.message && (
              <p
                className={
                  feedback.kind === 'ok'
                    ? 'ok-text'
                    : feedback.kind === 'typo'
                      ? 'warn-text'
                      : 'mute'
                }
                style={{ fontSize: '0.9rem' }}
              >
                {feedback.message}
              </p>
            )}
            <p className="shortcut-hint">اختصارات: R سماع · S بطيء · Enter متابعة</p>
          </div>
          <div className="card-foot">
            <button type="button" className="btn primary" onClick={() => goToStep(1)}>
              تذكّر المعنى
            </button>
          </div>
        </>
      )}

      {/* Step 1: Recall meaning with 4 progressive hints */}
      {step === 1 && (
        <>
          <div className="card-scroll centered">
            <h1 className="word-display">{displayTarget}</h1>
            <p className="mute" style={{ margin: 0 }}>
              شو معناها؟
            </p>

            {hintLevel >= 1 && <div className="hint-box">🔊 تم تشغيل صوت الكلمة</div>}
            {hintLevel >= 2 && <div className="hint-box ltr">{card.exampleEn}</div>}
            {hintLevel >= 3 && <div className="hint-box ltr">{card.definitionEn}</div>}
            {hintLevel >= 4 && (
              <div className="hint-box">
                <strong>{card.arabic}</strong>
              </div>
            )}

            {hintLevel < 4 && (
              <div className="btn-row">
                <button type="button" className="btn" onClick={handleNextHint}>
                  💡 تلميح {hintLevel + 1} من 4
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => speakWord(displayTarget, 0.9)}
                >
                  🔊
                </button>
              </div>
            )}
            <p className="shortcut-hint">اختصارات: R سماع · S بطيء · H تلميح</p>
          </div>

          <div className="card-foot">
            {hintLevel < 4 ? (
              <>
                <button type="button" className="btn primary" onClick={() => goToStep(2)}>
                  تذكّرتها
                </button>
                <button type="button" className="btn" onClick={handleDontKnow}>
                  ما عرفتها
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={() => goToStep(2)}>
                اكتبها
              </button>
            )}
          </div>
        </>
      )}

      {/* Step 2: Spell from audio */}
      {step === 2 && (
        <>
          <div className="card-scroll centered">
            <p className="mute" style={{ margin: 0 }}>
              اكتب الكلمة اللي بتسمعها
            </p>
            <div className="btn-row">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  speakWord(displayTarget, 0.9);
                  inputRef.current?.focus();
                }}
              >
                🔊 اسمع
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  speakWord(displayTarget, 0.55);
                  inputRef.current?.focus();
                }}
              >
                🐢 ببطء
              </button>
            </div>

            <label
              ref={boxWrapRef}
              className="box-input-wrap"
              aria-label="حقل كتابة الكلمة"
            >
              <input
                ref={inputRef}
                className="box-hidden-input"
                type="text"
                dir="ltr"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onFocus={() => {
                  window.setTimeout(() => {
                    boxWrapRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }, 180);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCheck();
                  }
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                inputMode="text"
              />
              {renderLetterBoxes()}
            </label>

            {feedback.kind === 'ok' && <p className="ok-text">{feedback.message}</p>}

            {feedback.kind === 'typo' && (
              <div>
                <p className="warn-text">{feedback.message}</p>
                {feedback.highlightWord && (
                  <div className="boxes" aria-hidden="true">
                    {[...feedback.highlightWord].map((ch, idx) => (
                      <span
                        key={`h-${idx}`}
                        className={`cell ${idx === feedback.diffIndex ? 'typo' : ''}`}
                      >
                        {ch}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {feedback.kind === 'wrong' && <p className="bad-text">{feedback.message}</p>}

            {feedback.kind === 'revealed' && (
              <div>
                <p className="word-display" style={{ fontSize: '2rem' }}>
                  {feedback.highlightWord}
                </p>
                <p className="mute" style={{ margin: 0 }}>
                  {feedback.message}
                </p>
              </div>
            )}
          </div>

          <div className="card-foot">
            <button type="button" className="btn primary" onClick={handleCheck}>
              تحقّق
            </button>
            <button type="button" className="btn" onClick={handleReveal}>
              فرجيني
            </button>
          </div>
        </>
      )}
    </section>
  );
}
