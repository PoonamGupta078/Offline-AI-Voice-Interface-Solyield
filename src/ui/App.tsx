import { useEffect, useRef, useState } from 'react';
import { splitHighlightedSegments } from '../core/highlightChanges';
import { computeRealTimeFactor, formatBytesMb } from '../core/metrics';
import { normalizeForSpeech } from '../core/normalize';
import { hasSpeakableContent } from '../core/sentences';
import type { AudioResult, Domain, GlossaryEntry, TranscriptResult } from '../core/types';
import { decodeAudioBlob, downmixToMono } from '../engine/audio';
import { StreamingAudioPlayer } from '../engine/audioPlayer';
import { measureCachedModelBytes } from '../engine/cacheInspector';
import { WebVoiceEngine } from '../engine/webVoiceEngine';
import { BatchTab } from './BatchTab';
import { ConversationTab } from './ConversationTab';
import { EntityChips } from './EntityChips';
import { GlossaryPanel, loadStoredGlossary } from './GlossaryPanel';

type Tab = 'asr' | 'tts' | 'chat' | 'batch';
type DeviceMode = 'auto' | 'webgpu' | 'wasm';
type AsrState = 'idle' | 'recording' | 'processing' | 'done' | 'error';
type AsrMode = 'compare' | 'custom' | 'baseline';

const KOKORO_VOICES = [
  { id: 'af_heart', label: 'af_heart (US Female)' },
  { id: 'af_bella', label: 'af_bella (US Female)' },
  { id: 'am_michael', label: 'am_michael (US Male)' },
  { id: 'bf_emma', label: 'bf_emma (UK Female)' },
  { id: 'bm_george', label: 'bm_george (UK Male)' },
];

export default function App() {
  const engineRef = useRef<WebVoiceEngine | null>(null);
  const playerRef = useRef<StreamingAudioPlayer | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const [tab, setTab] = useState<Tab>('asr');
  const [device, setDevice] = useState<DeviceMode>('auto');
  const [asrReady, setAsrReady] = useState(false);
  const [ttsReady, setTtsReady] = useState(false);
  const [asrDevice, setAsrDevice] = useState<string>('');
  const [ttsDevice, setTtsDevice] = useState<string>('');
  const [loadingComponent, setLoadingComponent] = useState<'asr' | 'tts' | null>(null);
  const [progressText, setProgressText] = useState('Models not loaded');
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [swStatus, setSwStatus] = useState<'registering' | 'active' | 'unsupported' | 'error'>('registering');

  const [asrState, setAsrState] = useState<AsrState>('idle');
  const [asrMode, setAsrMode] = useState<AsrMode>('compare');
  const [asrDomain, setAsrDomain] = useState<Domain>('solar');
  const [glossaryEntries, setGlossaryEntries] = useState<GlossaryEntry[]>(() => loadStoredGlossary());
  const [baselineResult, setBaselineResult] = useState<TranscriptResult | null>(null);
  const [asrResult, setAsrResult] = useState<TranscriptResult | null>(null);
  const [editableText, setEditableText] = useState('');
  const [confirmedText, setConfirmedText] = useState('');

  const [ttsText, setTtsText] = useState('');
  const [ttsDomain, setTtsDomain] = useState<Domain>('solar');
  const [ttsDtype, setTtsDtype] = useState<'q8' | 'fp32'>('q8');
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [voice, setVoice] = useState('af_heart');
  const [speaking, setSpeaking] = useState(false);
  const [ttsResult, setTtsResult] = useState<AudioResult | null>(null);
  const [ttsChunks, setTtsChunks] = useState(0);
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [cachedModelBytes, setCachedModelBytes] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if (!('serviceWorker' in navigator)) {
      setSwStatus('unsupported');
    } else {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => setSwStatus('active'))
        .catch(() => setSwStatus('error'));
    }

    void measureCachedModelBytes().then(setCachedModelBytes);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const engine = new WebVoiceEngine();
    const player = new StreamingAudioPlayer();
    engineRef.current = engine;
    playerRef.current = player;

    return () => {
      void player.dispose();
      void engine.dispose();
    };
  }, []);

  function makeProgressHandler() {
    return (info: {
      component: 'asr' | 'tts';
      status: string;
      device?: 'webgpu' | 'wasm';
      file?: string;
      progress?: number;
    }) => {
      if (info.device) {
        if (info.component === 'asr') {
          setAsrDevice(info.device);
        } else {
          setTtsDevice(info.device);
        }
      }
      const pct = typeof info.progress === 'number' ? ` ${Math.round(info.progress)}%` : '';
      const file = info.file ? ` (${info.file})` : '';
      setProgressText(`${info.component.toUpperCase()}: ${info.status}${file}${pct}`);
    };
  }

  async function ensureAsr(): Promise<WebVoiceEngine> {
    const engine = engineRef.current;
    if (!engine) {
      throw new Error('Voice engine not mounted');
    }
    if (!asrReady) {
      setLoadingComponent('asr');
      setError(null);
      try {
        await engine.initializeAsr({
          asrModelId: 'onnx-community/whisper-base.en',
          device,
          asrDtype: 'q8',
          onProgress: makeProgressHandler(),
        });
        setAsrReady(true);
        void measureCachedModelBytes().then(setCachedModelBytes);
      } finally {
        setLoadingComponent(null);
      }
    }
    return engine;
  }

  async function ensureTts(): Promise<WebVoiceEngine> {
    const engine = engineRef.current;
    if (!engine) {
      throw new Error('Voice engine not mounted');
    }
    if (!ttsReady) {
      setLoadingComponent('tts');
      setError(null);
      try {
        await engine.initializeTts({
          ttsModelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
          device,
          ttsDtype,
          onProgress: makeProgressHandler(),
        });
        setTtsReady(true);
        void measureCachedModelBytes().then(setCachedModelBytes);
      } finally {
        setLoadingComponent(null);
      }
    }
    return engine;
  }

  function handleDeviceChange(nextDevice: DeviceMode) {
    setDevice(nextDevice);
    setAsrReady(false);
    setTtsReady(false);
    setAsrDevice('');
    setTtsDevice('');
  }

  async function handleInitAsr() {
    try {
      await ensureAsr();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ASR model');
    }
  }

  async function handleInitTts() {
    try {
      await ensureTts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load TTS model');
    }
  }

  async function runTranscription(samples: Float32Array, sampleRate: number) {
    setAsrState('processing');
    setError(null);
    try {
      const engine = await ensureAsr();
      if (asrMode === 'compare') {
        const baseRes = await engine.transcribe(samples, sampleRate, {
          domain: asrDomain,
          mode: 'baseline',
        });
        const customRes = await engine.transcribe(samples, sampleRate, {
          domain: asrDomain,
          glossaryEntries,
          mode: 'custom',
        });
        setBaselineResult(baseRes);
        setAsrResult(customRes);
        setEditableText(customRes.text);
      } else {
        const res = await engine.transcribe(samples, sampleRate, {
          domain: asrDomain,
          glossaryEntries,
          mode: asrMode,
        });
        setBaselineResult(asrMode === 'baseline' ? res : null);
        setAsrResult(res);
        setEditableText(res.text);
      }
      setConfirmedText('');
      setAsrState('done');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transcription failed';
      setError(msg);
      setAsrState(msg.includes('cancelled') ? 'idle' : 'error');
    }
  }

  async function handleStartMic() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      recordedChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const tracks = streamRef.current?.getTracks() ?? [];
        tracks.forEach((t) => t.stop());
        streamRef.current = null;

        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType });
        void (async () => {
          try {
            const decoded = await decodeAudioBlob(blob);
            await runTranscription(decoded.samples, decoded.sampleRate);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not decode mic audio');
            setAsrState('error');
          }
        })();
      };

      recorder.start();
      setAsrState('recording');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone access denied');
      setAsrState('error');
    }
  }

  function handleStopMic() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      setAsrState('processing');
    } else {
      setAsrState('idle');
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    setError(null);
    setAsrState('processing');
    try {
      const decoded = await decodeAudioBlob(file);
      const mono = downmixToMono([decoded.samples]);
      await runTranscription(mono, decoded.sampleRate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decode uploaded audio');
      setAsrState('error');
    }
  }

  function handleCancelAsr() {
    engineRef.current?.cancel();
    setAsrReady(false);
    setAsrState('idle');
  }

  async function handleSpeak() {
    setError(null);
    setTtsNotice(null);
    const { spokenText } = normalizeForSpeech(ttsText, { domain: ttsDomain });
    if (!ttsText.trim() || !hasSpeakableContent(spokenText)) {
      setTtsNotice('No speakable text to synthesize.');
      setTtsResult({
        samples: new Float32Array(0),
        sampleRate: 24000,
        originalText: ttsText,
        spokenText,
        firstAudioMs: 0,
        totalMs: 0,
      });
      return;
    }

    setSpeaking(true);
    setTtsResult(null);
    setTtsChunks(0);
    setFirstAudioMs(null);

    const player = playerRef.current;
    player?.reset();
    const clickTime = performance.now();
    const playPromises: Promise<void>[] = [];

    try {
      const engine = await ensureTts();
      const res = await engine.synthesize(ttsText, {
        domain: ttsDomain,
        voice,
        speed: ttsSpeed,
        onChunk: (chunk) => {
          setTtsChunks((n) => n + 1);
          if (player) {
            const p = player.enqueue(chunk.samples, chunk.sampleRate, () => {
              setFirstAudioMs(Math.round(performance.now() - clickTime));
            });
            playPromises.push(p);
          }
        },
      });
      setTtsResult(res);
      await Promise.all(playPromises);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Speech synthesis failed';
      if (!msg.includes('cancelled')) {
        setError(msg);
      }
    } finally {
      setSpeaking(false);
    }
  }

  function handleStopTts() {
    playerRef.current?.stop();
    engineRef.current?.cancel();
    setTtsReady(false);
    setSpeaking(false);
  }

  return (
    <div className="app">
      <header className="header">
        <div>
          <div className="row" style={{ gap: 8 }}>
            <h1>SolYield Offline Voice Interface</h1>
            <span className={`badge ${isOnline ? 'online' : 'offline'}`}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="badge">SW: {swStatus}</span>
          </div>
          <div className="status-bar">{progressText}</div>
        </div>
        <div className="row">
          <select
            value={device}
            onChange={(e) => handleDeviceChange(e.target.value as DeviceMode)}
            disabled={loadingComponent !== null || asrState === 'recording' || asrState === 'processing' || speaking}
            aria-label="Compute device"
          >
            <option value="auto">Device: Auto (GPU first)</option>
            <option value="webgpu">Device: WebGPU</option>
            <option value="wasm">Device: WASM</option>
          </select>

          <button
            className="btn secondary"
            onClick={handleInitAsr}
            disabled={loadingComponent !== null || asrReady}
          >
            {asrReady
              ? `ASR Ready (${asrDevice || 'loaded'})`
              : loadingComponent === 'asr'
                ? 'Loading ASR...'
                : 'Load ASR'}
          </button>

          <button
            className="btn secondary"
            onClick={handleInitTts}
            disabled={loadingComponent !== null || ttsReady}
          >
            {ttsReady
              ? `TTS Ready (${ttsDevice || 'loaded'})`
              : loadingComponent === 'tts'
                ? 'Loading TTS...'
                : 'Load TTS'}
          </button>
        </div>
      </header>

      <nav className="tabs">
        <button className={`tab ${tab === 'asr' ? 'active' : ''}`} onClick={() => setTab('asr')}>
          ASR Playground
        </button>
        <button className={`tab ${tab === 'tts' ? 'active' : ''}`} onClick={() => setTab('tts')}>
          TTS Playground
        </button>
        <button className={`tab ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          Conversation
        </button>
        <button className={`tab ${tab === 'batch' ? 'active' : ''}`} onClick={() => setTab('batch')}>
          Batch Benchmark
        </button>
      </nav>

      {error && <div className="error">{error}</div>}

      <div className="metrics-strip">
        <span>
          <strong>ASR Latency:</strong>{' '}
          {asrResult ? `${asrResult.latencyMs} ms` : '--'}
        </span>
        <span>
          <strong>RTF:</strong>{' '}
          {(() => {
            const rtf = computeRealTimeFactor(asrResult?.latencyMs, asrResult?.audioDurationMs);
            return rtf !== null ? `${rtf}x` : '--';
          })()}
        </span>
        <span>
          <strong>TTS First Audio:</strong>{' '}
          {(firstAudioMs ?? ttsResult?.firstAudioMs) !== undefined
            ? `${firstAudioMs ?? ttsResult?.firstAudioMs} ms`
            : '--'}
        </span>
        <span>
          <strong>Cached Models:</strong> {formatBytesMb(cachedModelBytes)}
        </span>
        <span>
          <strong>Status:</strong> {isOnline ? 'Online' : 'Offline'} (SW {swStatus})
        </span>
      </div>

      <GlossaryPanel
        domain={asrDomain}
        onDomainChange={setAsrDomain}
        entries={glossaryEntries}
        onEntriesChange={setGlossaryEntries}
      />

      {tab === 'asr' && (
        <section className="card">
          <div className="row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
            <div className="row">
              <label>
                <span className="label">Mode</span>
                <select
                  value={asrMode}
                  onChange={(e) => setAsrMode(e.target.value as AsrMode)}
                  disabled={asrState === 'processing' || asrState === 'recording'}
                >
                  <option value="compare">Compare: Baseline vs Custom</option>
                  <option value="custom">Custom only (Gate + ITN + Glossary)</option>
                  <option value="baseline">Baseline only (Raw Whisper)</option>
                </select>
              </label>

              <label>
                <span className="label">Domain</span>
                <select
                  value={asrDomain}
                  onChange={(e) => setAsrDomain(e.target.value as Domain)}
                  disabled={asrState === 'processing' || asrState === 'recording'}
                >
                  <option value="solar">solar</option>
                  <option value="battery">battery</option>
                  <option value="electrical">electrical</option>
                  <option value="service">service</option>
                  <option value="billing">billing</option>
                  <option value="general">general</option>
                </select>
              </label>
            </div>

            <span className={`badge state-${asrState}`}>State: {asrState}</span>
          </div>

          <div className="row" style={{ marginBottom: 14 }}>
            {asrState !== 'recording' ? (
              <button
                className="btn"
                onClick={handleStartMic}
                disabled={asrState === 'processing' || loadingComponent !== null}
              >
                Record Mic
              </button>
            ) : (
              <button className="btn danger" onClick={handleStopMic}>
                Stop Recording
              </button>
            )}

            <label className="btn secondary" style={{ display: 'inline-block' }}>
              Upload WAV
              <input
                type="file"
                accept="audio/wav,audio/*"
                onChange={handleFileChange}
                disabled={asrState === 'processing' || asrState === 'recording' || loadingComponent !== null}
                style={{ display: 'none' }}
              />
            </label>

            {asrState === 'processing' && (
              <button className="btn danger" onClick={handleCancelAsr}>
                Cancel
              </button>
            )}
          </div>

          {asrMode === 'compare' ? (
            <div className="compare-grid" style={{ marginBottom: 12 }}>
              <div>
                <span className="label">Baseline Transcript (Read-Only)</span>
                <div className="box readonly-rich">
                  {baselineResult ? (
                    baselineResult.text ? (
                      splitHighlightedSegments(
                        baselineResult.text,
                        asrResult?.changes ?? [],
                        'from'
                      ).map((seg, i) =>
                        seg.change ? (
                          <mark
                            key={i}
                            className="hl-from"
                            title={`Will change to "${seg.change.to}" (${seg.change.rule})`}
                          >
                            {seg.text}
                          </mark>
                        ) : (
                          <span key={i}>{seg.text}</span>
                        )
                      )
                    ) : (
                      <span className="muted-placeholder">No speech detected.</span>
                    )
                  ) : (
                    <span className="muted-placeholder">
                      Run microphone recording or upload a WAV file...
                    </span>
                  )}
                </div>
                {baselineResult && (
                  <div className="meta">
                    <span>Status: {baselineResult.status}</span>
                    <span>Latency: {baselineResult.latencyMs} ms</span>
                  </div>
                )}
              </div>

              <div>
                <span className="label">Custom Transcript (Read-Only)</span>
                <div className="box readonly-rich">
                  {asrResult ? (
                    asrResult.text ? (
                      splitHighlightedSegments(asrResult.text, asrResult.changes, 'to').map(
                        (seg, i) =>
                          seg.change ? (
                            <mark
                              key={i}
                              className="hl-to"
                              title={`Changed from "${seg.change.from}" (${seg.change.rule})`}
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <span key={i}>{seg.text}</span>
                          )
                      )
                    ) : (
                      <span className="muted-placeholder">No speech detected.</span>
                    )
                  ) : (
                    <span className="muted-placeholder">
                      Run microphone recording or upload a WAV file...
                    </span>
                  )}
                </div>
                {asrResult && (
                  <div className="meta">
                    <span>Status: {asrResult.status}</span>
                    <span>Latency: {asrResult.latencyMs} ms</span>
                    <span>Audio: {asrResult.audioDurationMs} ms</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: 12 }}>
              <span className="label">Automatic Transcript (Read-Only)</span>
              <div className="box readonly-rich">
                {asrResult ? (
                  asrResult.text ? (
                    splitHighlightedSegments(asrResult.text, asrResult.changes, 'to').map(
                      (seg, i) =>
                        seg.change ? (
                          <mark
                            key={i}
                            className="hl-to"
                            title={`Changed from "${seg.change.from}" (${seg.change.rule})`}
                          >
                            {seg.text}
                          </mark>
                        ) : (
                          <span key={i}>{seg.text}</span>
                        )
                    )
                  ) : (
                    <span className="muted-placeholder">No speech detected.</span>
                  )
                ) : (
                  <span className="muted-placeholder">
                    Run microphone recording or upload a WAV file...
                  </span>
                )}
              </div>
            </div>
          )}

          {asrResult && asrResult.changes.length > 0 && (
            <div className="changes">
              <span className="label">Automatic Edits ({asrResult.changes.length})</span>
              <div className="row">
                {asrResult.changes.map((ch, idx) => (
                  <span key={`${ch.rule}-${idx}`} className="change-pill">
                    {ch.from} -&gt; {ch.to} ({ch.rule})
                  </span>
                ))}
              </div>
              {asrResult.rawText !== asrResult.text && (
                <div className="status-bar" style={{ marginTop: 6 }}>
                  Raw model output: {asrResult.rawText}
                </div>
              )}
            </div>
          )}

          <div style={{ marginBottom: 12 }}>
            <span className="label">Editable Transcript</span>
            <textarea
              className="box editable"
              value={editableText}
              onChange={(e) => setEditableText(e.target.value)}
              placeholder="Review or edit transcript before confirming..."
            />
          </div>

          <EntityChips
            text={editableText || asrResult?.text || ''}
            confirmed={Boolean(confirmedText && confirmedText === editableText.trim())}
          />

          <div className="row">
            <button
              className="btn"
              disabled={!editableText.trim()}
              onClick={() => setConfirmedText(editableText.trim())}
            >
              Confirm
            </button>
            {confirmedText && <span className="status-bar">Confirmed: {confirmedText}</span>}
          </div>

          {asrResult && (
            <div className="meta">
              <span>Status: {asrResult.status}</span>
              <span>Latency: {asrResult.latencyMs} ms</span>
              <span>Audio: {asrResult.audioDurationMs} ms</span>
              <span>Mode: {asrMode}</span>
            </div>
          )}
        </section>
      )}

      {tab === 'tts' && (
        <section className="card">
          <div className="row" style={{ marginBottom: 14 }}>
            <label>
              <span className="label">Domain</span>
              <select
                value={ttsDomain}
                onChange={(e) => setTtsDomain(e.target.value as Domain)}
                disabled={speaking}
              >
                <option value="solar">solar</option>
                <option value="battery">battery</option>
                <option value="electrical">electrical</option>
                <option value="service">service</option>
                <option value="billing">billing</option>
                <option value="general">general</option>
              </select>
            </label>

            <label>
              <span className="label">Voice</span>
              <select value={voice} onChange={(e) => setVoice(e.target.value)} disabled={speaking}>
                {KOKORO_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span className="label">Quantization</span>
              <select
                value={ttsDtype}
                onChange={(e) => {
                  setTtsDtype(e.target.value as 'q8' | 'fp32');
                  setTtsReady(false);
                }}
                disabled={speaking || loadingComponent !== null}
              >
                <option value="q8">q8 (default)</option>
                <option value="fp32">fp32 (WebGPU)</option>
              </select>
            </label>

            <label>
              <span className="label">Speed: {ttsSpeed.toFixed(2)}x</span>
              <input
                type="range"
                min="0.7"
                max="1.5"
                step="0.05"
                value={ttsSpeed}
                onChange={(e) => setTtsSpeed(Number(e.target.value))}
                disabled={speaking}
              />
            </label>
          </div>

          <div style={{ marginBottom: 12 }}>
            <span className="label">Original Text</span>
            <textarea
              className="box editable"
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              placeholder="Enter text to synthesize offline with Kokoro-82M..."
            />
          </div>

          {(() => {
            const norm = normalizeForSpeech(ttsText, { domain: ttsDomain });
            const segments = splitHighlightedSegments(norm.spokenText, norm.changes, 'to');
            return (
              <div style={{ marginBottom: 12 }}>
                <span className="label">
                  Normalized Spoken Text &amp; Rule Trace (hover highlights to see rule)
                </span>
                <div className="box readonly-rich">
                  {norm.spokenText ? (
                    segments.map((seg, idx) =>
                      seg.change ? (
                        <mark
                          key={idx}
                          className="hl-to"
                          title={`"${seg.change.from}" -> "${seg.change.to}" (${seg.change.rule})`}
                        >
                          {seg.text}
                        </mark>
                      ) : (
                        <span key={idx}>{seg.text}</span>
                      )
                    )
                  ) : (
                    <span className="muted-placeholder">
                      Normalized spoken text appears here...
                    </span>
                  )}
                </div>
                {norm.changes.length > 0 && (
                  <div className="row" style={{ marginTop: 8 }}>
                    {norm.changes.map((ch, idx) => (
                      <span key={`${ch.rule}-${idx}`} className="change-pill">
                        {ch.from} -&gt; {ch.to} ({ch.rule})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="row" style={{ marginBottom: 12 }}>
            <button
              className="btn"
              onClick={handleSpeak}
              disabled={speaking || loadingComponent !== null}
            >
              {speaking ? 'Synthesizing...' : 'Speak'}
            </button>
            <button className="btn danger" onClick={handleStopTts} disabled={!speaking}>
              Stop
            </button>
            {ttsNotice && <span className="status-bar">{ttsNotice}</span>}
          </div>

          {(speaking || ttsResult) && (
            <div className="meta">
              <span>
                First audio: {firstAudioMs ?? ttsResult?.firstAudioMs ?? '...'} ms
              </span>
              <span>Total synth: {ttsResult ? `${ttsResult.totalMs} ms` : '...'}</span>
              <span>Sample rate: {ttsResult?.sampleRate ?? 24000} Hz</span>
              <span>Chunks streamed: {ttsChunks}</span>
            </div>
          )}
        </section>
      )}

      {tab === 'chat' && (
        <ConversationTab
          ensureAsr={ensureAsr}
          ensureTts={ensureTts}
          onEngineCancelled={(which) => {
            if (which === 'asr' || which === 'both') {
              setAsrReady(false);
            }
            if (which === 'tts' || which === 'both') {
              setTtsReady(false);
            }
          }}
          engine={engineRef.current}
          player={playerRef.current}
          voice={voice}
          glossaryEntries={glossaryEntries}
          loadingComponent={loadingComponent}
          onError={setError}
        />
      )}

      {tab === 'batch' && (
        <BatchTab
          ensureAsr={ensureAsr}
          ensureTts={ensureTts}
          asrReady={asrReady}
          ttsReady={ttsReady}
          voice={voice}
          asrDevice={asrDevice}
          ttsDevice={ttsDevice}
          loadingComponent={loadingComponent}
          onError={setError}
        />
      )}
    </div>
  );
}
