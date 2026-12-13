export const TARGET_ASR_SAMPLE_RATE = 16000;

export interface PreparedAudio {
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
  rms: number;
  peak: number;
}

export interface SpeechGateResult {
  hasSpeech: boolean;
  reason?: 'empty' | 'too_short' | 'silence' | 'noise_only';
  rms: number;
  peak: number;
  durationMs: number;
}

export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return channels[0];
  }
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const scale = 1 / channels.length;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      sum += channels[ch][i] ?? 0;
    }
    mono[i] = sum * scale;
  }
  return mono;
}

export function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (samples.length === 0 || fromRate <= 0 || toRate <= 0) {
    return new Float32Array(0);
  }
  if (fromRate === toRate) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = samples[idx] ?? 0;
    const b = samples[Math.min(idx + 1, samples.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

export function measureSignal(samples: Float32Array): { rms: number; peak: number } {
  if (samples.length === 0) {
    return { rms: 0, peak: 0 };
  }
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) {
      peak = abs;
    }
    sumSq += v * v;
  }
  return {
    rms: Math.sqrt(sumSq / samples.length),
    peak,
  };
}

export function prepareAsrAudio(
  samples: Float32Array,
  sampleRate: number
): PreparedAudio {
  if (samples.length === 0 || sampleRate <= 0) {
    return {
      samples: new Float32Array(0),
      sampleRate: TARGET_ASR_SAMPLE_RATE,
      durationMs: 0,
      rms: 0,
      peak: 0,
    };
  }

  const resampled = resampleLinear(samples, sampleRate, TARGET_ASR_SAMPLE_RATE);
  const { rms, peak } = measureSignal(resampled);
  const durationMs = Math.round((resampled.length / TARGET_ASR_SAMPLE_RATE) * 1000);

  return {
    samples: resampled,
    sampleRate: TARGET_ASR_SAMPLE_RATE,
    durationMs,
    rms,
    peak,
  };
}

export function evaluateSpeechGate(
  samples: Float32Array,
  sampleRate: number
): SpeechGateResult {
  if (samples.length === 0 || sampleRate <= 0) {
    return { hasSpeech: false, reason: 'empty', rms: 0, peak: 0, durationMs: 0 };
  }

  const durationMs = Math.round((samples.length / sampleRate) * 1000);
  const { rms, peak } = measureSignal(samples);

  if (durationMs < 250) {
    return { hasSpeech: false, reason: 'too_short', rms, peak, durationMs };
  }
  if (peak < 0.012 || rms < 0.003) {
    return { hasSpeech: false, reason: 'silence', rms, peak, durationMs };
  }

  const frameSize = Math.max(1, Math.round(sampleRate * 0.02));
  const frameRms: number[] = [];
  for (let start = 0; start + frameSize <= samples.length; start += frameSize) {
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      sumSq += v * v;
    }
    frameRms.push(Math.sqrt(sumSq / frameSize));
  }

  if (frameRms.length === 0) {
    return { hasSpeech: false, reason: 'too_short', rms, peak, durationMs };
  }

  const sorted = [...frameRms].sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const maxFrame = sorted[sorted.length - 1] ?? 0;
  const activeThreshold = Math.max(0.005, noiseFloor * 1.8);
  const activeCount = frameRms.filter((r) => r >= activeThreshold).length;

  // Reject steady stationary noise or constant hum with no speech modulation.
  if (activeCount < 2 || (noiseFloor > 0.0025 && maxFrame < noiseFloor * 1.5)) {
    return { hasSpeech: false, reason: 'noise_only', rms, peak, durationMs };
  }

  return { hasSpeech: true, rms, peak, durationMs };
}

export function chunkAudio(
  samples: Float32Array,
  sampleRate: number,
  maxChunkSeconds = 25,
  overlapSeconds = 2
): Float32Array[] {
  if (samples.length === 0 || sampleRate <= 0) {
    return [];
  }
  const chunkLen = Math.round(maxChunkSeconds * sampleRate);
  if (samples.length <= chunkLen) {
    return [samples];
  }

  const overlapLen = Math.min(Math.round(overlapSeconds * sampleRate), Math.floor(chunkLen / 3));
  const step = Math.max(1, chunkLen - overlapLen);
  const chunks: Float32Array[] = [];

  for (let offset = 0; offset < samples.length; offset += step) {
    const end = Math.min(offset + chunkLen, samples.length);
    chunks.push(samples.subarray(offset, end));
    if (end >= samples.length) {
      break;
    }
  }

  return chunks;
}

export function decodeWavBuffer(buffer: ArrayBuffer): {
  samples: Float32Array;
  sampleRate: number;
} {
  if (buffer.byteLength < 44) {
    throw new Error('WAV file is too short');
  }
  const view = new DataView(buffer);
  const riff = readAscii(view, 0, 4);
  const wave = readAscii(view, 8, 4);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Unsupported file header; expected RIFF/WAVE');
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;

    if (chunkId === 'fmt ') {
      if (bodyOffset + 16 > view.byteLength) {
        throw new Error('Invalid fmt chunk');
      }
      audioFormat = view.getUint16(bodyOffset, true);
      numChannels = view.getUint16(bodyOffset + 2, true);
      sampleRate = view.getUint32(bodyOffset + 4, true);
      bitsPerSample = view.getUint16(bodyOffset + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyOffset;
      dataSize = Math.min(chunkSize, view.byteLength - bodyOffset);
      break;
    }

    offset = bodyOffset + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || numChannels <= 0 || sampleRate <= 0) {
    throw new Error('Missing fmt or data chunk in WAV file');
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameSize = bytesPerSample * numChannels;
  if (frameSize <= 0) {
    throw new Error('Invalid WAV frame size');
  }
  const totalFrames = Math.floor(dataSize / frameSize);
  const mono = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    const frameStart = dataOffset + i * frameSize;
    for (let ch = 0; ch < numChannels; ch++) {
      const sampleOffset = frameStart + ch * bytesPerSample;
      sum += readSample(view, sampleOffset, audioFormat, bitsPerSample);
    }
    mono[i] = sum / numChannels;
  }

  return { samples: mono, sampleRate };
}

function readSample(
  view: DataView,
  offset: number,
  audioFormat: number,
  bitsPerSample: number
): number {
  if (audioFormat === 3 && bitsPerSample === 32) {
    return view.getFloat32(offset, true);
  }
  if (audioFormat === 1 && bitsPerSample === 16) {
    return view.getInt16(offset, true) / 32768;
  }
  if (audioFormat === 1 && bitsPerSample === 8) {
    return (view.getUint8(offset) - 128) / 128;
  }
  if (audioFormat === 1 && bitsPerSample === 24) {
    const b0 = view.getUint8(offset);
    const b1 = view.getUint8(offset + 1);
    const b2 = view.getUint8(offset + 2);
    let val = b0 | (b1 << 8) | (b2 << 16);
    if (val & 0x800000) {
      val |= ~0xffffff;
    }
    return val / 8388608;
  }
  if (audioFormat === 1 && bitsPerSample === 32) {
    return view.getInt32(offset, true) / 2147483648;
  }
  throw new Error(`Unsupported WAV format (${audioFormat}, ${bitsPerSample}-bit)`);
}

function readAscii(view: DataView, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(start + i));
  }
  return out;
}

export async function decodeAudioBlob(
  blob: Blob
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const buffer = await blob.arrayBuffer();
  try {
    return decodeWavBuffer(buffer);
  } catch {
    const ctx = new AudioContext();
    try {
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        channels.push(decoded.getChannelData(c));
      }
      return {
        samples: downmixToMono(channels),
        sampleRate: decoded.sampleRate,
      };
    } finally {
      await ctx.close();
    }
  }
}
