import { useState } from 'react';
import practiceScripts from '../../data/asr/practice_scripts.json';
import practiceTexts from '../../data/tts/practice_texts.json';
import { parseManifestCsv, type ManifestRow } from '../core/manifest';
import type { Domain, TextChange } from '../core/types';
import { encodePcm16Wav } from '../core/wavEncode';
import { decodeAudioBlob, downmixToMono } from '../engine/audio';
import type { WebVoiceEngine } from '../engine/webVoiceEngine';

export interface AsrBatchRun {
  clip_id: string;
  script_id: string;
  file_path: string;
  speaker: string;
  accent_group: string;
  noise_condition: string;
  reference_transcript: string;
  audioDurationMs: number;
  baseline: {
    rawText: string;
    text: string;
    status: string;
    latencyMs: number;
  };
  custom: {
    rawText: string;
    text: string;
    changes: TextChange[];
    status: string;
    latencyMs: number;
  };
}

export interface TtsBatchRun {
  id: string;
  domain: Domain;
  originalText: string;
  spokenText: string;
  firstAudioMs: number;
  totalMs: number;
  sampleRate: number;
  audioDurationMs: number;
  critical_information: string[];
  wavUrl?: string;
}

interface BatchTabProps {
  ensureAsr: () => Promise<WebVoiceEngine>;
  ensureTts: () => Promise<WebVoiceEngine>;
  asrReady: boolean;
  ttsReady: boolean;
  voice: string;
  asrDevice: string;
  ttsDevice: string;
  loadingComponent: 'asr' | 'tts' | null;
  onError: (msg: string | null) => void;
}

function getUsedHeapMb(): number | null {
  const perf = performance as Performance & { memory?: { usedJSHeapSize: number } };
  if (perf.memory && typeof perf.memory.usedJSHeapSize === 'number') {
    return perf.memory.usedJSHeapSize / (1024 * 1024);
  }
  return null;
}

function basename(filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const slash = norm.lastIndexOf('/');
  return slash >= 0 ? norm.slice(slash + 1) : norm;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BatchTab({
  ensureAsr,
  ensureTts,
  asrReady,
  ttsReady,
  voice,
  asrDevice,
  ttsDevice,
  loadingComponent,
  onError,
}: BatchTabProps) {
  const [manifestRows, setManifestRows] = useState<ManifestRow[]>([]);
  const [wavFiles, setWavFiles] = useState<Map<string, File>>(new Map());
  const [asrRuns, setAsrRuns] = useState<AsrBatchRun[]>([]);
  const [ttsRuns, setTtsRuns] = useState<TtsBatchRun[]>([]);
  const [asrColdStartMs, setAsrColdStartMs] = useState<number | null>(null);
  const [ttsColdStartMs, setTtsColdStartMs] = useState<number | null>(null);
  const [peakMemMb, setPeakMemMb] = useState<number | null>(null);
  const [running, setRunning] = useState<'asr' | 'tts' | null>(null);
  const [status, setStatus] = useState('Load bench/manifest.csv and WAV files to benchmark.');
  const [offlineChecked, setOfflineChecked] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  async function handleManifestUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    const text = await file.text();
    const parsed = parseManifestCsv(text);
    setManifestRows(parsed);
    setStatus(`Loaded ${parsed.length} rows from ${file.name}.`);
  }

  function handleWavFilesUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) {
      return;
    }
    const next = new Map(wavFiles);
    for (const f of files) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
      if (rel) {
        next.set(rel.replace(/\\/g, '/'), f);
      }
      next.set(f.name, f);
    }
    setWavFiles(next);
    setStatus(`Loaded ${files.length} audio file(s).`);
  }

  function resolveAudioFile(row: ManifestRow): File | undefined {
    const norm = row.file_path.replace(/\\/g, '/');
    return wavFiles.get(norm) ?? wavFiles.get(basename(norm));
  }

  async function handleRunAsrBatch() {
    if (manifestRows.length === 0) {
      onError('Load bench/manifest.csv first.');
      return;
    }

    onError(null);
    setRunning('asr');
    const baselineHeap = getUsedHeapMb();
    let maxHeapDelta = baselineHeap !== null ? 0 : null;

    try {
      let coldMs = asrColdStartMs;
      const initStart = performance.now();
      const engine = await ensureAsr();
      if (!asrReady && coldMs === null) {
        coldMs = Math.round(performance.now() - initStart);
        setAsrColdStartMs(coldMs);
      }

      const scriptDomainMap = new Map<string, Domain>();
      for (const s of practiceScripts) {
        scriptDomainMap.set(s.id, s.domain as Domain);
      }

      const out: AsrBatchRun[] = [];
      for (let i = 0; i < manifestRows.length; i++) {
        const row = manifestRows[i];
        const file = resolveAudioFile(row);
        if (!file) {
          setStatus(`Skipping ${row.clip_id}: missing file ${row.file_path}`);
          continue;
        }

        setStatus(`Running ASR (${i + 1}/${manifestRows.length}): ${row.clip_id}`);
        const decoded = await decodeAudioBlob(file);
        const mono = downmixToMono([decoded.samples]);
        const domain = scriptDomainMap.get(row.script_id) ?? 'solar';

        const baseRes = await engine.transcribe(mono, decoded.sampleRate, {
          domain,
          mode: 'baseline',
        });
        const customRes = await engine.transcribe(mono, decoded.sampleRate, {
          domain,
          mode: 'custom',
        });

        const curHeap = getUsedHeapMb();
        if (baselineHeap !== null && curHeap !== null && maxHeapDelta !== null) {
          maxHeapDelta = Math.max(maxHeapDelta, Math.max(0, Number((curHeap - baselineHeap).toFixed(2))));
        }

        out.push({
          clip_id: row.clip_id,
          script_id: row.script_id,
          file_path: row.file_path,
          speaker: row.speaker_pseudonym,
          accent_group: row.accent_group,
          noise_condition: row.noise_condition,
          reference_transcript: row.actual_reference_transcript,
          audioDurationMs: customRes.audioDurationMs || baseRes.audioDurationMs,
          baseline: {
            rawText: baseRes.rawText,
            text: baseRes.text,
            status: baseRes.status,
            latencyMs: baseRes.latencyMs,
          },
          custom: {
            rawText: customRes.rawText,
            text: customRes.text,
            changes: customRes.changes,
            status: customRes.status,
            latencyMs: customRes.latencyMs,
          },
        });
      }

      setAsrRuns(out);
      if (maxHeapDelta !== null) {
        setPeakMemMb(maxHeapDelta);
      }
      setStatus(`Completed ASR batch for ${out.length} clip(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'ASR batch failed');
    } finally {
      setRunning(null);
    }
  }

  async function handleRunTtsBatch() {
    onError(null);
    setRunning('tts');
    const baselineHeap = getUsedHeapMb();
    let maxHeapDelta = peakMemMb;

    try {
      let coldMs = ttsColdStartMs;
      const initStart = performance.now();
      const engine = await ensureTts();
      if (!ttsReady && coldMs === null) {
        coldMs = Math.round(performance.now() - initStart);
        setTtsColdStartMs(coldMs);
      }

      for (const prev of ttsRuns) {
        if (prev.wavUrl) {
          URL.revokeObjectURL(prev.wavUrl);
        }
      }

      const out: TtsBatchRun[] = [];
      for (let i = 0; i < practiceTexts.length; i++) {
        const item = practiceTexts[i];
        setStatus(`Running TTS (${i + 1}/${practiceTexts.length}): ${item.id}`);
        const res = await engine.synthesize(item.text, {
          domain: item.domain as Domain,
          voice,
          speed: 1,
        });

        const wavBytes = encodePcm16Wav(res.samples, res.sampleRate);
        const wavCopy = new Uint8Array(wavBytes.byteLength);
        wavCopy.set(wavBytes);
        const wavBlob = new Blob([wavCopy.buffer], { type: 'audio/wav' });
        const wavUrl = URL.createObjectURL(wavBlob);
        const audioDurationMs = Math.round((res.samples.length / res.sampleRate) * 1000);

        const curHeap = getUsedHeapMb();
        if (baselineHeap !== null && curHeap !== null) {
          const delta = Math.max(0, Number((curHeap - baselineHeap).toFixed(2)));
          maxHeapDelta = maxHeapDelta === null ? delta : Math.max(maxHeapDelta, delta);
        }

        out.push({
          id: item.id,
          domain: item.domain as Domain,
          originalText: res.originalText,
          spokenText: res.spokenText,
          firstAudioMs: res.firstAudioMs,
          totalMs: res.totalMs,
          sampleRate: res.sampleRate,
          audioDurationMs,
          critical_information: item.critical_information,
          wavUrl,
        });
      }

      setTtsRuns(out);
      if (maxHeapDelta !== null) {
        setPeakMemMb(maxHeapDelta);
      }
      setStatus(`Completed TTS batch for ${out.length} practice texts.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'TTS batch failed');
    } finally {
      setRunning(null);
    }
  }

  function handleDownloadResults() {
    const payload = {
      generatedAt: new Date().toISOString(),
      hardware: {
        device: navigator.platform || 'desktop',
        os: navigator.platform || '',
        browser_runtime: navigator.userAgent,
        cpu_gpu: `cores=${navigator.hardwareConcurrency ?? 'unknown'}, asr=${asrDevice || 'unloaded'}, tts=${ttsDevice || 'unloaded'}`,
        ram_mb:
          'deviceMemory' in navigator && typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
            ? Math.round(((navigator as Navigator & { deviceMemory: number }).deviceMemory) * 1024)
            : null,
      },
      conditions: {
        external_network_blocked: offlineChecked,
        uncached_inputs: true,
        warmup_runs: 0,
        measured_runs: asrRuns.length,
        memory_measurement_method:
          peakMemMb !== null ? 'performance.memory.usedJSHeapSize delta (estimate)' : '',
      },
      asr_cold_start_ms: asrColdStartMs,
      tts_cold_start_ms: ttsColdStartMs,
      peak_incremental_memory_mb: peakMemMb,
      asr_runs: asrRuns,
      tts_runs: ttsRuns.map(({ wavUrl: _url, ...rest }) => rest),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'results.json');
  }

  function handleDownloadAllTtsWavs() {
    for (const item of ttsRuns) {
      if (!item.wavUrl) {
        continue;
      }
      const a = document.createElement('a');
      a.href = item.wavUrl;
      a.download = `${item.id}.wav`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  }

  const busy = running !== null || loadingComponent !== null;

  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <div className="status-bar">{status}</div>
        <label className="status-bar">
          <input
            type="checkbox"
            checked={offlineChecked}
            onChange={(e) => setOfflineChecked(e.target.checked)}
            style={{ marginRight: 6 }}
          />
          External network blocked
        </label>
      </div>

      <div className="changes" style={{ marginBottom: 14 }}>
        <span className="label">ASR Batch (Baseline vs Custom on Identical Audio)</span>
        <div className="row" style={{ marginBottom: 10 }}>
          <label className="btn secondary" style={{ display: 'inline-block' }}>
            Load manifest.csv ({manifestRows.length} rows)
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleManifestUpload}
              disabled={busy}
              style={{ display: 'none' }}
            />
          </label>

          <label className="btn secondary" style={{ display: 'inline-block' }}>
            Select WAV Files ({wavFiles.size} mapped)
            <input
              type="file"
              accept="audio/wav,.wav,audio/*"
              multiple
              onChange={handleWavFilesUpload}
              disabled={busy}
              style={{ display: 'none' }}
            />
          </label>

          <button
            className="btn"
            onClick={handleRunAsrBatch}
            disabled={busy || manifestRows.length === 0}
          >
            {running === 'asr' ? 'Running ASR Batch...' : 'Run ASR Batch'}
          </button>
        </div>

        {asrRuns.length > 0 && (
          <div className="status-bar">
            Processed {asrRuns.length} clip(s). ASR cold start: {asrColdStartMs ?? 'already loaded'} ms.
          </div>
        )}
      </div>

      <div className="changes" style={{ marginBottom: 14 }}>
        <span className="label">TTS Batch ({practiceTexts.length} Practice Texts)</span>
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="btn" onClick={handleRunTtsBatch} disabled={busy}>
            {running === 'tts' ? 'Running TTS Batch...' : 'Run TTS Batch'}
          </button>

          {ttsRuns.length > 0 && (
            <button className="btn secondary" onClick={handleDownloadAllTtsWavs} disabled={busy}>
              Download {ttsRuns.length} WAV Samples
            </button>
          )}
        </div>

        {ttsRuns.length > 0 && (
          <div className="history-list">
            {ttsRuns.map((t) => (
              <div key={t.id} className="history-item">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>
                    {t.id} ({t.domain})
                  </strong>
                  <span>
                    firstAudio: {t.firstAudioMs} ms | total: {t.totalMs} ms | dur: {t.audioDurationMs} ms
                  </span>
                </div>
                <div className="status-bar">Spoken: {t.spokenText}</div>
                {t.wavUrl && (
                  <div style={{ marginTop: 6 }}>
                    <audio controls src={t.wavUrl} style={{ height: 30 }} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="row">
        <button
          className="btn"
          onClick={handleDownloadResults}
          disabled={busy || (asrRuns.length === 0 && ttsRuns.length === 0)}
        >
          Download results.json
        </button>
      </div>
    </section>
  );
}
