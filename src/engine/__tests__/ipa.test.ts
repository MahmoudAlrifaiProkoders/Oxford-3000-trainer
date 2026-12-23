import { describe, expect, it } from 'vitest';
import { arpabetToIpa } from '../ipa';

describe('CMUdict ARPAbet to IPA converter', () => {
  it('places syllable breaks accurately on compounds and prefixed words', () => {
    expect(arpabetToIpa('B AE1 TH R UW2 M', 'bathroom')).toBe('/ˈbæθˌruːm/');
    expect(arpabetToIpa('B EH1 D R UW2 M', 'bedroom')).toBe('/ˈbɛdˌruːm/');
    expect(arpabetToIpa('AE1 D R EH2 S', 'address')).toBe('/ˈædˌrɛs/');
    expect(arpabetToIpa('B ER1 TH D EY2', 'birthday')).toBe('/ˈbɜːrθˌdeɪ/');
  });

  it('keeps valid English onset clusters together in non-compound words', () => {
    expect(arpabetToIpa('AH0 K R AO1 S', 'across')).toBe('/əˈkrɔːs/');
    expect(arpabetToIpa('AH0 F R EY1 D', 'afraid')).toBe('/əˈfreɪd/');
    expect(arpabetToIpa('AH0 G R IY1', 'agree')).toBe('/əˈɡriː/');
    expect(arpabetToIpa('B IH0 T W IY1 N', 'between')).toBe('/bɪˈtwiːn/');
    expect(arpabetToIpa('B OY1 F R EH2 N D', 'boyfriend')).toBe('/ˈbɔɪˌfrɛnd/');
  });

  it('handles unstressed ER0 before stressed vowel cleanly', () => {
    expect(arpabetToIpa('ER0 AW1 N D', 'around')).toBe('/əˈraʊnd/');
    expect(arpabetToIpa('ER0 AY1 V', 'arrive')).toBe('/əˈraɪv/');
  });

  it('omits stress marks on monosyllables', () => {
    expect(arpabetToIpa('B UH1 K', 'book')).toBe('/bʊk/');
    expect(arpabetToIpa('S EY1 V', 'save')).toBe('/seɪv/');
    expect(arpabetToIpa('AE1 N D', 'and')).toBe('/ænd/');
  });
});
