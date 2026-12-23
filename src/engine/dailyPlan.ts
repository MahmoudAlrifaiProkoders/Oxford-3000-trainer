import { getDailyNewAllowance, isDueNow } from './scheduler';
import { normalizeText } from './spelling';
import type {
  AppSettings,
  PlacementRecord,
  ProgressRecord,
  WordCard,
} from '../types';

export const PLACEMENT_DAILY_BATCH = 100;

export interface DailyPlan {
  /** Reviews scheduled for today's session (capped if there is a large backlog) */
  reviewCards: WordCard[];
  /** Total cards currently due (before any backlog cap) */
  totalDueCount: number;
  /** True when backlog exceeds reviewCapStop and is distributed across days */
  backlogDistributed: boolean;
  /** Estimated number of days needed to clear today's due backlog */
  backlogDays: number;
  /** New cards to introduce today (0 during placement or when capped) */
  newCards: WordCard[];
  /** Number of new cards allowed today before filtering available pool */
  allowedNewCount: number;
  /** True while A1 placement test has untested entries */
  placementInProgress: boolean;
  /** Remaining untested A1 cards */
  placementRemaining: WordCard[];
  /** Counts for home overview */
  placementSkippedCount: number;
  placementStudyCount: number;
}

/**
 * Computes today's study plan following Sections 9 & 10:
 * - Reviews come first, sorted oldest-due first.
 * - If total due reviews exceed `reviewCapStop` (default 90), distribute the backlog
 *   across multiple days (capping today's review batch to `reviewCapReduce`) and pause new words.
 * - While placement test on A1 is still in progress, new words are paused (0), while reviews continue.
 * - Cards skipped in the placement test are excluded from the new-word study queue.
 * - Cards marked "study" in the placement test are queued before untested/later-level cards.
 */
export function buildDailyPlan(
  cards: WordCard[],
  progressMap: Map<string, ProgressRecord>,
  placementMap: Map<string, PlacementRecord>,
  settings: Pick<AppSettings, 'dailyNewLimit' | 'reviewCapReduce' | 'reviewCapStop'>,
  now: Date = new Date()
): DailyPlan {
  const a1Cards = cards.filter((c) => c.level === 'A1');
  const placementRemaining = a1Cards.filter((c) => !placementMap.has(c.id));
  const placementSkippedCount = a1Cards.filter(
    (c) => placementMap.get(c.id)?.status === 'skipped'
  ).length;
  const placementStudyCount = a1Cards.filter(
    (c) => placementMap.get(c.id)?.status === 'study'
  ).length;
  const placementInProgress = placementRemaining.length > 0;

  // Due reviews sorted oldest-due first
  const dueCards = cards
    .filter((c) => {
      const p = progressMap.get(c.id);
      return p ? isDueNow(p, now) : false;
    })
    .sort((a, b) => {
      const da = Date.parse(progressMap.get(a.id)!.fsrs.due);
      const db = Date.parse(progressMap.get(b.id)!.fsrs.due);
      return da - db;
    });

  const totalDueCount = dueCards.length;
  const backlogDistributed = totalDueCount > settings.reviewCapStop;
  const dailyReviewCap = Math.max(10, settings.reviewCapReduce);
  const reviewCards = backlogDistributed ? dueCards.slice(0, dailyReviewCap) : dueCards;
  const backlogDays = backlogDistributed
    ? Math.ceil(totalDueCount / dailyReviewCap)
    : totalDueCount > 0
      ? 1
      : 0;

  // No new words during placement test days or while clearing a backlog
  const allowedNewCount =
    placementInProgress || backlogDistributed
      ? 0
      : getDailyNewAllowance(totalDueCount, settings);

  // Build available new-card pool: prioritize placement "study" cards, exclude "skipped"
  const unstudiedPool = cards.filter((c) => {
    if (progressMap.has(c.id)) return false;
    const pl = placementMap.get(c.id);
    if (pl?.status === 'skipped') return false;
    return true;
  });

  const sortedNewPool = [...unstudiedPool].sort((a, b) => {
    const aStudy = placementMap.get(a.id)?.status === 'study' ? 0 : 1;
    const bStudy = placementMap.get(b.id)?.status === 'study' ? 0 : 1;
    return aStudy - bStudy;
  });

  const newCards = sortedNewPool.slice(0, allowedNewCount);

  return {
    reviewCards,
    totalDueCount,
    backlogDistributed,
    backlogDays,
    newCards,
    allowedNewCount,
    placementInProgress,
    placementRemaining,
    placementSkippedCount,
    placementStudyCount,
  };
}

/**
 * Returns the first-letter hint shown in the placement test.
 * For "a, an", hints either article cleanly.
 */
export function getFirstLetterHint(word: string): string {
  if (normalizeText(word) === 'a, an') {
    return 'a أو an';
  }
  const trimmed = word.trim();
  return trimmed ? trimmed[0] : '';
}
