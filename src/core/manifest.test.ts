import { describe, expect, it } from 'vitest';
import { parseManifestCsv } from './manifest';

describe('parseManifestCsv', () => {
  it('parses quoted transcripts and accent groups cleanly', () => {
    const csv = [
      'clip_id,file_path,script_id,speaker_pseudonym,accent_group,self_described_accent_optional,consent_to_use,sample_rate_hz,duration_seconds,noise_condition,actual_reference_transcript',
      'C01,recordings/a01.wav,A01,spk_01,Malayalam-influenced,Malayalam,yes,16000,6.2,quiet,"I am at site P V one zero two four, inverter three."',
    ].join('\n');

    const rows = parseManifestCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      clip_id: 'C01',
      file_path: 'recordings/a01.wav',
      script_id: 'A01',
      speaker_pseudonym: 'spk_01',
      accent_group: 'Malayalam-influenced',
      noise_condition: 'quiet',
      actual_reference_transcript: 'I am at site P V one zero two four, inverter three.',
    });
  });

  it('returns empty array for header-only manifest', () => {
    expect(parseManifestCsv('clip_id,file_path\n')).toEqual([]);
  });
});
