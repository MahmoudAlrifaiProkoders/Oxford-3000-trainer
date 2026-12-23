import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type {
  AppSettings,
  ProgressRecord,
  RatingLabel,
  SerializedFsrsCard,
} from '../types';

const scheduler = fsrs({ enable_fuzz: false });

export interface SessionOutcome {
  /** User pressed "ما عرفتها" in step 2 */
  dontKnow: boolean;
  /** User pressed "فرجيني" in step 3 */
  usedReveal: boolean;
  /** User requested hint 4 (Arabic translation) in step 2 */
  usedTranslation: boolean;
  /** User had an error of > 1 letter before eventually succeeding in step 3 */
  hadHardError: boolean;
  /** User had a 1-letter typo warning (never affects rating by itself) */
  hadTypo: boolean;
}

export interface ScheduledDecision {
  rating: RatingLabel;
  fsrsGrade: Grade;
  requeueInSession: boolean;
}

/**
 * Maps a card session outcome to the agreed FSRS rating:
 * - "ما عرفتها" (dontKnow) -> Again, and returns in the same session
 * - "فرجيني" (usedReveal) -> Again
 * - Error > 1 letter then success -> Hard
 * - Asked for Arabic translation -> Hard
 * - 1-letter typo warning -> does NOT affect rating
 * - Correct without translation -> Good
 */
export function computeSessionRating(outcome: SessionOutcome): ScheduledDecision {
  if (outcome.dontKnow) {
    return { rating: 'Again', fsrsGrade: Rating.Again, requeueInSession: true };
  }
  if (outcome.usedReveal) {
    return { rating: 'Again', fsrsGrade: Rating.Again, requeueInSession: false };
  }
  if (outcome.hadHardError || outcome.usedTranslation) {
    return { rating: 'Hard', fsrsGrade: Rating.Hard, requeueInSession: false };
  }
  return { rating: 'Good', fsrsGrade: Rating.Good, requeueInSession: false };
}

export function serializeFsrsCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

export function deserializeFsrsCard(raw: SerializedFsrsCard): Card {
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    elapsed_days: raw.elapsed_days,
    scheduled_days: raw.scheduled_days,
    reps: raw.reps,
    lapses: raw.lapses,
    state: raw.state as State,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  };
}

/**
 * Applies an FSRS review result and returns the updated ProgressRecord.
 */
export function applyReview(
  cardId: string,
  existing: ProgressRecord | undefined,
  outcome: SessionOutcome,
  now: Date = new Date()
): { record: ProgressRecord; decision: ScheduledDecision } {
  const decision = computeSessionRating(outcome);
  const baseCard = existing ? deserializeFsrsCard(existing.fsrs) : createEmptyCard(now);
  const result = scheduler.repeat(baseCard, now);
  const nextCard = result[decision.fsrsGrade].card;

  const isSuccess = decision.rating === 'Good' || decision.rating === 'Hard' || decision.rating === 'Easy';
  const nowIso = now.toISOString();

  const record: ProgressRecord = {
    cardId,
    fsrs: serializeFsrsCard(nextCard),
    updatedAt: nowIso,
    firstCorrectAt:
      decision.rating === 'Again'
        ? undefined
        : existing?.firstCorrectAt ?? (isSuccess ? nowIso : undefined),
    lastReviewAt: nowIso,
    lastRating: decision.rating,
    lapses: (existing?.lapses ?? 0) + (decision.rating === 'Again' ? 1 : 0),
  };

  return { record, decision };
}

/**
 * Determines whether a card counts as "mastered" (محفوظة):
 * - Last rating was not Again
 * - Card is in Review state with at least 2 successful reps
 * - Spaced interval >= 14 days (scheduled_days >= 14) OR elapsed span >= 14 days since firstCorrectAt
 */
export function isCardMastered(progress: ProgressRecord | undefined): boolean {
  if (!progress) return false;
  if (progress.lastRating === 'Again') return false;
  if (progress.fsrs.state !== State.Review) return false;
  if (progress.fsrs.reps < 2) return false;
  if (progress.fsrs.scheduled_days >= 14) return true;

  if (progress.firstCorrectAt && progress.lastReviewAt) {
    const start = Date.parse(progress.firstCorrectAt);
    const end = Date.parse(progress.lastReviewAt);
    const spanDays = (end - start) / (1000 * 60 * 60 * 24);
    if (spanDays >= 14) return true;
  }

  return false;
}

/**
 * Computes how many new words are allowed today based on due review count:
 * - Above reviewCapStop (default 90): 0 new words
 * - Above reviewCapReduce (default 60): min(5, dailyNewLimit)
 * - Otherwise: dailyNewLimit (default 10)
 */
export function getDailyNewAllowance(
  dueCount: number,
  settings: Pick<AppSettings, 'dailyNewLimit' | 'reviewCapReduce' | 'reviewCapStop'>
): number {
  if (dueCount > settings.reviewCapStop) return 0;
  if (dueCount > settings.reviewCapReduce) return Math.min(5, settings.dailyNewLimit);
  return settings.dailyNewLimit;
}

export function isDueNow(progress: ProgressRecord, now: Date = new Date()): boolean {
  return Date.parse(progress.fsrs.due) <= now.getTime();
}

export function countDueTomorrow(records: ProgressRecord[], now: Date = new Date()): number {
  const startOfTomorrow = new Date(now);
  startOfTomorrow.setHours(24, 0, 0, 0);
  const endOfTomorrow = new Date(startOfTomorrow);
  endOfTomorrow.setHours(24, 0, 0, 0);
  const startMs = startOfTomorrow.getTime();
  const endMs = endOfTomorrow.getTime();

  return records.filter((r) => {
    const dueMs = Date.parse(r.fsrs.due);
    return dueMs >= startMs && dueMs < endMs;
  }).length;
}
