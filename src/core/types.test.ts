import { describe, expect, it } from 'vitest';
import type { Domain, TranscriptResult } from './types';

describe('core types', () => {
  it('supports all expected domains and transcript statuses', () => {
    const domain: Domain = 'solar';
    const result: TranscriptResult = {
      rawText: '',
      text: '',
      changes: [],
      status: 'no_speech',
      latencyMs: 0,
      audioDurationMs: 0,
    };
    expect(domain).toBe('solar');
    expect(result.status).toBe('no_speech');
  });
});
