import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFirstLetterHint } from '../engine/dailyPlan';
import {
  checkSpelling,
  getAcceptedAnswers,
  getWordSlots,
  stripDividers,
} from '../engine/spelling';
import type { PlacementStatus, WordCard } from '../types';

interface PlacementCardViewProps {
  card: WordCard;
  hasOverride: boolean;
  onResult: (status: PlacementStatus, hadTypo: boolean) => void;
  onFlagError: () => void;
}

export function PlacementCardView({
  card,
  hasOverride,
  onResult,
  onFlagError,
}: PlacementCardViewProps) {
  const [typed, setTyped] = useState('');
  const [phase, setPhase] = useState<'input' | 'feedback'>('input');
  const [feedback, setFeedback] = useState<{
    status: PlacementStatus;
    hadTypo: boolean;
    message: string;
    tone: 'ok' | 'warn' | 'bad';
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const boxWrapRef = useRef<HTMLLabelElement | null>(null);

  const acceptedAnswers = useMemo(
    () => getAcceptedAnswers(card.word, card.altSpellings),
    [card.word, card.altSpellings]
  );

  const displayTarget = card.word;
  const firstLetter = useMemo(() => getFirstLetterHint(card.word), [card.word]);
  const wordSlots = useMemo(() => getWordSlots(acceptedAnswers[0] ?? card.word), [acceptedAnswers, card.word]);
  const hasDividers = useMemo(() => wordSlots.some((s) => s.type === 'fixed'), [wordSlots]);

  useEffect(() => {
    setTyped('');
    setPhase('input');
    setFeedback(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [card.id]);

  const handleCheck = useCallback(() => {
    if (phase !== 'input' || !typed.trim()) return;
    const res = checkSpelling(typed, acceptedAnswers);

    if (res.status === 'correct') {
      setFeedback({
        status: 'skipped',
        hadTypo: false,
        message: 'صح — ستُتخطّى هذه الكلمة.',
        tone: 'ok',
      });
      setPhase('feedback');
      window.setTimeout(() => onResult('skipped', false), 550);
      return;
    }

    if (res.status === 'typo') {
      setFeedback({
        status: 'skipped',
        hadTypo: true,
        message: `قريبة جداً (تنبيه حرف) — ستُتخطّى. الصحيح: ${res.expected}`,
        tone: 'warn',
      });
      setPhase('feedback');
      return;
    }

    setFeedback({
      status: 'study',
      hadTypo: false,
      message: 'ستُضاف إلى قائمة الدراسة.',
      tone: 'bad',
    });
    setPhase('feedback');
  }, [phase, typed, acceptedAnswers, onResult]);

  const handleDontKnow = useCallback(() => {
    if (phase !== 'input') return;
    setFeedback({
      status: 'study',
      hadTypo: false,
      message: 'ستُضاف إلى قائمة الدراسة.',
      tone: 'bad',
    });
    setPhase('feedback');
  }, [phase]);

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
    <section className={`card ${feedback?.tone === 'ok' ? 'is-ok' : ''}`}>
      <div className="card-top-row">
        <span className="badge">
          اختبار المستوى · {card.pos.join(' / ')}
          {hasOverride ? ' · معدّلة' : ''}
        </span>
        <button type="button" className="icon-btn ghost" onClick={onFlagError}>
          في غلط
        </button>
      </div>

      <div className="card-scroll centered">
        <p className="mute" style={{ margin: 0 }}>
          اكتب الكلمة الإنجليزية المناسبة:
        </p>

        <h1 className="word-display" style={{ direction: 'rtl', fontSize: 'clamp(1.6rem, 7vw, 2.1rem)' }}>
          {card.arabic}
        </h1>

        <div className="btn-row">
          <span className="badge">النوع: {card.pos.join(' / ')}</span>
          <span className="badge">
            أول حرف: <bdi dir="ltr">{firstLetter}</bdi>
          </span>
        </div>

        {phase === 'input' ? (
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
                  boxWrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
        ) : (
          <div style={{ marginTop: '0.5rem' }}>
            <p className="word-display" style={{ fontSize: '2rem' }}>
              {displayTarget}
            </p>
            <p className="ipa">{card.ipa}</p>
            {feedback && (
              <p
                className={
                  feedback.tone === 'ok'
                    ? 'ok-text'
                    : feedback.tone === 'warn'
                      ? 'warn-text'
                      : 'bad-text'
                }
              >
                {feedback.message}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="card-foot">
        {phase === 'input' ? (
          <>
            <button type="button" className="btn primary" onClick={handleCheck}>
              تحقّق
            </button>
            <button type="button" className="btn" onClick={handleDontKnow}>
              ما أعرفها
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={() => feedback && onResult(feedback.status, feedback.hadTypo)}
          >
            التالي
          </button>
        )}
      </div>
    </section>
  );
}
