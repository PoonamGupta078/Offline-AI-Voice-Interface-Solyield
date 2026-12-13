# SolYield Challenge 2: Offline AI Voice Interface

Browser-first, offline English voice interface providing local speech recognition (Whisper `base.en` ONNX), neural text-to-speech (Kokoro-82M ONNX), bidirectional domain normalization/ITN, and a deterministic mock agent across four tabs: **ASR Playground**, **TTS Playground**, **Conversation**, and **Batch Benchmark**.

## Architecture Overview

- `src/core/`: Pure ES2022 TypeScript with zero browser APIs, zero DOM, and zero `Intl` (enforced by `tsconfig.core.json` for Hermes/React Native portability).
- `src/engine/`: Browser Web Workers (`asr.worker.ts`, `tts.worker.ts`), audio preprocessing (`audio.ts`), streaming `AudioContext` queue (`audioPlayer.ts`), and `DictionaryPhonemizer` (`cmu-pronouncing-dictionary`, ISC).
- `src/ui/`: React UI tabs (`App.tsx`, `ConversationTab.tsx`, `BatchTab.tsx`, `GlossaryPanel.tsx`, `EntityChips.tsx`).
- `public/sw.js`: Service Worker caching app shell, WASM runtimes, and fetched model/voice assets for offline reloads.
- `bench/`: Python `jiwer` scoring harness (`score.py`, `test_score.py`, `manifest.csv`).

## Setup & Run

### Prerequisites
- Node.js 20+ (verified on v26.7.0) and npm
- Python 3.11+ (only for `bench/score.py` scoring)

### 1. Install Dependencies

```bash
npm install
```

Optional Python scoring environment:

```bash
python -m venv bench/.venv
bench/.venv/Scripts/python.exe -m pip install jiwer
```

### 2. Development & Production Preview

```bash
npm run dev
```

For Service Worker and offline reload testing on a static local server:

```bash
npm run build
npm run preview
```

### 3. Caching Models for Offline Use

1. Open the app while online (`npm run dev` or `npm run preview`).
2. Click **Load ASR** and **Load TTS** (or run one ASR clip and one TTS synthesis) so `@huggingface/transformers`, `kokoro-js`, and `public/sw.js` cache:
   - `onnx-community/whisper-base.en` (`q8`)
   - `onnx-community/Kokoro-82M-v1.0-ONNX` (`q8` / `fp32`) and voice `.bin` files
3. Disconnect the network (or enable DevTools Offline mode) and reload. The header shows `Offline` and `SW: active`, and all modes continue running locally in Web Workers.

## Audio Format & Preprocessing (`src/engine/audio.ts`)

- **Accepted inputs**: Microphone recording (`MediaRecorder` decoded via `AudioContext`) and uploaded audio files (PCM 8/16/24/32-bit and IEEE float32 WAV decoded directly; other browser-supported formats decoded via `AudioContext`).
- **Preprocessing**: Channels are downmixed to mono and linearly resampled to **16,000 Hz `Float32Array`**.
- **Silence / noise gate**: `evaluateSpeechGate()` rejects empty audio, clips shorter than 250 ms, low-energy silence (`peak < 0.012` or `rms < 0.003`), and flat stationary noise (`activeCount < 2` or `maxFrame < noiseFloor * 1.5`) before invoking Whisper, returning `status: 'no_speech'`.
- **Long-audio chunking**: Audio longer than 25 s is split into 25 s windows with 2 s overlap and merged with boundary word deduplication.

## Tests & Checks

```bash
npm run typecheck
npm test
npm run build
bench/.venv/Scripts/python.exe -m unittest -v bench/test_score.py
```

## Offline Batch Benchmarking

1. Fill `bench/manifest.csv` with your consented WAV paths, `script_id`, `speaker_pseudonym`, `accent_group`, `noise_condition`, and `actual_reference_transcript`.
2. Open the **Batch Benchmark** tab, load `manifest.csv` and the WAV files, run **ASR Batch** (runs both `baseline` and `custom` on identical audio) and **TTS Batch**, and click **Download results.json**.
3. Save `results.json` under `bench/` and run:

```bash
bench/.venv/Scripts/python.exe bench/score.py bench/results.json bench/report.json
```

`bench/report.json` follows `data/evaluation/benchmark_template.json`; any unmeasured fields stay `null`.
