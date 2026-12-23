import { describe, expect, it } from 'vitest';
import {
  checkSpelling,
  getAcceptedAnswers,
  getWordSlots,
  levenshtein,
} from '../spelling';

describe('spelling engine', () => {
  it('computes edit distance accurately', () => {
    expect(levenshtein('save', 'save')).toBe(0);
    expect(levenshtein('bed', 'bad')).toBe(1);
    expect(levenshtein('recieve', 'receive')).toBe(2);
    expect(levenshtein('sav', 'save')).toBe(1);
    expect(levenshtein('savee', 'save')).toBe(1);
  });

  it('accepts exact matches ignoring case and whitespace', () => {
    expect(checkSpelling('  SAVE ', ['save']).status).toBe('correct');
    expect(checkSpelling('Recommend', ['recommend']).status).toBe('correct');
  });

  it('treats 1-letter difference as typo (not wrong) for words >= 3 letters', () => {
    const res1 = checkSpelling('bed', ['bad']);
    expect(res1.status).toBe('typo');
    expect(res1.distance).toBe(1);
    expect(res1.diffIndex).toBe(1);

    // Missing letter
    expect(checkSpelling('enviroment', ['environment']).status).toBe('typo');
    // Extra letter
    expect(checkSpelling('solvee', ['solve']).status).toBe('typo');
  });

  it('requires exact spelling for 1- and 2-letter words (no typo leniency)', () => {
    expect(checkSpelling('t', ['to']).status).toBe('wrong');
    expect(checkSpelling('tx', ['to']).status).toBe('wrong');
    expect(checkSpelling('on', ['in']).status).toBe('wrong');
    expect(checkSpelling('to', ['to']).status).toBe('correct');
    expect(checkSpelling('i', ['I']).status).toBe('correct');
  });

  it('handles "a, an" as a single card accepting either form', () => {
    const accepted = getAcceptedAnswers('a, an');
    expect(accepted).toEqual(['a', 'an']);
    expect(checkSpelling('a', accepted).status).toBe('correct');
    expect(checkSpelling('an', accepted).status).toBe('correct');
    expect(checkSpelling('at', accepted).status).toBe('wrong');
  });

  it('accepts both US and UK spelling variants', () => {
    const color = getAcceptedAnswers('color', ['colour']);
    expect(checkSpelling('color', color).status).toBe('correct');
    expect(checkSpelling('colour', color).status).toBe('correct');
    expect(checkSpelling('colur', color).status).toBe('typo');
  });

  it('accepts straight and curly apostrophes and pre-divided spaces', () => {
    expect(checkSpelling("o'clock", ['o’clock']).status).toBe('correct');
    expect(checkSpelling('o’clock', ['o’clock']).status).toBe('correct');
    expect(checkSpelling('oclock', ['o’clock']).status).toBe('correct');
    expect(checkSpelling('ice cream', ['ice cream']).status).toBe('correct');
    expect(checkSpelling('icecream', ['ice cream']).status).toBe('correct');

    const slots = getWordSlots('ice cream');
    expect(slots.filter((s) => s.type === 'fixed')).toEqual([{ type: 'fixed', char: ' ' }]);
    const oclockSlots = getWordSlots('o’clock');
    expect(oclockSlots.filter((s) => s.type === 'fixed')).toEqual([
      { type: 'fixed', char: "'" },
    ]);
  });

  it('returns wrong when edit distance >= 2', () => {
    expect(checkSpelling('solvvv', ['solve']).status).toBe('wrong');
    expect(checkSpelling('xyz', ['book']).status).toBe('wrong');
  });
});
