import { describe, expect, it } from 'vitest';
import cases from '../../data/domain/normalization_cases.json';
import practiceTexts from '../../data/tts/practice_texts.json';
import { normalizeText } from '../core/normalize';
import type { Domain } from '../core/types';
import {
  arpabetToKokoroIpa,
  DictionaryPhonemizer,
  KOKORO_ALLOWED_CHARS,
} from './dictionaryPhonemizer';
import { EspeakKokoroPhonemizer } from './espeakPhonemizer';
import type { Phonemizer } from './phonemizer';

function assertValidKokoroIpa(ipa: string, label: string): void {
  expect(ipa.length, label).toBeGreaterThan(0);
  for (let i = 0; i < ipa.length; i++) {
    expect(KOKORO_ALLOWED_CHARS.has(ipa[i]), `${label}: invalid char ${ipa[i]}`).toBe(true);
  }
}

describe('phonemizer implementations', () => {
  it('flags EspeakKokoroPhonemizer as GPL-3.0 copyleft risk', () => {
    const p: Phonemizer = new EspeakKokoroPhonemizer();
    expect(p.id).toBe('espeak-kokoro');
    expect(p.isCopyleftRisk).toBe(true);
    expect(p.license).toContain('GPL-3.0');
  });

  it('uses permissive ISC license on DictionaryPhonemizer', () => {
    const p: Phonemizer = new DictionaryPhonemizer();
    expect(p.id).toBe('cmudict-g2p');
    expect(p.isCopyleftRisk).toBe(false);
    expect(p.license).toContain('ISC');
  });

  it('maps ARPAbet vowels, stress, r, and IPA g cleanly', () => {
    expect(arpabetToKokoroIpa('G R IH1 D')).toBe('ɡɹˈɪd');
    expect(arpabetToKokoroIpa('W AH1 N')).toBe('wˈʌn');
    expect(arpabetToKokoroIpa('IH2 N V ER1 T ER0')).toBe('ˌɪnvˈɜɹtɚ');
  });

  it('covers all 18 normalization cases and all 12 TTS practice texts with valid Kokoro IPA', async () => {
    const p = new DictionaryPhonemizer();

    for (const item of cases) {
      const spoken = normalizeText(item.input);
      const ipa = await p.phonemize(spoken, 'en-us');
      assertValidKokoroIpa(ipa, `${item.id}: ${spoken}`);
    }

    for (const item of practiceTexts) {
      const spoken = normalizeText(item.text, { domain: item.domain as Domain });
      const ipa = await p.phonemize(spoken, 'en-us');
      assertValidKokoroIpa(ipa, `${item.id}: ${spoken}`);
    }
  });

  it('handles technical overrides, UK Z pronunciation, and OOV spell-out fallback', async () => {
    const p = new DictionaryPhonemizer();

    const tech = await p.phonemize('derating overvoltage irradiance soiling kilowatt-hours');
    assertValidKokoroIpa(tech, 'technical terms');

    const usZ = await p.phonemize('Z', 'en-us');
    const gbZ = await p.phonemize('Z', 'en-gb');
    expect(usZ).toBe('zˈi');
    expect(gbZ).toBe('zˈɛd');

    const oov = await p.phonemize('xzqtv');
    expect(oov).toBe('ˈɛks zˈi kjˈu tˈi vˈi');
  });
});
