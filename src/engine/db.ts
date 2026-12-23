import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_SETTINGS,
  type ActiveSessionState,
  type AppSettings,
  type CardOverride,
  type LocalDataSnapshot,
  type PlacementRecord,
  type ProgressRecord,
  type ReviewLogEntry,
  type WordCard,
} from '../types';

export class OxfordDB extends Dexie {
  progress!: Table<ProgressRecord, string>;
  reviewLogs!: Table<ReviewLogEntry, string>;
  overrides!: Table<CardOverride, string>;
  settings!: Table<AppSettings, 'app'>;
  placement!: Table<PlacementRecord, string>;
  sessionState!: Table<ActiveSessionState, 'active'>;

  constructor() {
    super('Oxford3000TrainerDB');
    this.version(1).stores({
      progress: 'cardId, updatedAt',
      reviewLogs: 'id, cardId, reviewedAt',
      overrides: 'cardId, updatedAt',
      settings: 'key',
    });
    this.version(2).stores({
      progress: 'cardId, updatedAt',
      reviewLogs: 'id, cardId, reviewedAt',
      overrides: 'cardId, updatedAt',
      settings: 'key',
      placement: 'cardId, status, testedAt',
      sessionState: 'key',
    });
  }
}

export const db = new OxfordDB();

export async function loadSnapshot(): Promise<LocalDataSnapshot> {
  const [progress, reviewLogs, overrides, placement] = await Promise.all([
    db.progress.toArray(),
    db.reviewLogs.toArray(),
    db.overrides.toArray(),
    db.placement.toArray(),
  ]);
  return { progress, reviewLogs, overrides, placement };
}

export async function loadSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('app');
  if (!existing) {
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...existing, key: 'app' };
}

export async function saveSettings(patch: Partial<Omit<AppSettings, 'key'>>): Promise<AppSettings> {
  const current = await loadSettings();
  const next: AppSettings = { ...current, ...patch, key: 'app' };
  await db.settings.put(next);
  return next;
}

export async function saveReviewOutcome(
  record: ProgressRecord,
  log: ReviewLogEntry
): Promise<void> {
  await db.transaction('rw', db.progress, db.reviewLogs, async () => {
    await db.progress.put(record);
    await db.reviewLogs.put(log);
  });
}

export async function savePlacementRecord(record: PlacementRecord): Promise<void> {
  await db.placement.put(record);
}

export async function saveCardOverride(override: CardOverride): Promise<void> {
  await db.overrides.put(override);
}

export async function saveActiveSession(state: ActiveSessionState): Promise<void> {
  await db.sessionState.put(state);
}

export async function loadActiveSession(): Promise<ActiveSessionState | undefined> {
  return db.sessionState.get('active');
}

export async function clearActiveSession(): Promise<void> {
  await db.sessionState.delete('active');
}

export async function applyMergedSnapshot(snapshot: LocalDataSnapshot): Promise<void> {
  await db.transaction(
    'rw',
    db.progress,
    db.reviewLogs,
    db.overrides,
    db.placement,
    async () => {
      await db.progress.bulkPut(snapshot.progress);
      await db.reviewLogs.bulkPut(snapshot.reviewLogs);
      await db.overrides.bulkPut(snapshot.overrides);
      if (snapshot.placement && snapshot.placement.length > 0) {
        await db.placement.bulkPut(snapshot.placement);
      }
    }
  );
}

export async function resetAllProgress(): Promise<void> {
  await db.transaction(
    'rw',
    db.progress,
    db.reviewLogs,
    db.placement,
    db.sessionState,
    async () => {
      await db.progress.clear();
      await db.reviewLogs.clear();
      await db.placement.clear();
      await db.sessionState.clear();
    }
  );
}

/**
 * Merges a user's local override on top of a content card so content updates
 * never erase user edits.
 */
export function applyOverrideToCard(card: WordCard, override?: CardOverride): WordCard {
  if (!override) return card;
  return {
    ...card,
    arabic: override.arabic ?? card.arabic,
    definitionEn: override.definitionEn ?? card.definitionEn,
    exampleEn: override.exampleEn ?? card.exampleEn,
    ipa: override.ipa ?? card.ipa,
  };
}
