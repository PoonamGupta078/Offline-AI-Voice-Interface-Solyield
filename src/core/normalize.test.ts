import { describe, expect, it } from 'vitest';
import cases from '../../data/domain/normalization_cases.json';
import practiceTexts from '../../data/tts/practice_texts.json';
import { splitHighlightedSegments } from './highlightChanges';
import { normalizeForSpeech, normalizeText } from './normalize';
import type { Domain } from './types';

function canonicalSpokenCompare(s: string): string {
  return s
    .toLowerCase()
    .replace(/([a-z])-(?=[a-z])/g, '$1 ')
    .replace(/hundred and /g, 'hundred ')
    .replace(/[.,:;!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('normalize.ts starter-kit fixtures', () => {
  it('passes all 18 cases from data/domain/normalization_cases.json', () => {
    for (const item of cases) {
      const actual = normalizeText(item.input);
      expect(canonicalSpokenCompare(actual), `${item.id}: ${item.input}`).toBe(
        canonicalSpokenCompare(item.example_spoken_text)
      );
    }
  });

  it('passes all 12 texts from data/tts/practice_texts.json', () => {
    for (const item of practiceTexts) {
      const res = normalizeForSpeech(item.text, { domain: item.domain as Domain });
      expect(res.originalText).toBe(item.text);
      expect(canonicalSpokenCompare(res.spokenText), `${item.id}: ${item.text}`).toBe(
        canonicalSpokenCompare(item.example_spoken_text)
      );
    }
  });
});

describe('normalize.ts unseen edge cases (34 cases)', () => {
  it('leaves ordinary non-technical sentences unchanged', () => {
    const ordinary = [
      'She packed a string bag for the trip to Goa',
      'A string of lights hung across a quiet street.',
      'We took a trip to the market before dinner.',
      'A quick check showed no issues at all.',
      'Please bring a spare jacket just in case.',
    ];
    for (const sentence of ordinary) {
      expect(normalizeText(sentence, { domain: 'general' })).toBe(sentence);
    }
  });

  it('keeps negations intact and never alters polarity', () => {
    expect(normalizeText('Do not open the breaker panel.')).toBe('Do not open the breaker panel.');
    expect(normalizeText('The grid meter is not offline.')).toBe('The grid meter is not offline.');
    expect(normalizeText('Do not swap kW and kWh readings.')).toBe('Do not swap kW and kWh readings.');
    expect(normalizeText('Not 15%, 50%.')).toBe('Not fifteen percent, fifty percent.');
  });

  it('protects identifiers and code-context leading zeros', () => {
    expect(normalizeText('INV-009')).toBe('I N V zero zero nine');
    expect(normalizeText('TR-0102A')).toBe('T R zero one zero two A');
    expect(normalizeText('Error 0042')).toBe('Error zero zero four two');
    expect(normalizeText('fault 007')).toBe('fault zero zero seven');
    expect(normalizeText('ticket #0015')).toBe('ticket #zero zero one five');
    expect(normalizeText('code 08')).toBe('code zero eight');
  });

  it('handles A vs article a and hyphen vs minus ambiguity strictly', () => {
    expect(normalizeText('A technician measured 12 A on string 1.')).toBe(
      'A technician measured twelve amperes on string one.'
    );
    expect(normalizeText('1 A')).toBe('one ampere');
    expect(normalizeText('2 A')).toBe('two amperes');
    expect(normalizeText('Meter=-4.25 kW')).toBe('Meter equals minus four point two five kilowatts');
    expect(normalizeText('Output: 2025-2026')).toBe(
      'Output: two thousand twenty-five-two thousand twenty-six'
    );
    expect(normalizeText('Range 10-20 kW')).toBe('Range ten-twenty kilowatts');
  });

  it('handles longest-first units and singular vs plural boundaries', () => {
    expect(normalizeText('1 MWp')).toBe('one megawatt peak');
    expect(normalizeText('3.5 MWh')).toBe('three point five megawatt-hours');
    expect(normalizeText('1 kWp')).toBe('one kilowatt peak');
    expect(normalizeText('1.0 kWh')).toBe('one point zero kilowatt-hours');
    expect(normalizeText('0 kW')).toBe('zero kilowatts');
    expect(normalizeText('50 Hz')).toBe('fifty hertz');
    expect(normalizeText('250 mA')).toBe('two hundred fifty milliamperes');
  });

  it('handles times, dates, currencies, markdown, and equals signs', () => {
    expect(normalizeText('09:05 AM IST')).toBe('nine oh five A M I S T');
    expect(normalizeText('14:00 UTC')).toBe('fourteen hundred U T C');
    expect(normalizeText('2027-01-12')).toBe('twelfth of January twenty twenty-seven');
    expect(normalizeText('1 March 2005')).toBe('first of March two thousand five');
    expect(normalizeText('USD 45.05')).toBe('forty-five dollars and five cents');
    expect(normalizeText('GBP 1.01')).toBe('one pound and one penny');
    expect(normalizeText('**Note:** check [guide](https://local.test) for 10 V')).toBe(
      'Note: check guide for ten volts'
    );
    expect(normalizeText('P = 230 V')).toBe('P equals two hundred thirty volts');
  });

  it('respects editable seed dictionary overrides and general domain gating', () => {
    const custom = normalizeText('10 kW on UPS', {
      domain: 'electrical',
      seed: {
        abbreviations: { UPS: 'uninterruptible power supply' },
        units: { kW: { singular: 'kilo-watt', plural: 'kilo-watts' } },
      },
    });
    expect(custom).toBe('ten kilo-watts on uninterruptible power supply');

    expect(normalizeText('Visit AC street at 5', { domain: 'general' })).toBe('Visit AC street at five');
    expect(normalizeText('Battery at 40% in general mode', { domain: 'general' })).toBe(
      'Battery at forty percent in general mode'
    );
  });

  it('emits left-to-right changes[] trace aligned with highlight segments', () => {
    const res = normalizeForSpeech('Site PV-1024: MPPT 2 = 650 V DC.', { domain: 'solar' });
    expect(res.changes.map((c) => c.rule)).toEqual([
      'identifier_digits',
      'abbreviation',
      'number_spoken',
      'equals_sign',
      'unit_spoken',
      'abbreviation',
    ]);
    const segs = splitHighlightedSegments(res.spokenText, res.changes, 'to');
    expect(segs.filter((s) => s.change).length).toBe(res.changes.length);
  });
});
