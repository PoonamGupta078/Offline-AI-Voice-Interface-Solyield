import { env, pipeline } from '@huggingface/transformers';
import { applyItn } from '../core/itn';
import type { Domain, EngineProgress, GlossaryEntry } from '../core/types';
import { isNonSpeechOrPromptEcho, joinChunkTranscripts } from './asrGuards';
import { chunkAudio, evaluateSpeechGate, TARGET_ASR_SAMPLE_RATE } from './audio';

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{ text: string } | Array<{ text: string }>>;

interface InitMessage {
  id: number;
  type: 'init';
  payload: {
    modelId: string;
    device: 'auto' | 'webgpu' | 'wasm';
    dtype: 'q8' | 'fp32';
  };
}

interface TranscribeMessage {
  id: number;
  type: 'transcribe';
  payload: {
    samples: Float32Array;
    sampleRate: number;
    audioDurationMs: number;
    domain: Domain;
    mode: 'baseline' | 'custom';
    protectedTerms?: string[];
    glossaryEntries?: GlossaryEntry[];
  };
}

type WorkerRequest = InitMessage | TranscribeMessage;

let transcriber: AsrPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let loadedKey = '';

function postProgress(info: EngineProgress): void {
  self.postMessage({ type: 'progress', payload: info });
}

async function hasWebGpuAdapter(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
    if (!nav.gpu) {
      return false;
    }
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function createPipeline(
  modelId: string,
  device: 'webgpu' | 'wasm',
  dtype: 'q8' | 'fp32'
): Promise<AsrPipeline> {
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  const pipe = await pipeline('automatic-speech-recognition', modelId, {
    device,
    dtype,
    progress_callback: (data: { status?: string; file?: string; progress?: number }) => {
      postProgress({
        component: 'asr',
        status: data.status ?? 'loading',
        file: data.file,
        progress: data.progress,
      });
    },
  });

  return pipe as unknown as AsrPipeline;
}

async function handleInit(msg: InitMessage): Promise<void> {
  const { modelId, device, dtype } = msg.payload;
  const key = `${modelId}|${device}|${dtype}`;
  if (transcriber && loadedKey === key) {
    self.postMessage({ id: msg.id, type: 'init_ok', payload: { device: activeDevice } });
    return;
  }

  let targetDevice: 'webgpu' | 'wasm' = 'wasm';
  if (device === 'webgpu') {
    targetDevice = 'webgpu';
  } else if (device === 'auto') {
    targetDevice = (await hasWebGpuAdapter()) ? 'webgpu' : 'wasm';
  }

  try {
    transcriber = await createPipeline(modelId, targetDevice, dtype);
    activeDevice = targetDevice;
  } catch (err) {
    if (device === 'auto' && targetDevice === 'webgpu') {
      postProgress({
        component: 'asr',
        status: 'webgpu failed, falling back to wasm',
      });
      transcriber = await createPipeline(modelId, 'wasm', dtype);
      activeDevice = 'wasm';
    } else {
      throw err;
    }
  }

  loadedKey = key;
  postProgress({
    component: 'asr',
    status: `ready (${activeDevice})`,
    device: activeDevice,
  });
  self.postMessage({ id: msg.id, type: 'init_ok', payload: { device: activeDevice } });
}

async function handleTranscribe(msg: TranscribeMessage): Promise<void> {
  const {
    samples,
    sampleRate,
    audioDurationMs,
    domain,
    mode,
    protectedTerms,
    glossaryEntries,
  } = msg.payload;
  const gate = evaluateSpeechGate(samples, sampleRate || TARGET_ASR_SAMPLE_RATE);

  if (!gate.hasSpeech) {
    self.postMessage({
      id: msg.id,
      type: 'transcribe_ok',
      payload: {
        rawText: '',
        text: '',
        changes: [],
        status: 'no_speech',
        latencyMs: 0,
        audioDurationMs,
      },
    });
    return;
  }

  if (!transcriber) {
    throw new Error('ASR pipeline is not initialized');
  }

  const start = performance.now();
  const chunks = chunkAudio(samples, TARGET_ASR_SAMPLE_RATE, 25, 2);
  const chunkTexts: string[] = [];

  for (const chunk of chunks) {
    // @huggingface/transformers 4.3.2 does not wire prompt_ids in WhisperForConditionalGeneration.generate().
    // Custom mode therefore relies on the silence gate, ITN, and glossary correction.
    const output = await transcriber(chunk, {
      return_timestamps: false,
    });
    const part = Array.isArray(output)
      ? output.map((item) => item.text).join(' ').trim()
      : (output.text ?? '').trim();
    if (part) {
      chunkTexts.push(part);
    }
  }

  const rawText = joinChunkTranscripts(chunkTexts);
  const latencyMs = Math.round(performance.now() - start);

  if (isNonSpeechOrPromptEcho(rawText, domain, glossaryEntries)) {
    self.postMessage({
      id: msg.id,
      type: 'transcribe_ok',
      payload: {
        rawText: '',
        text: '',
        changes: [],
        status: 'no_speech',
        latencyMs,
        audioDurationMs,
      },
    });
    return;
  }

  if (mode === 'baseline') {
    self.postMessage({
      id: msg.id,
      type: 'transcribe_ok',
      payload: {
        rawText,
        text: rawText,
        changes: [],
        status: 'ok',
        latencyMs,
        audioDurationMs,
      },
    });
    return;
  }

  const normalized = applyItn(rawText, {
    domain,
    protectedTerms,
    glossaryEntries,
    enableGlossary: true,
  });

  self.postMessage({
    id: msg.id,
    type: 'transcribe_ok',
    payload: {
      rawText,
      text: normalized.text,
      changes: normalized.changes,
      status: 'ok',
      latencyMs,
      audioDurationMs,
    },
  });
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  void (async () => {
    try {
      if (msg.type === 'init') {
        await handleInit(msg);
      } else if (msg.type === 'transcribe') {
        await handleTranscribe(msg);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ASR worker error';
      self.postMessage({ id: msg.id, type: 'error', error: message });
    }
  })();
});
