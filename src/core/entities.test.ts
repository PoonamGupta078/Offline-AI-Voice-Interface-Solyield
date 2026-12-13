import { describe, expect, it } from 'vitest';
import { buildConfirmationPrompt, extractTranscriptEntities } from './entities';

describe('transcript entities and confirmation prompt', () => {
  it('extracts site/equipment IDs, alarm codes, times, and numeric units without overlapping', () => {
    const text = 'Site PV-1024 inverter 3 stopped at 10:30 AM with alarm 039 and -2.5 kW at 650 V DC.';
    const entities = extractTranscriptEntities(text);

    expect(entities.map((e) => [e.kind, e.value])).toEqual([
      ['identifier', 'PV-1024'],
      ['identifier', 'inverter 3'],
      ['number_or_time', '10:30 AM'],
      ['alarm_code', 'alarm 039'],
      ['numeric_unit', '-2.5 kW'],
      ['numeric_unit', '650 V DC'],
    ]);
  });

  it('builds a confirmation speak-back prompt from extracted entities only', () => {
    const prompt = buildConfirmationPrompt('BESS-07 is at 85% and -2.5 kW.');
    expect(prompt.entities).toHaveLength(3);
    expect(prompt.summaryText).toBe('Heard BESS-07, 85%, -2.5 kW. Please confirm or edit before sending.');
  });

  it('falls back cleanly when no entities are present without inferring causes', () => {
    const prompt = buildConfirmationPrompt('Should I restart it?');
    expect(prompt.entities).toEqual([]);
    expect(prompt.summaryText).toBe('Heard: Should I restart it?. Please confirm or edit before sending.');
  });
});
