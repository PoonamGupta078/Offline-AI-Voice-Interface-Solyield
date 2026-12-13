import { useRef, useState } from 'react';
import { buildConfirmationPrompt } from '../core/entities';
import { MockAgent } from '../core/mockAgent';
import { normalizeForSpeech } from '../core/normalize';
import type { Domain, GlossaryEntry, TextChange } from '../core/types';
import { decodeAudioBlob, downmixToMono } from '../engine/audio';
import type { StreamingAudioPlayer } from '../engine/audioPlayer';
import type { WebVoiceEngine } from '../engine/webVoiceEngine';
import { EntityChips } from './EntityChips';

type ConversationState =
  | 'idle'
  | 'recording'
  | 'processing'
  | 'awaiting_confirm'
  | 'speaking'
  | 'error';

interface PendingTurn {
  rawText: string;
  automaticText: string;
  changes: TextChange[];
  confirmationPrompt: string;
}

interface HistoryEntry {
  id: number;
  timestamp: string;
  scenarioId: string;
  domain: Domain;
  originalAsrText: string;
  correctedAsrText: string;
  confirmedUserText: string;
  agentResponseText: string;
  spokenResponseText: string;
}

interface ConversationTabProps {
  ensureAsr: () => Promise<WebVoiceEngine>;
  ensureTts: () => Promise<WebVoiceEngine>;
  onEngineCancelled: (component: 'asr' | 'tts' | 'both') => void;
  engine: WebVoiceEngine | null;
  player: StreamingAudioPlayer | null;
  voice: string;
  glossaryEntries: GlossaryEntry[];
  loadingComponent: 'asr' | 'tts' | null;
  onError: (msg: string | null) => void;
}

export function ConversationTab({
  ensureAsr,
  ensureTts,
  onEngineCancelled,
  engine,
  player,
  voice,
  glossaryEntries,
  loadingComponent,
  onError,
}: ConversationTabProps) {
  const agentRef = useRef<MockAgent>(new MockAgent());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const cancelledRef = useRef(false);

  const scenarios = agentRef.current.getScenarios();
  const [scenarioId, setScenarioId] = useState(scenarios[0]?.id ?? 'M01');
  const [sessionSeq, setSessionSeq] = useState(1);
  const [state, setState] = useState<ConversationState>('idle');
  const [notice, setNotice] = useState<string | null>(null);

  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [draftText, setDraftText] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [confirmSpeaking, setConfirmSpeaking] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const activeScenario = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0];
  const sessionId = `${scenarioId}-${sessionSeq}`;

  function formatTimestamp(): string {
    return new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function handleResetSession() {
    handleCancel();
    agentRef.current.resetSession(sessionId);
    setSessionSeq((n) => n + 1);
    setPending(null);
    setDraftText('');
    setHistory([]);
    setNotice(null);
    onError(null);
    setState('idle');
  }

  function handleScenarioChange(nextId: string) {
    handleCancel();
    setScenarioId(nextId);
    setSessionSeq((n) => n + 1);
    setPending(null);
    setDraftText('');
    setNotice(null);
    onError(null);
    setState('idle');
  }

  async function speakConfirmation(summaryText: string) {
    setConfirmSpeaking(true);
    player?.reset();
    const playPromises: Promise<void>[] = [];

    try {
      const voiceEngine = await ensureTts();
      if (cancelledRef.current) {
        return;
      }
      await voiceEngine.synthesize(summaryText, {
        domain: activeScenario.domain,
        voice,
        speed: 1,
        onChunk: (chunk) => {
          if (cancelledRef.current || !player) {
            return;
          }
          playPromises.push(player.enqueue(chunk.samples, chunk.sampleRate));
        },
      });
      await Promise.all(playPromises);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Confirmation TTS failed';
      if (!msg.includes('cancelled')) {
        setNotice(`Confirmation audio skipped: ${msg}`);
      }
    } finally {
      setConfirmSpeaking(false);
    }
  }

  function stopConfirmationAudio() {
    if (confirmSpeaking) {
      player?.stop();
      engine?.cancel();
      onEngineCancelled('tts');
      setConfirmSpeaking(false);
    }
  }

  async function processSpeechAudio(samples: Float32Array, sampleRate: number) {
    cancelledRef.current = false;
    setState('processing');
    setNotice(null);
    onError(null);

    try {
      const voiceEngine = await ensureAsr();
      if (cancelledRef.current) {
        return;
      }
      const res = await voiceEngine.transcribe(samples, sampleRate, {
        domain: activeScenario.domain,
        glossaryEntries,
        mode: 'custom',
      });

      if (cancelledRef.current) {
        return;
      }

      if (res.status !== 'ok' || !res.text.trim()) {
        setNotice(
          res.status === 'invalid_audio'
            ? 'Invalid audio input.'
            : 'No speech detected. Try speaking again.'
        );
        setState('idle');
        return;
      }

      const { summaryText } = buildConfirmationPrompt(res.text);
      setPending({
        rawText: res.rawText,
        automaticText: res.text,
        changes: res.changes,
        confirmationPrompt: summaryText,
      });
      setDraftText(res.text);
      setIsEditing(false);
      setState('awaiting_confirm');
      void speakConfirmation(summaryText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ASR failed';
      if (msg.includes('cancelled')) {
        setState('idle');
      } else {
        onError(msg);
        setState('error');
      }
    }
  }

  async function handleStartTalk() {
    onError(null);
    setNotice(null);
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
            await processSpeechAudio(decoded.samples, decoded.sampleRate);
          } catch (err) {
            onError(err instanceof Error ? err.message : 'Could not decode mic audio');
            setState('error');
          }
        })();
      };

      recorder.start();
      setState('recording');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Microphone access denied');
      setState('error');
    }
  }

  function handleStopTalk() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      setState('processing');
    } else {
      setState('idle');
    }
  }

  async function handleWavTurn(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    setState('processing');
    onError(null);
    setNotice(null);
    try {
      const decoded = await decodeAudioBlob(file);
      const mono = downmixToMono([decoded.samples]);
      await processSpeechAudio(mono, decoded.sampleRate);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to decode uploaded audio');
      setState('error');
    }
  }

  async function handleSendConfirmed() {
    const message = draftText.trim();
    if (!message || !pending) {
      return;
    }

    stopConfirmationAudio();
    cancelledRef.current = false;
    onError(null);
    setNotice(null);
    setState('processing');

    try {
      const reply = await agentRef.current.sendMessage({ sessionId, message });
      const { spokenText } = normalizeForSpeech(reply.response, {
        domain: activeScenario.domain,
      });

      const entry: HistoryEntry = {
        id: Date.now(),
        timestamp: formatTimestamp(),
        scenarioId: activeScenario.id,
        domain: activeScenario.domain,
        originalAsrText: pending.rawText,
        correctedAsrText: pending.automaticText,
        confirmedUserText: message,
        agentResponseText: reply.response,
        spokenResponseText: spokenText,
      };

      setHistory((prev) => [...prev, entry]);
      setPending(null);
      setDraftText('');

      setState('speaking');
      player?.reset();
      const playPromises: Promise<void>[] = [];

      const voiceEngine = await ensureTts();
      if (cancelledRef.current) {
        setState('idle');
        return;
      }

      await voiceEngine.synthesize(reply.response, {
        domain: activeScenario.domain,
        voice,
        speed: 1,
        onChunk: (chunk) => {
          if (cancelledRef.current || !player) {
            return;
          }
          playPromises.push(player.enqueue(chunk.samples, chunk.sampleRate));
        },
      });

      await Promise.all(playPromises);
      if (!cancelledRef.current) {
        setState('idle');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Conversation turn failed';
      if (msg.includes('cancelled')) {
        setState('idle');
      } else {
        onError(msg);
        setState('error');
      }
    }
  }

  function handleDiscardDraft() {
    stopConfirmationAudio();
    setPending(null);
    setDraftText('');
    setIsEditing(false);
    setState('idle');
  }

  function handleCancel() {
    cancelledRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
    const tracks = streamRef.current?.getTracks() ?? [];
    tracks.forEach((t) => t.stop());
    streamRef.current = null;

    player?.stop();
    engine?.cancel();
    onEngineCancelled('both');
    setConfirmSpeaking(false);
    if (state === 'processing' || state === 'speaking' || state === 'recording') {
      setState('idle');
    }
  }

  const busy = state === 'processing' || state === 'speaking' || loadingComponent !== null;

  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
        <div className="row">
          <label>
            <span className="label">Scenario</span>
            <select
              value={scenarioId}
              onChange={(e) => handleScenarioChange(e.target.value)}
              disabled={state === 'recording' || busy}
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} ({s.domain})
                </option>
              ))}
            </select>
          </label>

          <button
            className="btn secondary"
            onClick={handleResetSession}
            disabled={state === 'recording' || busy}
          >
            Reset Session ({sessionId})
          </button>
        </div>

        <span className={`badge state-${state === 'speaking' || state === 'awaiting_confirm' ? 'processing' : state}`}>
          State: {state}
        </span>
      </div>

      <div className="row" style={{ marginBottom: 14 }}>
        {state !== 'recording' ? (
          <button
            className="btn"
            onClick={handleStartTalk}
            disabled={busy || state === 'awaiting_confirm'}
          >
            Push to Talk
          </button>
        ) : (
          <button className="btn danger" onClick={handleStopTalk}>
            Stop &amp; Transcribe
          </button>
        )}

        <label className="btn secondary" style={{ display: 'inline-block' }}>
          Upload WAV Turn
          <input
            type="file"
            accept="audio/wav,audio/*"
            onChange={handleWavTurn}
            disabled={busy || state === 'recording' || state === 'awaiting_confirm'}
            style={{ display: 'none' }}
          />
        </label>

        {(state === 'processing' || state === 'speaking' || confirmSpeaking) && (
          <button className="btn danger" onClick={handleCancel}>
            Cancel
          </button>
        )}
      </div>

      {notice && <div className="status-bar" style={{ marginBottom: 12 }}>{notice}</div>}

      {pending && (
        <div className="changes" style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 8 }}>
            <span className="label">
              Confirmation Speak-Back {confirmSpeaking ? '(speaking...)' : ''}
            </span>
            <div className="status-bar">{pending.confirmationPrompt}</div>
          </div>

          <div style={{ marginBottom: 8 }}>
            <span className="label">Original ASR Text</span>
            <div className="status-bar">{pending.rawText}</div>
          </div>

          {pending.rawText !== pending.automaticText && (
            <div style={{ marginBottom: 8 }}>
              <span className="label">Corrected ASR Text</span>
              <div className="status-bar">{pending.automaticText}</div>
            </div>
          )}

          <div style={{ marginBottom: 10 }}>
            <span className="label">Message to Send</span>
            <textarea
              className={`box ${isEditing ? 'editable' : ''}`}
              readOnly={!isEditing}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
          </div>

          <EntityChips text={draftText} confirmed={false} />

          <div className="row">
            <button
              className="btn"
              onClick={handleSendConfirmed}
              disabled={!draftText.trim() || busy}
            >
              Confirm
            </button>
            <button
              className="btn secondary"
              onClick={() => {
                stopConfirmationAudio();
                setIsEditing((prev) => !prev);
              }}
              disabled={busy}
            >
              {isEditing ? 'Done Editing' : 'Edit'}
            </button>
            <button
              className="btn secondary"
              onClick={() => {
                cancelledRef.current = false;
                void speakConfirmation(pending.confirmationPrompt);
              }}
              disabled={busy || confirmSpeaking}
            >
              Replay Prompt
            </button>
            <button className="btn secondary" onClick={handleDiscardDraft} disabled={busy}>
              Discard
            </button>
          </div>
        </div>
      )}

      <div>
        <span className="label">Conversation History ({history.length})</span>
        {history.length === 0 ? (
          <div className="status-bar">
            No turns yet. Record or upload a turn for {activeScenario.id} ({activeScenario.domain}).
          </div>
        ) : (
          <div className="history-list">
            {history.map((item) => (
              <div key={item.id} className="history-item">
                <div className="meta" style={{ marginTop: 0, marginBottom: 6 }}>
                  <span>{item.timestamp}</span>
                  <span>
                    {item.scenarioId} ({item.domain})
                  </span>
                </div>
                <div>
                  <strong>User (confirmed):</strong> {item.confirmedUserText}
                </div>
                <EntityChips text={item.confirmedUserText} confirmed={true} />
                <div className="status-bar">
                  <strong>ASR raw:</strong> {item.originalAsrText} | <strong>ASR corrected:</strong>{' '}
                  {item.correctedAsrText}
                </div>
                <div style={{ marginTop: 6 }}>
                  <strong>Agent (original):</strong> {item.agentResponseText}
                </div>
                <div className="status-bar">
                  <strong>TTS spoken:</strong> {item.spokenResponseText}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
