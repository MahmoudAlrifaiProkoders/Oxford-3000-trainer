import { describe, expect, it } from 'vitest';
import { buildDailyPlan, getFirstLetterHint } from '../dailyPlan';
import { DEFAULT_SETTINGS, type PlacementRecord, type ProgressRecord, type WordCard } from '../../types';

function makeCard(id: string, word: string, level: 'A1' | 'A2' = 'A1'): WordCard {
  return {
    id,
    word,
    altSpellings: [],
    pos: ['n'],
    level,
    senseOrder: 1,
    ipa: '/test/',
    arabic: 'اختبار',
    definitionEn: 'test',
    exampleEn: 'test',
    verified: true,
  };
}

function makeDueProgress(cardId: string, dueIso: string): ProgressRecord {
  return {
    cardId,
    updatedAt: dueIso,
    lapses: 0,
    lastRating: 'Good',
    fsrs: {
      due: dueIso,
      stability: 2,
      difficulty: 5,
      elapsed_days: 1,
      scheduled_days: 1,
      reps: 1,
      lapses: 0,
      state: 2,
    },
  };
}

describe('dailyPlan and placement engine', () => {
  const now = new Date('2026-12-23T12:00:00.000Z');

  it('pauses new words during placement test days while keeping reviews running', () => {
    const cards = [makeCard('c1', 'apple'), makeCard('c2', 'ball'), makeCard('c3', 'cat')];
    const progress = new Map<string, ProgressRecord>([
      ['c1', makeDueProgress('c1', '2026-12-22T12:00:00.000Z')],
    ]);
    const placement = new Map<string, PlacementRecord>([
      ['c2', { cardId: 'c2', status: 'study', testedAt: now.toISOString() }],
    ]);

    const plan = buildDailyPlan(cards, progress, placement, DEFAULT_SETTINGS, now);
    expect(plan.placementInProgress).toBe(true);
    expect(plan.reviewCards.map((c) => c.id)).toEqual(['c1']);
    expect(plan.allowedNewCount).toBe(0);
    expect(plan.newCards).toEqual([]);
  });

  it('excludes skipped cards and prioritizes study cards once placement finishes', () => {
    const cards = [makeCard('c1', 'apple'), makeCard('c2', 'ball'), makeCard('c3', 'cat')];
    const placement = new Map<string, PlacementRecord>([
      ['c1', { cardId: 'c1', status: 'skipped', testedAt: now.toISOString() }],
      ['c2', { cardId: 'c2', status: 'study', testedAt: now.toISOString() }],
      ['c3', { cardId: 'c3', status: 'skipped', testedAt: now.toISOString() }],
    ]);

    const plan = buildDailyPlan(cards, new Map(), placement, DEFAULT_SETTINGS, now);
    expect(plan.placementInProgress).toBe(false);
    expect(plan.newCards.map((c) => c.id)).toEqual(['c2']);
    expect(plan.placementSkippedCount).toBe(2);
    expect(plan.placementStudyCount).toBe(1);
  });

  it('distributes backlog over multiple days and pauses new words when due > reviewCapStop', () => {
    const cards = Array.from({ length: 120 }, (_, i) => makeCard(`c${i}`, `word${i}`));
    const progress = new Map<string, ProgressRecord>();
    const placement = new Map<string, PlacementRecord>();
    for (let i = 0; i < 120; i++) {
      progress.set(`c${i}`, makeDueProgress(`c${i}`, '2026-12-20T12:00:00.000Z'));
      placement.set(`c${i}`, { cardId: `c${i}`, status: 'study', testedAt: now.toISOString() });
    }

    const plan = buildDailyPlan(cards, progress, placement, DEFAULT_SETTINGS, now);
    expect(plan.backlogDistributed).toBe(true);
    expect(plan.reviewCards).toHaveLength(60); // capped at reviewCapReduce
    expect(plan.backlogDays).toBe(2);
    expect(plan.newCards).toEqual([]);
  });

  it('formats first-letter hints cleanly including "a, an"', () => {
    expect(getFirstLetterHint('a, an')).toBe('a أو an');
    expect(getFirstLetterHint('bank')).toBe('b');
    expect(getFirstLetterHint('April')).toBe('A');
  });

  it('shows newly merged batch words in placement without losing prior progress', () => {
    // Batch 1 already tested & studied
    const batch1 = [makeCard('b1_1', 'apple'), makeCard('b1_2', 'ball')];
    const progress = new Map<string, ProgressRecord>([
      ['b1_2', makeDueProgress('b1_2', '2026-12-22T12:00:00.000Z')],
    ]);
    const placement = new Map<string, PlacementRecord>([
      ['b1_1', { cardId: 'b1_1', status: 'skipped', testedAt: now.toISOString() }],
      ['b1_2', { cardId: 'b1_2', status: 'study', testedAt: now.toISOString() }],
    ]);

    // Before batch 2 arrives, placement is complete
    const before = buildDailyPlan(batch1, progress, placement, DEFAULT_SETTINGS, now);
    expect(before.placementInProgress).toBe(false);
    expect(before.placementRemaining).toEqual([]);

    // Now batch 2 is merged into the card list
    const batch2 = [makeCard('b2_1', 'breakfast'), makeCard('b2_2', 'bridge')];
    const combined = [...batch1, ...batch2];

    const after = buildDailyPlan(combined, progress, placement, DEFAULT_SETTINGS, now);
    // Only batch 2 cards appear as untested in placement
    expect(after.placementInProgress).toBe(true);
    expect(after.placementRemaining.map((c) => c.id)).toEqual(['b2_1', 'b2_2']);
    // Prior progress and placement results remain intact
    expect(after.placementSkippedCount).toBe(1);
    expect(after.placementStudyCount).toBe(1);
    expect(after.reviewCards.map((c) => c.id)).toEqual(['b1_2']);
    // New words pause while testing the new batch
    expect(after.newCards).toEqual([]);
  });
});
