export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2';

export interface WordCard {
  id: string;
  word: string;
  /** Alternative accepted spellings (e.g., British variants or "an" for "a, an") */
  altSpellings: string[];
  pos: string[];
  level: CEFRLevel;
  senseOrder: number;
  /** Optional linked sense card IDs for the same headword */
  linkedSenseIds?: string[];
  /** Optional English IPA from CMUdict (en-US) */
  ipa: string;
  arabic: string;
  definitionEn: string;
  exampleEn: string;
  verified: boolean;
}

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export type RatingLabel = 'Again' | 'Hard' | 'Good' | 'Easy';

export interface ProgressRecord {
  cardId: string;
  fsrs: SerializedFsrsCard;
  updatedAt: string;
  firstCorrectAt?: string;
  lastReviewAt?: string;
  lastRating?: RatingLabel;
  /** Total times the card had a hard lapse ("dont_know" or "revealed") */
  lapses: number;
}

export interface ReviewLogEntry {
  id: string;
  cardId: string;
  reviewedAt: string;
  rating: RatingLabel;
  usedTranslation: boolean;
  usedReveal: boolean;
  hadHardError: boolean;
  hadTypo: boolean;
  isNewCard: boolean;
}

export interface CardOverride {
  cardId: string;
  arabic?: string;
  definitionEn?: string;
  exampleEn?: string;
  ipa?: string;
  flagged?: boolean;
  flagNote?: string;
  updatedAt: string;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppSettings {
  key: 'app';
  dailyNewLimit: number;
  reviewCapReduce: number;
  reviewCapStop: number;
  theme: ThemeMode;
  lastExportAt?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  key: 'app',
  dailyNewLimit: 10,
  reviewCapReduce: 60,
  reviewCapStop: 90,
  theme: 'system',
};

export type PlacementStatus = 'skipped' | 'study';

export interface PlacementRecord {
  cardId: string;
  status: PlacementStatus;
  testedAt: string;
}

export interface SessionQueueItem {
  cardId: string;
  isNewCard: boolean;
}

export interface SessionSummaryItem {
  cardId: string;
  word: string;
  label: string;
  rating?: RatingLabel;
  hadTypo?: boolean;
  requeued?: boolean;
}

export interface ActiveSessionState {
  key: 'active';
  mode: 'daily' | 'placement';
  queue: SessionQueueItem[];
  totalInitial: number;
  completedCount: number;
  summaryItems: SessionSummaryItem[];
  updatedAt: string;
}

export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  progress: ProgressRecord[];
  reviewLogs: ReviewLogEntry[];
  overrides: CardOverride[];
  placement?: PlacementRecord[];
  settings?: Partial<Omit<AppSettings, 'key'>>;
}

export interface LocalDataSnapshot {
  progress: ProgressRecord[];
  reviewLogs: ReviewLogEntry[];
  overrides: CardOverride[];
  placement?: PlacementRecord[];
}
