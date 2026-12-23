import { describe, expect, it } from 'vitest';
import {
  createBackupPayload,
  mergeBackupData,
  validateBackupPayload,
} from '../merge';
import type { LocalDataSnapshot, ProgressRecord } from '../../types';

function makeProgress(cardId: string, updatedAt: string, reps: number): ProgressRecord {
  return {
    cardId,
    updatedAt,
    lapses: 0,
    lastRating: 'Good',
    fsrs: {
      due: updatedAt,
      stability: reps,
      difficulty: 5,
      elapsed_days: 0,
      scheduled_days: 1,
      reps,
      lapses: 0,
      state: 2,
    },
  };
}

describe('backup validation and merge', () => {
  it('rejects corrupt or unsupported backup payloads', () => {
    expect(validateBackupPayload(null).ok).toBe(false);
    expect(validateBackupPayload({ schemaVersion: 2 }).ok).toBe(false);
    expect(
      validateBackupPayload({
        schemaVersion: 1,
        exportedAt: 'not-a-date',
        progress: [],
        reviewLogs: [],
        overrides: [],
      }).ok
    ).toBe(false);
    expect(
      validateBackupPayload({
        schemaVersion: 1,
        exportedAt: '2026-12-23T10:00:00.000Z',
        progress: [{ cardId: 'bad' }],
        reviewLogs: [],
        overrides: [],
      }).ok
    ).toBe(false);
  });

  it('merges latest record per card and unions review logs without losing data', () => {
    const local: LocalDataSnapshot = {
      progress: [
        makeProgress('save_v_1', '2026-12-20T10:00:00.000Z', 1),
        makeProgress('book_v_1', '2026-12-23T12:00:00.000Z', 4),
      ],
      reviewLogs: [
        {
          id: 'log-1',
          cardId: 'save_v_1',
          reviewedAt: '2026-12-20T10:00:00.000Z',
          rating: 'Good',
          usedTranslation: false,
          usedReveal: false,
          hadHardError: false,
          hadTypo: false,
          isNewCard: true,
        },
      ],
      overrides: [
        {
          cardId: 'save_v_1',
          arabic: 'يوفّر',
          updatedAt: '2026-12-21T10:00:00.000Z',
        },
      ],
    };

    const incoming = createBackupPayload(
      {
        progress: [
          // Newer than local -> should replace local
          makeProgress('save_v_1', '2026-12-22T10:00:00.000Z', 3),
          // Older than local -> keep local
          makeProgress('book_v_1', '2026-12-21T10:00:00.000Z', 2),
          // Brand new -> should be added
          makeProgress('mind_v_1', '2026-12-23T11:00:00.000Z', 1),
        ],
        reviewLogs: [
          // Duplicate log-1 should not be added twice
          local.reviewLogs[0],
          {
            id: 'log-2',
            cardId: 'mind_v_1',
            reviewedAt: '2026-12-23T11:00:00.000Z',
            rating: 'Hard',
            usedTranslation: true,
            usedReveal: false,
            hadHardError: false,
            hadTypo: false,
            isNewCard: true,
          },
        ],
        overrides: [
          {
            cardId: 'save_v_1',
            arabic: 'يدّخر',
            updatedAt: '2026-12-23T09:00:00.000Z',
          },
        ],
      },
      undefined,
      new Date('2026-12-23T15:00:00.000Z')
    );

    const validated = validateBackupPayload(incoming);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const { merged, preview } = mergeBackupData(local, validated.payload);

    expect(preview).toEqual({
      progressAdded: 1,
      progressUpdatedFromImport: 1,
      progressKeptLocal: 1,
      progressUnchanged: 0,
      logsAdded: 1,
      overridesAdded: 0,
      overridesUpdatedFromImport: 1,
      overridesKeptLocal: 0,
      placementAdded: 0,
      placementUpdatedFromImport: 0,
      placementKeptLocal: 0,
    });

    const saveProg = merged.progress.find((p) => p.cardId === 'save_v_1');
    const bookProg = merged.progress.find((p) => p.cardId === 'book_v_1');
    expect(saveProg?.fsrs.reps).toBe(3); // incoming won
    expect(bookProg?.fsrs.reps).toBe(4); // local won
    expect(merged.progress).toHaveLength(3);
    expect(merged.reviewLogs.map((l) => l.id)).toEqual(['log-1', 'log-2']);
    expect(merged.overrides[0].arabic).toBe('يدّخر');
  });

  it('exports, validates, and merges placement records using latest testedAt per card', () => {
    const local: LocalDataSnapshot = {
      progress: [],
      reviewLogs: [],
      overrides: [],
      placement: [
        {
          cardId: 'a1__apple__n__1',
          status: 'study',
          testedAt: '2026-12-20T10:00:00.000Z',
        },
        {
          cardId: 'a1__bank__s_money__n__1',
          status: 'skipped',
          testedAt: '2026-12-23T12:00:00.000Z',
        },
      ],
    };

    const incoming = createBackupPayload(
      {
        progress: [],
        reviewLogs: [],
        overrides: [],
        placement: [
          // Newer -> replaces local 'study' with 'skipped'
          {
            cardId: 'a1__apple__n__1',
            status: 'skipped',
            testedAt: '2026-12-22T10:00:00.000Z',
          },
          // Older -> keep local 'skipped'
          {
            cardId: 'a1__bank__s_money__n__1',
            status: 'study',
            testedAt: '2026-12-21T10:00:00.000Z',
          },
          // New record -> added
          {
            cardId: 'a1__book__n__1',
            status: 'study',
            testedAt: '2026-12-23T09:00:00.000Z',
          },
        ],
      },
      undefined,
      new Date('2026-12-23T15:00:00.000Z')
    );

    const validated = validateBackupPayload(incoming);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const { merged, preview } = mergeBackupData(local, validated.payload);
    expect(preview.placementAdded).toBe(1);
    expect(preview.placementUpdatedFromImport).toBe(1);
    expect(preview.placementKeptLocal).toBe(1);

    const byId = new Map((merged.placement ?? []).map((p) => [p.cardId, p.status]));
    expect(byId.get('a1__apple__n__1')).toBe('skipped');
    expect(byId.get('a1__bank__s_money__n__1')).toBe('skipped');
    expect(byId.get('a1__book__n__1')).toBe('study');
  });

  it('still imports legacy backups without a placement field while keeping local placement', () => {
    const local: LocalDataSnapshot = {
      progress: [],
      reviewLogs: [],
      overrides: [],
      placement: [
        {
          cardId: 'a1__apple__n__1',
          status: 'skipped',
          testedAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    };

    const legacyPayload = {
      schemaVersion: 1,
      exportedAt: '2026-12-22T10:00:00.000Z',
      progress: [makeProgress('a1__book__n__1', '2026-12-22T09:00:00.000Z', 2)],
      reviewLogs: [],
      overrides: [],
      // No `placement` key at all
    };

    const validated = validateBackupPayload(legacyPayload);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const { merged, preview } = mergeBackupData(local, validated.payload);
    expect(preview.progressAdded).toBe(1);
    expect(preview.placementAdded).toBe(0);
    expect(merged.placement).toEqual(local.placement);
  });

  it('rejects corrupt placement entries inside backup payload', () => {
    const bad = {
      schemaVersion: 1,
      exportedAt: '2026-12-22T10:00:00.000Z',
      progress: [],
      reviewLogs: [],
      overrides: [],
      placement: [{ cardId: 'a1__apple__n__1', status: 'invalid', testedAt: '2026-12-22T10:00:00.000Z' }],
    };
    expect(validateBackupPayload(bad).ok).toBe(false);
  });
});
