import { describe, expect, it } from 'vitest';
import { WebVoiceEngine } from './webVoiceEngine';

describe('TTS pipeline edge cases', () => {
  it('handles empty and punctuation-only text without calling the TTS worker', async () => {
    const engine = new WebVoiceEngine();

    const empty = await engine.synthesize('   ');
    expect(empty.samples.length).toBe(0);
    expect(empty.spokenText).toBe('');
    expect(empty.totalMs).toBe(0);

    const punct = await engine.synthesize('... --- !!');
    expect(punct.samples.length).toBe(0);
    expect(punct.originalText).toBe('... --- !!');
    expect(punct.totalMs).toBe(0);

    await engine.dispose();
  });
});
