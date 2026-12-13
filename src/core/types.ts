export type Domain =
  | 'solar'
  | 'battery'
  | 'electrical'
  | 'service'
  | 'billing'
  | 'general';

export interface GlossaryEntry {
  term: string;
  definition: string;
}

export interface DomainContext {
  domain: Domain;
  protectedTerms?: string[];
  glossaryEntries?: GlossaryEntry[];
  mode?: 'baseline' | 'custom';
}

export interface TextChange {
  from: string;
  to: string;
  rule: string;
}

export interface TranscriptResult {
  rawText: string;
  text: string;
  changes: TextChange[];
  status: 'ok' | 'no_speech' | 'invalid_audio';
  latencyMs: number;
  audioDurationMs: number;
}

export interface AudioChunk {
  samples: Float32Array;
  sampleRate: number;
  text: string;
  index: number;
  isLast: boolean;
}

export interface AudioResult {
  samples: Float32Array;
  sampleRate: number;
  originalText: string;
  spokenText: string;
  firstAudioMs: number;
  totalMs: number;
}

export interface VoiceConfig {
  asrModelId?: string;
  ttsModelId?: string;
  device?: 'auto' | 'webgpu' | 'wasm';
  asrDtype?: 'q8' | 'fp32';
  ttsDtype?: 'fp32' | 'fp16' | 'q8' | 'q4';
  onProgress?: (info: EngineProgress) => void;
}

export interface EngineProgress {
  component: 'asr' | 'tts';
  status: string;
  device?: 'webgpu' | 'wasm';
  file?: string;
  progress?: number;
}

export interface VoiceOptions {
  domain?: Domain;
  voice?: string;
  speed?: number;
  onChunk?: (chunk: AudioChunk) => void;
}

export interface VoiceEngine {
  initialize(config: VoiceConfig): Promise<void>;
  transcribe(
    audio: Float32Array,
    sampleRate: number,
    ctx?: DomainContext
  ): Promise<TranscriptResult>;
  synthesize(text: string, options?: VoiceOptions): Promise<AudioResult>;
  cancel(): void;
  dispose(): Promise<void>;
}

export interface AgentAdapter {
  sendMessage(input: {
    sessionId: string;
    message: string;
  }): Promise<{ response: string; sessionId: string }>;
}
