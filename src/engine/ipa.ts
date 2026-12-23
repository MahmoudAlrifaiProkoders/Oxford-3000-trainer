const VOWEL_MAP: Record<string, string> = {
  AA: 'ɑː',
  AE: 'æ',
  AH: 'ʌ', // unstressed AH0 -> ə
  AO: 'ɔː',
  AW: 'aʊ',
  AY: 'aɪ',
  EH: 'ɛ',
  ER: 'ɜːr', // unstressed ER0 -> ər
  EY: 'eɪ',
  IH: 'ɪ',
  IY: 'iː',
  OW: 'oʊ',
  OY: 'ɔɪ',
  UH: 'ʊ',
  UW: 'uː',
};

const CONS_MAP: Record<string, string> = {
  B: 'b',
  CH: 'tʃ',
  D: 'd',
  DH: 'ð',
  F: 'f',
  G: 'ɡ',
  HH: 'h',
  JH: 'dʒ',
  K: 'k',
  L: 'l',
  M: 'm',
  N: 'n',
  NG: 'ŋ',
  P: 'p',
  R: 'r',
  S: 's',
  SH: 'ʃ',
  T: 't',
  TH: 'θ',
  V: 'v',
  W: 'w',
  Y: 'j',
  Z: 'z',
  ZH: 'ʒ',
};

// Valid two-consonant onset clusters for NON-compound words.
// Notice we deliberately exclude "θr" and "dr" inside compound/prefixed words when
// a secondary stress follows (handled below via `isCompoundSplit`).
const BASE_ONSET_CLUSTERS = new Set([
  'pr', 'br', 'tr', 'dr', 'kr', 'ɡr', 'fr', 'θr', 'ʃr',
  'pl', 'bl', 'kl', 'ɡl', 'fl', 'sl',
  'tw', 'dw', 'kw', 'ɡw', 'sw', 'θw',
  'sp', 'st', 'sk', 'sm', 'sn',
]);

// Known compound second elements that start with a SINGLE consonant (e.g. bath·room, bed·room,
// birth·day, air·port). We deliberately exclude elements starting with a cluster like "friend"
// (boy·friend keeps /fr/ together).
const SINGLE_ONSET_COMPOUNDS = ['room', 'day', 'port', 'way', 'time', 'night', 'work', 'side', 'back', 'book'];

// Known prefix/stem splits where a stop+r stays split across syllables (e.g. ad·dress).
const SPLIT_PREFIX_WORDS = new Set(['address']);

function shouldSplitBeforeCluster(word: string | undefined, c1: string, c2: string, stress: number): boolean {
  const lower = word?.toLowerCase() ?? '';
  if (lower && SPLIT_PREFIX_WORDS.has(lower)) {
    return true;
  }
  if (lower && stress === 2) {
    for (const suffix of SINGLE_ONSET_COMPOUNDS) {
      if (lower.endsWith(suffix) && lower.length > suffix.length) {
        return true;
      }
    }
  }
  // Otherwise allow valid English onset clusters
  return !BASE_ONSET_CLUSTERS.has(c1 + c2);
}

/**
 * Converts a CMUdict ARPAbet phoneme sequence (e.g. "B IH0 G IH1 N") into IPA.
 *
 * Rules:
 * - Primary stress (1) -> ˈ, secondary stress (2) -> ˌ.
 * - Monosyllables omit the stress mark for cleaner learner display.
 * - Keeps valid English onset clusters together (e.g. across /əˈkrɔːs/, between /bɪˈtwiːn/)
 *   while splitting compound/prefix boundaries properly (e.g. bathroom /ˈbæθˌruːm/,
 *   bedroom /ˈbɛdˌruːm/, address /ˈædˌrɛs/).
 */
export function arpabetToIpa(arpa: string, word?: string): string {
  const tokens = arpa.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '//';

  const vowels = tokens.filter((t) => /\d$/.test(t));
  const multiSyllable = vowels.length > 1;

  const mapped = tokens.map((tok) => {
    const m = tok.match(/^([A-Z]+)(\d)$/);
    if (m) {
      const [, base, stressStr] = m;
      const stress = Number(stressStr);
      let ipa: string;
      if (base === 'AH' && stress === 0) ipa = 'ə';
      else if (base === 'ER' && stress === 0) ipa = 'ər';
      else if (base === 'IY' && stress === 0) ipa = 'i';
      else ipa = VOWEL_MAP[base] ?? base.toLowerCase();
      return { ipa, isVowel: true, stress };
    }
    return { ipa: CONS_MAP[tok] ?? tok.toLowerCase(), isVowel: false, stress: -1 };
  });

  if (!multiSyllable) {
    return '/' + mapped.map((p) => p.ipa).join('') + '/';
  }

  const out = mapped.map((m) => m.ipa);

  for (let i = 0; i < mapped.length; i++) {
    const m = mapped[i];
    if (!m.isVowel || m.stress === 0) continue;
    const mark = m.stress === 1 ? 'ˈ' : 'ˌ';
    let insertIdx = i;

    if (i > 0 && !mapped[i - 1].isVowel) {
      insertIdx = i - 1;
      const hasEarlierVowel = mapped.slice(0, insertIdx).some((x) => x.isVowel);
      if (!hasEarlierVowel) {
        insertIdx = 0;
      } else if (insertIdx > 0 && !mapped[insertIdx - 1].isVowel) {
        const c1 = mapped[insertIdx - 1].ipa;
        const c2 = mapped[insertIdx].ipa;
        if (!shouldSplitBeforeCluster(word, c1, c2, m.stress)) {
          insertIdx = insertIdx - 1;
        }
      }
    }

    // Keep ER0 before a stressed vowel as /əˈr.../ instead of /ərˈ.../
    if (insertIdx === i && i > 0 && mapped[i - 1].ipa === 'ər') {
      out[i - 1] = 'ə';
      out[i] = mark + 'r' + out[i];
      continue;
    }

    out[insertIdx] = mark + out[insertIdx];
  }

  return '/' + out.join('') + '/';
}
