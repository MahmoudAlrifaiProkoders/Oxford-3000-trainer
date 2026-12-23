export type SpellingStatus = 'correct' | 'typo' | 'wrong';

export interface SpellingResult {
  status: SpellingStatus;
  /** The closest accepted spelling that the input was compared against */
  expected: string;
  /** Normalized edit distance to expected */
  distance: number;
  /** Character index inside `expected` (with spaces/apostrophes stripped) to highlight for typo */
  diffIndex?: number;
}

export type WordSlot =
  | { type: 'letter'; index: number }
  | { type: 'fixed'; char: ' ' | "'" };

/**
 * Normalizes apostrophes (curly ’ -> straight '), trims, and lowercases.
 */
export function normalizeText(input: string): string {
  return input
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Strips spaces and apostrophes so letter-box inputs can be compared cleanly
 * even when dividers are pre-displayed between boxes.
 */
export function stripDividers(input: string): string {
  return normalizeText(input).replace(/[\s']/g, '');
}

/**
 * Builds box slots for a word so spaces and apostrophes appear fixed between letter boxes.
 */
export function getWordSlots(word: string): WordSlot[] {
  const normalized = word.replace(/[\u2018\u2019\u02BC]/g, "'");
  const slots: WordSlot[] = [];
  let letterIdx = 0;
  for (const ch of normalized) {
    if (ch === ' ' || ch === "'") {
      slots.push({ type: 'fixed', char: ch });
    } else {
      slots.push({ type: 'letter', index: letterIdx++ });
    }
  }
  return slots;
}

/**
 * Standard Levenshtein edit distance (insert, delete, substitute = 1).
 */
export function levenshtein(a: string, b: string): number {
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

/**
 * Finds the index of the first differing character in `target`.
 */
export function findFirstDiffIndex(input: string, target: string): number {
  let k = 0;
  const max = Math.max(input.length, target.length);
  while (k < max && input[k] === target[k]) {
    k++;
  }
  return Math.min(k, Math.max(0, target.length - 1));
}

/**
 * Evaluates a user's spelling attempt against accepted answers (US/UK variants, "a"/"an").
 *
 * Rules:
 * - Case-insensitive and accepts both ’ and '.
 * - Spaces and apostrophes are optional in raw input because they are pre-shown as dividers.
 * - Words of 1 or 2 letters must be spelled EXACTLY right (no 1-letter typo leniency).
 * - For words of 3+ letters, edit distance === 1 returns status "typo" (not an error).
 * - Edit distance >= 2 returns status "wrong".
 */
export function checkSpelling(rawInput: string, acceptedAnswers: string[]): SpellingResult {
  const candidates = acceptedAnswers.map((a) => stripDividers(a)).filter(Boolean);
  const input = stripDividers(rawInput);

  if (candidates.length === 0) {
    return { status: 'wrong', expected: '', distance: input.length };
  }

  // Exact match check across all accepted variants
  for (let i = 0; i < candidates.length; i++) {
    if (input === candidates[i]) {
      return { status: 'correct', expected: acceptedAnswers[i], distance: 0 };
    }
  }

  // Find the closest candidate by edit distance
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const d = levenshtein(input, candidates[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  const bestCandidate = candidates[bestIdx];
  const bestAccepted = acceptedAnswers[bestIdx];

  // Words with 1 or 2 letters must be exact (no typo leniency)
  if (bestCandidate.length <= 2) {
    return {
      status: 'wrong',
      expected: bestAccepted,
      distance: bestDist,
    };
  }

  if (bestDist === 1) {
    return {
      status: 'typo',
      expected: bestAccepted,
      distance: 1,
      diffIndex: findFirstDiffIndex(input, bestCandidate),
    };
  }

  return {
    status: 'wrong',
    expected: bestAccepted,
    distance: bestDist,
  };
}

/**
 * Returns the complete list of accepted answers for a card.
 * Handles the special "a, an" entry as a single card accepting either "a" or "an".
 */
export function getAcceptedAnswers(word: string, altSpellings: string[] = []): string[] {
  if (normalizeText(word) === 'a, an') {
    return ['a', 'an', ...altSpellings];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [word, ...altSpellings]) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = normalizeText(trimmed);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}
