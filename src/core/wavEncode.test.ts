import { describe, expect, it } from 'vitest';
import { encodePcm16Wav } from './wavEncode';

describe('encodePcm16Wav', () => {
  it('writes a valid 44-byte RIFF/WAVE PCM16 header and payload', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.25]);
    const wavBytes = encodePcm16Wav(samples, 24000);
    expect(wavBytes.byteLength).toBe(44 + samples.length * 2);

    const view = new DataView(wavBytes.buffer);
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF');
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE');
    expect(view.getUint32(24, true)).toBe(24000);
  });
});
