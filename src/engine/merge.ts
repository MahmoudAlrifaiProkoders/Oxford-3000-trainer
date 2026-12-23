import type {
  AppSettings,
  BackupPayload,
  CardOverride,
  LocalDataSnapshot,
  PlacementRecord,
  ProgressRecord,
  ReviewLogEntry,
} from '../types';

export interface MergePreview {
  progressAdded: number;
  progressUpdatedFromImport: number;
  progressKeptLocal: number;
  progressUnchanged: number;
  logsAdded: number;
  overridesAdded: number;
  overridesUpdatedFromImport: number;
  overridesKeptLocal: number;
  placementAdded: number;
  placementUpdatedFromImport: number;
  placementKeptLocal: number;
}

export interface MergeResult {
  merged: LocalDataSnapshot;
  preview: MergePreview;
}

export function createBackupPayload(
  snapshot: LocalDataSnapshot,
  settings?: AppSettings,
  now: Date = new Date()
): BackupPayload {
  return {
    schemaVersion: 1,
    exportedAt: now.toISOString(),
    progress: snapshot.progress,
    reviewLogs: snapshot.reviewLogs,
    overrides: snapshot.overrides,
    placement: snapshot.placement ?? [],
    settings: settings
      ? {
          dailyNewLimit: settings.dailyNewLimit,
          reviewCapReduce: settings.reviewCapReduce,
          reviewCapStop: settings.reviewCapStop,
          theme: settings.theme,
        }
      : undefined,
  };
}

/**
 * Validates parsed JSON before any merge occurs so corrupt files never overwrite saved data.
 * Remains backward-compatible with older backups that omit the optional `placement` array.
 */
export function validateBackupPayload(data: unknown): {
  ok: true;
  payload: BackupPayload;
} | {
  ok: false;
  error: string;
} {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'الملف ليس بصيغة JSON صالحة.' };
  }
  const obj = data as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return { ok: false, error: 'رقم نسخة الملف غير مدعوم.' };
  }
  if (typeof obj.exportedAt !== 'string' || Number.isNaN(Date.parse(obj.exportedAt))) {
    return { ok: false, error: 'تاريخ التصدير في الملف غير صالح.' };
  }
  if (!Array.isArray(obj.progress) || !Array.isArray(obj.reviewLogs) || !Array.isArray(obj.overrides)) {
    return { ok: false, error: 'بنية البيانات داخل الملف غير مكتملة.' };
  }

  for (const p of obj.progress) {
    if (!p || typeof p !== 'object') return { ok: false, error: 'سجل تقدم غير صالح.' };
    const rec = p as Record<string, unknown>;
    if (
      typeof rec.cardId !== 'string' ||
      typeof rec.updatedAt !== 'string' ||
      Number.isNaN(Date.parse(rec.updatedAt)) ||
      !rec.fsrs ||
      typeof rec.fsrs !== 'object'
    ) {
      return { ok: false, error: 'يوجد سجل تقدم تالف داخل الملف.' };
    }
  }

  for (const l of obj.reviewLogs) {
    if (!l || typeof l !== 'object') return { ok: false, error: 'سجل مراجعة غير صالح.' };
    const log = l as Record<string, unknown>;
    if (
      typeof log.id !== 'string' ||
      typeof log.cardId !== 'string' ||
      typeof log.reviewedAt !== 'string' ||
      Number.isNaN(Date.parse(log.reviewedAt))
    ) {
      return { ok: false, error: 'يوجد سجل مراجعة تالف داخل الملف.' };
    }
  }

  for (const o of obj.overrides) {
    if (!o || typeof o !== 'object') return { ok: false, error: 'تعديل بطاقة غير صالح.' };
    const ov = o as Record<string, unknown>;
    if (
      typeof ov.cardId !== 'string' ||
      typeof ov.updatedAt !== 'string' ||
      Number.isNaN(Date.parse(ov.updatedAt))
    ) {
      return { ok: false, error: 'يوجد تعديل بطاقة تالف داخل الملف.' };
    }
  }

  // Optional `placement` array (for backward compatibility with older exports)
  if (obj.placement !== undefined) {
    if (!Array.isArray(obj.placement)) {
      return { ok: false, error: 'بيانات اختبار المستوى غير صالحة.' };
    }
    for (const pl of obj.placement) {
      if (!pl || typeof pl !== 'object') {
        return { ok: false, error: 'سجل اختبار مستوى غير صالح.' };
      }
      const rec = pl as Record<string, unknown>;
      if (
        typeof rec.cardId !== 'string' ||
        (rec.status !== 'skipped' && rec.status !== 'study') ||
        typeof rec.testedAt !== 'string' ||
        Number.isNaN(Date.parse(rec.testedAt))
      ) {
        return { ok: false, error: 'يوجد سجل اختبار مستوى تالف داخل الملف.' };
      }
    }
  }

  return { ok: true, payload: obj as unknown as BackupPayload };
}

/**
 * Merges incoming backup data into local data without wiping anything:
 * - For `progress`: latest `updatedAt` wins per cardId.
 * - For `overrides`: latest `updatedAt` wins per cardId.
 * - For `placement`: latest `testedAt` wins per cardId (older backups without `placement` keep local records intact).
 * - For `reviewLogs`: union deduplicated by `id`, sorted chronologically.
 */
export function mergeBackupData(
  local: LocalDataSnapshot,
  incoming: BackupPayload
): MergeResult {
  const preview: MergePreview = {
    progressAdded: 0,
    progressUpdatedFromImport: 0,
    progressKeptLocal: 0,
    progressUnchanged: 0,
    logsAdded: 0,
    overridesAdded: 0,
    overridesUpdatedFromImport: 0,
    overridesKeptLocal: 0,
    placementAdded: 0,
    placementUpdatedFromImport: 0,
    placementKeptLocal: 0,
  };

  // Merge progress by cardId (latest updatedAt wins)
  const progressMap = new Map<string, ProgressRecord>();
  for (const rec of local.progress) {
    progressMap.set(rec.cardId, rec);
  }
  for (const inc of incoming.progress) {
    const cur = progressMap.get(inc.cardId);
    if (!cur) {
      progressMap.set(inc.cardId, inc);
      preview.progressAdded++;
    } else {
      const incMs = Date.parse(inc.updatedAt);
      const curMs = Date.parse(cur.updatedAt);
      if (incMs > curMs) {
        progressMap.set(inc.cardId, inc);
        preview.progressUpdatedFromImport++;
      } else if (incMs < curMs) {
        preview.progressKeptLocal++;
      } else {
        preview.progressUnchanged++;
      }
    }
  }

  // Merge overrides by cardId (latest updatedAt wins)
  const overrideMap = new Map<string, CardOverride>();
  for (const ov of local.overrides) {
    overrideMap.set(ov.cardId, ov);
  }
  for (const inc of incoming.overrides) {
    const cur = overrideMap.get(inc.cardId);
    if (!cur) {
      overrideMap.set(inc.cardId, inc);
      preview.overridesAdded++;
    } else {
      const incMs = Date.parse(inc.updatedAt);
      const curMs = Date.parse(cur.updatedAt);
      if (incMs > curMs) {
        overrideMap.set(inc.cardId, inc);
        preview.overridesUpdatedFromImport++;
      } else if (incMs < curMs) {
        preview.overridesKeptLocal++;
      }
    }
  }

  // Merge placement by cardId (latest testedAt wins)
  const placementMap = new Map<string, PlacementRecord>();
  for (const pl of local.placement ?? []) {
    placementMap.set(pl.cardId, pl);
  }
  for (const inc of incoming.placement ?? []) {
    const cur = placementMap.get(inc.cardId);
    if (!cur) {
      placementMap.set(inc.cardId, inc);
      preview.placementAdded++;
    } else {
      const incMs = Date.parse(inc.testedAt);
      const curMs = Date.parse(cur.testedAt);
      if (incMs > curMs) {
        placementMap.set(inc.cardId, inc);
        preview.placementUpdatedFromImport++;
      } else if (incMs < curMs) {
        preview.placementKeptLocal++;
      }
    }
  }

  // Union review logs by id
  const logMap = new Map<string, ReviewLogEntry>();
  for (const log of local.reviewLogs) {
    logMap.set(log.id, log);
  }
  for (const inc of incoming.reviewLogs) {
    if (!logMap.has(inc.id)) {
      logMap.set(inc.id, inc);
      preview.logsAdded++;
    }
  }
  const mergedLogs = [...logMap.values()].sort(
    (a, b) => Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt)
  );

  return {
    merged: {
      progress: [...progressMap.values()],
      reviewLogs: mergedLogs,
      overrides: [...overrideMap.values()],
      placement: [...placementMap.values()],
    },
    preview,
  };
}
