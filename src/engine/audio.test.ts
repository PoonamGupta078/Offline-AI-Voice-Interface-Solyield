import { describe, expect, it } from 'vitest';
import { encodePcm16Wav } from '../core/wavEncode';
import {
  chunkAudio,
  decodeWavBuffer,
  downmixToMono,
  evaluateSpeechGate,
  measureSignal,
  prepareAsrAudio,
  resampleLinear,
  TARGET_ASR_SAMPLE_RATE,
} from './audio';

function buildPcm16Wav(samples: number[], sampleRate: number, channels = 1): ArrayBuffer {
  const dataBytes = samples.length * channels * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = Math.round(clamped * 32767);
    for (let ch = 0; ch < channels; ch++) {
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }
  return buf;
}

function writeAscii(view: DataView, start: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(start + i, text.charCodeAt(i));
  }
}

describe('audio pipeline', () => {
  it('downmixes stereo channels cleanly', () => {
    const left = new Float32Array([0.5, -0.5]);
    const right = new Float32Array([0.1, 0.5]);
    const mono = downmixToMono([left, right]);
    expect(mono[0]).toBeCloseTo(0.3, 5);
    expect(mono[1]).toBeCloseTo(0, 5);
  });

  it('resamples from 48 kHz to 16 kHz', () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * i) / 48);
    }
    const out = resampleLinear(input, 48000, TARGET_ASR_SAMPLE_RATE);
    expect(out.length).toBe(160);
  });

  it('computes rms and peak correctly', () => {
    const { rms, peak } = measureSignal(new Float32Array([0, 0.5, 0, -0.5]));
    expect(peak).toBeCloseTo(0.5, 5);
    expect(rms).toBeCloseTo(Math.sqrt(0.125), 5);
  });

  it('decodes PCM16 WAV and prepares 16 kHz audio', () => {
    const wav = buildPcm16Wav([0, 0.5, -0.5, 0.25], 32000, 1);
    const decoded = decodeWavBuffer(wav);
    expect(decoded.sampleRate).toBe(32000);
    expect(decoded.samples.length).toBe(4);
    expect(decoded.samples[1]).toBeCloseTo(0.5, 3);

    const prepared = prepareAsrAudio(decoded.samples, decoded.sampleRate);
    expect(prepared.sampleRate).toBe(TARGET_ASR_SAMPLE_RATE);
    expect(prepared.samples.length).toBe(2);
    expect(prepared.peak).toBeGreaterThan(0);
  });

  it('rejects malformed WAV buffers', () => {
    expect(() => decodeWavBuffer(new ArrayBuffer(12))).toThrow();
  });

  it('gates empty, short, silent, and steady noise-only audio as no_speech', () => {
    expect(evaluateSpeechGate(new Float32Array(0), 16000)).toMatchObject({
      hasSpeech: false,
      reason: 'empty',
    });

    expect(evaluateSpeechGate(new Float32Array(1600), 16000)).toMatchObject({
      hasSpeech: false,
      reason: 'too_short',
    });

    expect(evaluateSpeechGate(new Float32Array(16000), 16000)).toMatchObject({
      hasSpeech: false,
      reason: 'silence',
    });

    // Steady constant-amplitude tone/hum with no speech envelope modulation.
    const steadyHum = new Float32Array(16000);
    for (let i = 0; i < steadyHum.length; i++) {
      steadyHum[i] = 0.02 * Math.sin((2 * Math.PI * 100 * i) / 16000);
    }
    expect(evaluateSpeechGate(steadyHum, 16000)).toMatchObject({
      hasSpeech: false,
      reason: 'noise_only',
    });

    // Modulated speech-like bursts over quiet background passes the gate.
    const speechLike = new Float32Array(16000);
    for (let i = 0; i < speechLike.length; i++) {
      const inBurst = (i >= 3200 && i < 6400) || (i >= 9600 && i < 12800);
      const amp = inBurst ? 0.15 : 0.002;
      speechLike[i] = amp * Math.sin((2 * Math.PI * 220 * i) / 16000);
    }
    expect(evaluateSpeechGate(speechLike, 16000).hasSpeech).toBe(true);
  });

  it('chunks audio longer than 25 s with overlap', () => {
    const thirtySeconds = new Float32Array(30 * 16000);
    const chunks = chunkAudio(thirtySeconds, 16000, 25, 2);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBe(25 * 16000);
    expect(chunks[1].length).toBe(7 * 16000);
  });

  it('round-trips encodePcm16Wav with decodeWavBuffer', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.25]);
    const wavBytes = encodePcm16Wav(samples, 24000);
    const decoded = decodeWavBuffer(wavBytes.buffer.slice(0) as ArrayBuffer);
    expect(decoded.sampleRate).toBe(24000);
    expect(decoded.samples.length).toBe(4);
    expect(decoded.samples[1]).toBeCloseTo(0.5, 3);
  });
});
