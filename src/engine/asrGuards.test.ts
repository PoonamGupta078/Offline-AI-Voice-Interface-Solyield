import { describe, expect, it } from 'vitest';
import { isNonSpeechOrPromptEcho, joinChunkTranscripts } from './asrGuards';
import { WebVoiceEngine } from './webVoiceEngine';

describe('ASR guards and engine gate', () => {
  it('discards blank markers, prompt echoes, and repetitive decoder loops', () => {
    expect(isNonSpeechOrPromptEcho('', 'solar')).toBe(true);
    expect(isNonSpeechOrPromptEcho('[BLANK_AUDIO]', 'solar')).toBe(true);
    expect(isNonSpeechOrPromptEcho('inverter, solar string, PV, MPPT', 'solar')).toBe(true);
    expect(isNonSpeechOrPromptEcho('okay okay okay okay okay okay okay okay', 'solar')).toBe(true);
    expect(isNonSpeechOrPromptEcho('Inverter three stopped at ten thirty.', 'solar')).toBe(false);
  });

  it('joins overlapping chunk transcripts without duplicating boundary words', () => {
    const merged = joinChunkTranscripts([
      'Site PV-1024 generated one hundred twenty-five',
      'one hundred twenty-five point four kilowatt-hours yesterday.',
    ]);
    expect(merged).toBe('Site PV-1024 generated one hundred twenty-five point four kilowatt-hours yesterday.');
  });

  it('returns invalid_audio or no_speech without invoking worker on silent/empty input', async () => {
    const engine = new WebVoiceEngine();

    const empty = await engine.transcribe(new Float32Array(0), 16000, { domain: 'solar' });
    expect(empty.status).toBe('invalid_audio');
    expect(empty.text).toBe('');

    const silent = await engine.transcribe(new Float32Array(16000), 16000, { domain: 'solar' });
    expect(silent.status).toBe('no_speech');
    expect(silent.text).toBe('');
    expect(silent.latencyMs).toBe(0);

    await engine.dispose();
  });
});
