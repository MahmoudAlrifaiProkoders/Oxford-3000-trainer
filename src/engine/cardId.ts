import type { CEFRLevel } from '../types';

export interface CardIdInput {
  word: string;
  level: CEFRLevel;
  pos: string[];
  homograph?: number;
  senseNote?: string;
  senseOrder?: number;
}

function slugify(value: string): string {
  return value
    .replace(/[\u2018\u2019\u02BC]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Generates a unique, deterministic, stable card ID that distinguishes
 * similar Oxford 3000 entries by level, homograph number, senseNote, POS, and senseOrder.
 *
 * Never uses mutable array indices; safe across future content updates.
 */
export function buildCardId(input: CardIdInput): string {
  const parts: string[] = [input.level.toLowerCase(), slugify(input.word)];

  if (input.homograph !== undefined && input.homograph !== null) {
    parts.push(`h${input.homograph}`);
  }

  if (input.senseNote) {
    const noteSlug = slugify(input.senseNote);
    if (noteSlug) parts.push(`s_${noteSlug}`);
  }

  const posSlug = [...input.pos]
    .map((p) => slugify(p))
    .filter(Boolean)
    .sort()
    .join('-');
  if (posSlug) {
    parts.push(posSlug);
  }

  parts.push(String(input.senseOrder ?? 1));

  return parts.join('__');
}
