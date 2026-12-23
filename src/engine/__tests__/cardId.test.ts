import { describe, expect, it } from 'vitest';
import rawData from '../../../oxford-3000-raw.json';
import { buildCardId } from '../cardId';
import type { CEFRLevel } from '../../types';

interface RawEntry {
  word: string;
  level: CEFRLevel;
  pos: string[];
  homograph?: number;
  senseNote?: string;
}

describe('card ID generator', () => {
  it('distinguishes homographs, senseNotes, levels, and parts of speech', () => {
    const bankMoney = buildCardId({
      word: 'bank',
      level: 'A1',
      pos: ['n'],
      senseNote: 'money',
    });
    const bankRiver = buildCardId({
      word: 'bank',
      level: 'B1',
      pos: ['n'],
      senseNote: 'river',
    });
    const closeVerb = buildCardId({
      word: 'close',
      level: 'A1',
      pos: ['v'],
      homograph: 1,
    });
    const closeAdj = buildCardId({
      word: 'close',
      level: 'A2',
      pos: ['adj'],
      homograph: 2,
    });
    const tear1 = buildCardId({
      word: 'tear',
      level: 'B2',
      pos: ['v', 'n'],
      homograph: 1,
    });
    const tear2 = buildCardId({
      word: 'tear',
      level: 'B2',
      pos: ['n'],
      homograph: 2,
    });

    const ids = new Set([bankMoney, bankRiver, closeVerb, closeAdj, tear1, tear2]);
    expect(ids.size).toBe(6);
  });

  it('is deterministic regardless of POS order', () => {
    const a = buildCardId({ word: 'answer', level: 'A1', pos: ['n', 'v'] });
    const b = buildCardId({ word: 'answer', level: 'A1', pos: ['v', 'n'] });
    expect(a).toBe(b);
  });

  it('produces zero duplicate IDs across all 3,308 Oxford 3000 entries', () => {
    const entries = rawData.entries as RawEntry[];
    const seen = new Map<string, RawEntry>();
    const duplicates: Array<{ id: string; a: RawEntry; b: RawEntry }> = [];

    for (const entry of entries) {
      const id = buildCardId({
        word: entry.word,
        level: entry.level,
        pos: entry.pos,
        homograph: entry.homograph,
        senseNote: entry.senseNote,
        senseOrder: 1,
      });
      if (seen.has(id)) {
        duplicates.push({ id, a: seen.get(id)!, b: entry });
      } else {
        seen.set(id, entry);
      }
    }

    expect(duplicates).toEqual([]);
    expect(seen.size).toBe(entries.length);
  });
});
