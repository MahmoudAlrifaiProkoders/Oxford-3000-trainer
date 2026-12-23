/**
 * Fetches cmudict.dict (official CMU Pronouncing Dictionary, en-US) and
 * converts ARPAbet pronunciations to IPA for a slice of oxford-3000-raw.json.
 */
import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const CMUDICT_URL = 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict';
const CACHE_PATH = path.join(WORKSPACE, 'scripts', '.cmudict-cache.dict');
const RAW_PATH = path.join(WORKSPACE, 'oxford-3000-raw.json');
const OUT_PATH = path.join(WORKSPACE, 'scripts', '.a1-100-ipa.json');

const VOWEL_MAP = {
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

const CONS_MAP = {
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

/**
 * Converts a single ARPAbet phoneme sequence (e.g. "B IH0 G IH1 N") into IPA.
 * Places primary (ˈ) and secondary (ˌ) stress marks immediately before the
 * stressed vowel's syllable (or before the vowel if no consonant precedes).
 * For monosyllables, omits the stress mark for cleaner learner display.
 */
const SINGLE_ONSET_COMPOUNDS = ['room', 'day', 'port', 'way', 'time', 'night', 'work', 'side', 'back', 'book'];
const SPLIT_PREFIX_WORDS = new Set(['address']);

function arpabetToIpa(arpa, word) {
  const tokens = arpa.trim().split(/\s+/);
  const vowels = tokens.filter((t) => /\d$/.test(t));
  const multiSyllable = vowels.length > 1;

  // Map each token to { ipa, stress }
  const mapped = tokens.map((tok) => {
    const m = tok.match(/^([A-Z]+)(\d)$/);
    if (m) {
      const [, base, stressStr] = m;
      const stress = Number(stressStr);
      let ipa;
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

  // Valid two-consonant English onset clusters for non-compound words
  const ONSET_CLUSTERS = new Set([
    'pr', 'br', 'tr', 'dr', 'kr', 'ɡr', 'fr', 'θr', 'ʃr',
    'pl', 'bl', 'kl', 'ɡl', 'fl', 'sl',
    'tw', 'dw', 'kw', 'ɡw', 'sw', 'θw',
    'sp', 'st', 'sk', 'sm', 'sn',
  ]);

  const lower = word?.toLowerCase() ?? '';
  const shouldSplit = (c1, c2, stress) => {
    if (lower && SPLIT_PREFIX_WORDS.has(lower)) return true;
    if (lower && stress === 2) {
      for (const suffix of SINGLE_ONSET_COMPOUNDS) {
        if (lower.endsWith(suffix) && lower.length > suffix.length) return true;
      }
    }
    return !ONSET_CLUSTERS.has(c1 + c2);
  };

  // Insert stress mark before the onset consonant cluster of each stressed vowel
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
      } else if (
        insertIdx > 0 &&
        !mapped[insertIdx - 1].isVowel &&
        !shouldSplit(mapped[insertIdx - 1].ipa, mapped[insertIdx].ipa, m.stress)
      ) {
        insertIdx = insertIdx - 1;
      }
    }
    // Special case: ER0 before vowel should stay as /əˈr.../ not /ərˈ.../
    if (insertIdx === i && i > 0 && mapped[i - 1].ipa === 'ər') {
      out[i - 1] = 'ə';
      out[i] = mark + 'r' + out[i];
      continue;
    }
    out[insertIdx] = mark + out[insertIdx];
  }

  return '/' + out.join('') + '/';
}

async function loadCmuDict() {
  let text;
  if (fs.existsSync(CACHE_PATH)) {
    text = fs.readFileSync(CACHE_PATH, 'utf8');
  } else {
    const res = await fetch(CMUDICT_URL);
    if (!res.ok) throw new Error(`Failed to fetch CMUdict: ${res.status}`);
    text = await res.text();
    fs.writeFileSync(CACHE_PATH, text, 'utf8');
  }
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith(';;;')) continue;
    // Ignore alternate pronunciations like "about(2)" for default lookup
    const clean = line.split('#')[0].trim();
    const parts = clean.split(/\s+/);
    const key = parts[0].toLowerCase();
    if (/\(\d+\)$/.test(key)) continue;
    if (!map.has(key)) {
      map.set(key, parts.slice(1).join(' '));
    }
  }
  return map;
}

async function main() {
  const dict = await loadCmuDict();
  const raw = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8'));
  const batch = raw.entries.filter((e) => e.level === 'A1').slice(0, 100);

  const results = {};
  const missing = [];

  for (const entry of batch) {
    if (entry.word === 'a, an') {
      const a = dict.get('a');
      const an = dict.get('an');
      results[entry.word] = {
        arpa: `a: ${a} | an: ${an}`,
        ipa: `${arpabetToIpa(a)}, ${arpabetToIpa(an)}`,
      };
      continue;
    }
    const key = entry.word.toLowerCase();
    const arpa = dict.get(key);
    if (!arpa) {
      missing.push(entry.word);
    } else {
      results[entry.word] = { arpa, ipa: arpabetToIpa(arpa, entry.word) };
    }
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(results, null, 2), 'utf8');
  console.log('Resolved IPA count:', Object.keys(results).length);
  console.log('Missing from CMUdict:', missing);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
