import { describe, expect, it } from 'vitest';
import { hasSpeakableContent, splitSentences } from './sentences';

describe('splitSentences', () => {
  it('keeps decimals intact while splitting sentences', () => {
    const text = 'Site PV-1024 generated 125.4 kWh yesterday. Expected was 140 kWh!';
    expect(splitSentences(text)).toEqual([
      'Site PV-1024 generated 125.4 kWh yesterday.',
      'Expected was 140 kWh!',
    ]);
  });

  it('splits on newlines cleanly', () => {
    const text = 'Readings\nVoltage: 230 V AC\nCurrent: 0.5 A';
    expect(splitSentences(text)).toEqual([
      'Readings',
      'Voltage: 230 V AC',
      'Current: 0.5 A',
    ]);
  });

  it('returns empty array for blank or punctuation-only input', () => {
    expect(splitSentences('   \n  ')).toEqual([]);
    expect(splitSentences('... !!! ---')).toEqual([]);
    expect(hasSpeakableContent('... ---')).toBe(false);
    expect(hasSpeakableContent('12 kW')).toBe(true);
  });
});
