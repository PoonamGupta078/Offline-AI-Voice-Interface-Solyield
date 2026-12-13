import { KokoroTTS } from 'kokoro-js';
import type { EngineProgress } from '../core/types';
import { hasSpeakableContent, splitSentences } from '../core/sentences';
import { DictionaryPhonemizer } from './dictionaryPhonemizer';
import type { Phonemizer } from './phonemizer';

type KokoroVoice = keyof KokoroTTS['voices'];
type KokoroDtype = 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16';

interface InitMessage {
  id: number;
  type: 'init';
  payload: {
    modelId: string;
    device: 'auto' | 'webgpu' | 'wasm';
    dtype?: KokoroDtype;
  };
}

interface SynthesizeMessage {
  id: number;
  type: 'synthesize';
  payload: {
    text: string;
    voice: string;
    speed: number;
  };
}

type WorkerRequest = InitMessage | SynthesizeMessage;

let tts: KokoroTTS | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let loadedKey = '';
const phonemizer: Phonemizer = new DictionaryPhonemizer();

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

async function loadModel(
  modelId: string,
  device: 'webgpu' | 'wasm',
  dtype: KokoroDtype
): Promise<KokoroTTS> {
  return KokoroTTS.from_pretrained(modelId, {
    device,
    dtype,
    progress_callback: (data: { status?: string; file?: string; progress?: number }) => {
      postProgress({
        component: 'tts',
        status: data.status ?? 'loading',
        file: data.file,
        progress: data.progress,
      });
    },
  });
}

async function handleInit(msg: InitMessage): Promise<void> {
  const { modelId, device, dtype } = msg.payload;
  const key = `${modelId}|${device}|${dtype ?? 'auto'}`;
  if (tts && loadedKey === key) {
    self.postMessage({ id: msg.id, type: 'init_ok', payload: { device: activeDevice } });
    return;
  }

  let targetDevice: 'webgpu' | 'wasm' = 'wasm';
  if (device === 'webgpu') {
    targetDevice = 'webgpu';
  } else if (device === 'auto') {
    targetDevice = (await hasWebGpuAdapter()) ? 'webgpu' : 'wasm';
  }

  const primaryDtype: KokoroDtype = dtype ?? 'q8';

  const warmUpVoice = async (instance: KokoroTTS) => {
    const ipa = await phonemizer.phonemize('ok', 'en-us');
    const { input_ids } = instance.tokenizer(ipa, { truncation: true });
    await instance.generate_from_ids(input_ids, { voice: 'af_heart', speed: 1 });
  };

  try {
    tts = await loadModel(modelId, targetDevice, primaryDtype);
    await warmUpVoice(tts);
    activeDevice = targetDevice;
  } catch (err) {
    if (device === 'auto' && targetDevice === 'webgpu') {
      postProgress({
        component: 'tts',
        status: `webgpu (${primaryDtype}) failed, falling back to wasm (q8)`,
      });
      tts = await loadModel(modelId, 'wasm', 'q8');
      await warmUpVoice(tts);
      activeDevice = 'wasm';
    } else {
      throw err;
    }
  }

  loadedKey = key;
  postProgress({
    component: 'tts',
    status: `ready (${activeDevice})`,
    device: activeDevice,
  });
  self.postMessage({
    id: msg.id,
    type: 'init_ok',
    payload: {
      device: activeDevice,
      phonemizerId: phonemizer.id,
      phonemizerLicense: phonemizer.license,
    },
  });
}

async function handleSynthesize(msg: SynthesizeMessage): Promise<void> {
  if (!tts) {
    throw new Error('TTS model is not initialized');
  }

  const { text, voice, speed } = msg.payload;
  const sentences = splitSentences(text);

  if (sentences.length === 0) {
    self.postMessage({
      id: msg.id,
      type: 'tts_done',
      payload: { sampleRate: 24000, totalMs: 0 },
    });
    return;
  }

  const start = performance.now();
  const safeVoice = (voice in tts.voices ? voice : 'af_heart') as KokoroVoice;
  const lang = safeVoice.startsWith('b') ? 'en-gb' : 'en-us';
  let sampleRate = 24000;

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    if (!hasSpeakableContent(sentence)) {
      continue;
    }
    const phonemes = await phonemizer.phonemize(sentence, lang);
    if (!phonemes) {
      continue;
    }

    const { input_ids } = tts.tokenizer(phonemes, { truncation: true });
    const rawAudio = await tts.generate_from_ids(input_ids, {
      voice: safeVoice,
      speed,
    });

    sampleRate = rawAudio.sampling_rate || 24000;
    const samples = new Float32Array(rawAudio.audio);

    self.postMessage(
      {
        id: msg.id,
        type: 'tts_chunk',
        payload: {
          index: i,
          isLast: i === sentences.length - 1,
          text: sentence,
          samples,
          sampleRate,
        },
      },
      [samples.buffer]
    );
  }

  self.postMessage({
    id: msg.id,
    type: 'tts_done',
    payload: {
      sampleRate,
      totalMs: Math.round(performance.now() - start),
    },
  });
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  void (async () => {
    try {
      if (msg.type === 'init') {
        await handleInit(msg);
      } else if (msg.type === 'synthesize') {
        await handleSynthesize(msg);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TTS worker error';
      self.postMessage({ id: msg.id, type: 'error', error: message });
    }
  })();
});
