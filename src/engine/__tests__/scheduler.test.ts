import { describe, expect, it } from 'vitest';
import { State } from 'ts-fsrs';
import {
  applyReview,
  computeSessionRating,
  getDailyNewAllowance,
  isCardMastered,
  type SessionOutcome,
} from '../scheduler';
import { DEFAULT_SETTINGS, type ProgressRecord } from '../../types';

const baseOutcome: SessionOutcome = {
  dontKnow: false,
  usedReveal: false,
  usedTranslation: false,
  hadHardError: false,
  hadTypo: false,
};

describe('FSRS scheduler engine', () => {
  it('maps session outcomes to the agreed ratings', () => {
    expect(computeSessionRating(baseOutcome)).toEqual({
      rating: 'Good',
      fsrsGrade: 3,
      requeueInSession: false,
    });

    // 1-letter typo warning alone never downgrades Good
    expect(computeSessionRating({ ...baseOutcome, hadTypo: true }).rating).toBe('Good');

    // Arabic translation hint -> Hard
    expect(computeSessionRating({ ...baseOutcome, usedTranslation: true }).rating).toBe('Hard');

    // Hard error (>1 letter) then success -> Hard
    expect(computeSessionRating({ ...baseOutcome, hadHardError: true }).rating).toBe('Hard');

    // Reveal button ("فرجيني") -> Again
    expect(computeSessionRating({ ...baseOutcome, usedReveal: true })).toEqual({
      rating: 'Again',
      fsrsGrade: 1,
      requeueInSession: false,
    });

    // "ما عرفتها" -> Again and returns in the same session
    expect(computeSessionRating({ ...baseOutcome, dontKnow: true })).toEqual({
      rating: 'Again',
      fsrsGrade: 1,
      requeueInSession: true,
    });
  });

  it('schedules next due date forward on Good and persists laps on Again', () => {
    const t0 = new Date('2026-12-23T10:00:00.000Z');
    const first = applyReview('save_v_1', undefined, baseOutcome, t0);
    expect(first.decision.rating).toBe('Good');
    expect(Date.parse(first.record.fsrs.due)).toBeGreaterThan(t0.getTime());
    expect(first.record.firstCorrectAt).toBe(t0.toISOString());

    const lapse = applyReview(
      'save_v_1',
      first.record,
      { ...baseOutcome, dontKnow: true },
      new Date('2026-12-24T10:00:00.000Z')
    );
    expect(lapse.decision.rating).toBe('Again');
    expect(lapse.record.lapses).toBe(1);
    expect(lapse.record.firstCorrectAt).toBeUndefined();
  });

  it('marks a card mastered only after spaced reviews spanning >= 14 days', () => {
    const notMastered: ProgressRecord = {
      cardId: 'book_v_1',
      updatedAt: '2026-12-23T10:00:00.000Z',
      firstCorrectAt: '2026-12-20T10:00:00.000Z',
      lastReviewAt: '2026-12-23T10:00:00.000Z',
      lastRating: 'Good',
      lapses: 0,
      fsrs: {
        due: '2026-12-30T10:00:00.000Z',
        stability: 5,
        difficulty: 5,
        elapsed_days: 3,
        scheduled_days: 7,
        reps: 2,
        lapses: 0,
        state: State.Review,
      },
    };
    expect(isCardMastered(notMastered)).toBe(false);

    const masteredByInterval: ProgressRecord = {
      ...notMastered,
      fsrs: { ...notMastered.fsrs, scheduled_days: 15, reps: 3 },
    };
    expect(isCardMastered(masteredByInterval)).toBe(true);

    // If user later fails with Again, card is no longer mastered
    expect(isCardMastered({ ...masteredByInterval, lastRating: 'Again' })).toBe(false);
  });

  it('reduces and stops new words based on due review thresholds', () => {
    expect(getDailyNewAllowance(0, DEFAULT_SETTINGS)).toBe(10);
    expect(getDailyNewAllowance(60, DEFAULT_SETTINGS)).toBe(10);
    expect(getDailyNewAllowance(61, DEFAULT_SETTINGS)).toBe(5);
    expect(getDailyNewAllowance(90, DEFAULT_SETTINGS)).toBe(5);
    expect(getDailyNewAllowance(91, DEFAULT_SETTINGS)).toBe(0);

    // Respects custom user settings
    expect(
      getDailyNewAllowance(45, {
        dailyNewLimit: 12,
        reviewCapReduce: 40,
        reviewCapStop: 70,
      })
    ).toBe(5);
    expect(
      getDailyNewAllowance(75, {
        dailyNewLimit: 12,
        reviewCapReduce: 40,
        reviewCapStop: 70,
      })
    ).toBe(0);
  });
});
