import { normalizeForSpeech } from '../core/normalize';
import { hasSpeakableContent } from '../core/sentences';
import type {
  AudioChunk,
  AudioResult,
  DomainContext,
  EngineProgress,
  TranscriptResult,
  VoiceConfig,
  VoiceEngine,
  VoiceOptions,
} from '../core/types';
import { evaluateSpeechGate, prepareAsrAudio } from './audio';

interface PendingCall<T> {
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
  onChunk?: (chunk: AudioChunk) => void;
  chunks?: Float32Array[];
  sampleRate?: number;
  firstAudioMs?: number;
  startedAt?: number;
}

interface WorkerResponse {
  id?: number;
  type: 'progress' | 'init_ok' | 'transcribe_ok' | 'tts_chunk' | 'tts_done' | 'error';
  payload?: unknown;
  error?: string;
}

const DEFAULT_ASR_MODEL = 'onnx-community/whisper-base.en';
const DEFAULT_TTS_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';

function concatFloat32(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) {
    total += c.length;
  }
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export class WebVoiceEngine implements VoiceEngine {
  private asrWorker: Worker | null = null;
  private ttsWorker: Worker | null = null;
  private config: VoiceConfig = {};
  private nextId = 1;

  private asrPending = new Map<number, PendingCall<unknown>>();
  private ttsPending = new Map<number, PendingCall<unknown>>();

  private asrInitialized = false;
  private ttsInitialized = false;
  private asrInitPromise: Promise<void> | null = null;
  private ttsInitPromise: Promise<void> | null = null;

  private ensureAsrWorker(): Worker {
    if (this.asrWorker) {
      return this.asrWorker;
    }

    const worker = new Worker(new URL('./asr.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress' && msg.payload) {
        this.config.onProgress?.(msg.payload as EngineProgress);
        return;
      }
      if (typeof msg.id !== 'number') {
        return;
      }
      const entry = this.asrPending.get(msg.id);
      if (!entry) {
        return;
      }
      this.asrPending.delete(msg.id);

      if (msg.type === 'error') {
        entry.reject(new Error(msg.error ?? 'ASR worker call failed'));
      } else {
        entry.resolve(msg.payload);
      }
    });

    worker.addEventListener('error', (event) => {
      this.rejectPending(this.asrPending, new Error(event.message || 'ASR worker crashed'));
      this.asrWorker = null;
      this.asrInitialized = false;
    });

    this.asrWorker = worker;
    return worker;
  }

  private ensureTtsWorker(): Worker {
    if (this.ttsWorker) {
      return this.ttsWorker;
    }

    const worker = new Worker(new URL('./tts.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress' && msg.payload) {
        this.config.onProgress?.(msg.payload as EngineProgress);
        return;
      }
      if (typeof msg.id !== 'number') {
        return;
      }
      const entry = this.ttsPending.get(msg.id);
      if (!entry) {
        return;
      }

      if (msg.type === 'tts_chunk' && msg.payload) {
        const chunk = msg.payload as AudioChunk;
        if (entry.firstAudioMs === 0 && entry.startedAt) {
          entry.firstAudioMs = Math.round(performance.now() - entry.startedAt);
        }
        entry.sampleRate = chunk.sampleRate;
        entry.chunks?.push(chunk.samples);
        entry.onChunk?.(chunk);
        return;
      }

      this.ttsPending.delete(msg.id);

      if (msg.type === 'error') {
        entry.reject(new Error(msg.error ?? 'TTS worker call failed'));
      } else if (msg.type === 'tts_done') {
        const done = msg.payload as { sampleRate: number; totalMs: number };
        entry.resolve({
          samples: concatFloat32(entry.chunks ?? []),
          sampleRate: entry.sampleRate ?? done.sampleRate ?? 24000,
          firstAudioMs: entry.firstAudioMs ?? done.totalMs,
          totalMs: done.totalMs,
        });
      } else {
        entry.resolve(msg.payload);
      }
    });

    worker.addEventListener('error', (event) => {
      this.rejectPending(this.ttsPending, new Error(event.message || 'TTS worker crashed'));
      this.ttsWorker = null;
      this.ttsInitialized = false;
    });

    this.ttsWorker = worker;
    return worker;
  }

  private rejectPending(map: Map<number, PendingCall<unknown>>, err: Error): void {
    for (const entry of map.values()) {
      entry.reject(err);
    }
    map.clear();
  }

  private callAsr<T>(
    type: 'init' | 'transcribe',
    payload: unknown,
    transfer?: Transferable[]
  ): Promise<T> {
    const worker = this.ensureAsrWorker();
    const id = this.nextId++;

    return new Promise<T>((resolve, reject) => {
      this.asrPending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      if (transfer && transfer.length > 0) {
        worker.postMessage({ id, type, payload }, transfer);
      } else {
        worker.postMessage({ id, type, payload });
      }
    });
  }

  async initialize(config: VoiceConfig = {}): Promise<void> {
    this.config = { ...this.config, ...config };
    await Promise.all([this.initializeAsr(config), this.initializeTts(config)]);
  }

  async initializeAsr(config: VoiceConfig = {}): Promise<void> {
    this.config = { ...this.config, ...config };
    if (this.asrInitialized && !config.asrModelId && !config.device && !config.asrDtype) {
      return;
    }
    if (this.asrInitPromise) {
      return this.asrInitPromise;
    }

    this.asrInitPromise = (async () => {
      try {
        await this.callAsr<{ device: string }>('init', {
          modelId: this.config.asrModelId ?? DEFAULT_ASR_MODEL,
          device: this.config.device ?? 'auto',
          dtype: this.config.asrDtype ?? 'q8',
        });
        this.asrInitialized = true;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Failed to load ASR model (${this.config.asrModelId ?? DEFAULT_ASR_MODEL}): ${detail}`
        );
      }
    })();

    try {
      await this.asrInitPromise;
    } finally {
      this.asrInitPromise = null;
    }
  }

  async initializeTts(config: VoiceConfig = {}): Promise<void> {
    this.config = { ...this.config, ...config };
    if (this.ttsInitialized && !config.ttsModelId && !config.device && !config.ttsDtype) {
      return;
    }
    if (this.ttsInitPromise) {
      return this.ttsInitPromise;
    }

    this.ttsInitPromise = (async () => {
      try {
        const worker = this.ensureTtsWorker();
        const id = this.nextId++;
        await new Promise<unknown>((resolve, reject) => {
          this.ttsPending.set(id, { resolve, reject });
          worker.postMessage({
            id,
            type: 'init',
            payload: {
              modelId: this.config.ttsModelId ?? DEFAULT_TTS_MODEL,
              device: this.config.device ?? 'auto',
              dtype: this.config.ttsDtype ?? 'q8',
            },
          });
        });
        this.ttsInitialized = true;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Failed to load TTS model (${this.config.ttsModelId ?? DEFAULT_TTS_MODEL}): ${detail}`
        );
      }
    })();

    try {
      await this.ttsInitPromise;
    } finally {
      this.ttsInitPromise = null;
    }
  }

  async transcribe(
    audio: Float32Array,
    sampleRate: number,
    ctx?: DomainContext
  ): Promise<TranscriptResult> {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || audio.length === 0) {
      return {
        rawText: '',
        text: '',
        changes: [],
        status: 'invalid_audio',
        latencyMs: 0,
        audioDurationMs: 0,
      };
    }

    const prepared = prepareAsrAudio(audio, sampleRate);
    const gate = evaluateSpeechGate(prepared.samples, prepared.sampleRate);
    if (!gate.hasSpeech) {
      return {
        rawText: '',
        text: '',
        changes: [],
        status: 'no_speech',
        latencyMs: 0,
        audioDurationMs: prepared.durationMs,
      };
    }

    if (!this.asrInitialized) {
      await this.initializeAsr(this.config);
    }

    const copy = new Float32Array(prepared.samples);
    return this.callAsr<TranscriptResult>(
      'transcribe',
      {
        samples: copy,
        sampleRate: prepared.sampleRate,
        audioDurationMs: prepared.durationMs,
        domain: ctx?.domain ?? 'solar',
        mode: ctx?.mode ?? 'custom',
        protectedTerms: ctx?.protectedTerms,
        glossaryEntries: ctx?.glossaryEntries,
      },
      [copy.buffer]
    );
  }

  async synthesize(text: string, options?: VoiceOptions): Promise<AudioResult> {
    const trimmed = text.trim();
    if (!trimmed) {
      return {
        samples: new Float32Array(0),
        sampleRate: 24000,
        originalText: text,
        spokenText: '',
        firstAudioMs: 0,
        totalMs: 0,
      };
    }

    const { spokenText } = normalizeForSpeech(trimmed, { domain: options?.domain });
    if (!hasSpeakableContent(spokenText)) {
      return {
        samples: new Float32Array(0),
        sampleRate: 24000,
        originalText: text,
        spokenText,
        firstAudioMs: 0,
        totalMs: 0,
      };
    }

    if (!this.ttsInitialized) {
      await this.initializeTts(this.config);
    }

    const worker = this.ensureTtsWorker();
    const id = this.nextId++;
    const startedAt = performance.now();

    const synth = await new Promise<{
      samples: Float32Array;
      sampleRate: number;
      firstAudioMs: number;
      totalMs: number;
    }>((resolve, reject) => {
      this.ttsPending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        onChunk: options?.onChunk,
        chunks: [],
        firstAudioMs: 0,
        startedAt,
      });

      worker.postMessage({
        id,
        type: 'synthesize',
        payload: {
          text: spokenText,
          voice: options?.voice ?? 'af_heart',
          speed: options?.speed ?? 1,
        },
      });
    });

    return {
      samples: synth.samples,
      sampleRate: synth.sampleRate,
      originalText: text,
      spokenText,
      firstAudioMs: synth.firstAudioMs,
      totalMs: Math.round(performance.now() - startedAt),
    };
  }

  cancel(): void {
    if (this.asrPending.size > 0 && this.asrWorker) {
      this.asrWorker.terminate();
      this.asrWorker = null;
      this.asrInitialized = false;
      this.asrInitPromise = null;
      this.rejectPending(this.asrPending, new Error('ASR operation cancelled'));
    }
    if (this.ttsPending.size > 0 && this.ttsWorker) {
      this.ttsWorker.terminate();
      this.ttsWorker = null;
      this.ttsInitialized = false;
      this.ttsInitPromise = null;
      this.rejectPending(this.ttsPending, new Error('TTS operation cancelled'));
    }
  }

  async dispose(): Promise<void> {
    if (this.asrWorker) {
      this.asrWorker.terminate();
      this.asrWorker = null;
    }
    if (this.ttsWorker) {
      this.ttsWorker.terminate();
      this.ttsWorker = null;
    }
    this.asrInitialized = false;
    this.ttsInitialized = false;
    this.asrInitPromise = null;
    this.ttsInitPromise = null;
    this.rejectPending(this.asrPending, new Error('Engine disposed'));
    this.rejectPending(this.ttsPending, new Error('Engine disposed'));
  }
}
