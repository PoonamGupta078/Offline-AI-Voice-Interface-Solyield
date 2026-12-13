# Architecture

## 1. Layer Split

```
src/ui/       React tabs (ASR Playground, TTS Playground, Conversation, Batch Benchmark)
   | calls (UI never called by engine)
   v
src/engine/   Web adapters (WebVoiceEngine, asr.worker, tts.worker, audio, audioPlayer, DictionaryPhonemizer)
   | calls
   v
src/core/     Pure ES2022 TypeScript (types, normalize, itn, glossary, entities, mockAgent, sentences, metrics)
```

- **Strict one-way dependency**: `src/ui` calls `VoiceEngine` (`src/engine`) and `src/core` helpers; `src/engine` and `src/core` never import React or UI code.
- **Independent callability**: `normalizeForSpeech()`, `applyItn()`, `MockAgent`, `VoiceEngine.transcribe()`, and `VoiceEngine.synthesize()` are independently callable and unit-tested.
- **Hermes safety**: `tsconfig.core.json` compiles `src/core` with `"lib": ["ES2022"]` only, guaranteeing zero DOM, `AudioContext`, `MediaRecorder`, `localStorage`, or `Intl` usage, and avoiding ES2018 regex lookbehinds.

## 2. Core Interfaces (`src/core/types.ts`)

- `VoiceEngine`: `initialize(config)`, `transcribe(audio, sampleRate, ctx?)`, `synthesize(text, options?)`, `cancel()`, `dispose()`.
- `AgentAdapter`: `sendMessage({ sessionId, message })` returning `{ response, sessionId }`.
- `Phonemizer` (`src/engine/phonemizer.ts`): `phonemize(text, lang)` isolating G2P from Kokoro (`DictionaryPhonemizer` default vs legacy `EspeakKokoroPhonemizer`).

## 3. Data Flows

- **ASR Mode**: Mic/WAV -> `decodeAudioBlob()` -> `downmixToMono()` -> `prepareAsrAudio()` (16 kHz Float32) -> `evaluateSpeechGate()` -> `asr.worker` (Whisper `base.en` `q8`, WebGPU with WASM fallback) -> `isNonSpeechOrPromptEcho()` -> `baseline` (`rawText`) vs `custom` (`applyItn()` + `correctGlossaryTerms()`) -> side-by-side read-only view with highlighted `changes[]` + entity chips + separate editable box -> Confirm.
- **TTS Mode**: Written text -> `normalizeForSpeech()` (recording `changes[]` trace) -> `splitSentences()` (preserving decimals) -> `tts.worker` (`DictionaryPhonemizer` -> `tts.tokenizer()` -> `tts.generate_from_ids()`, `Kokoro-82M` `q8` WebGPU/WASM) -> chunked `StreamingAudioPlayer` (`AudioContext`) starting playback on sentence 1 -> `firstAudioMs` and `totalMs`.
- **Conversation Mode**: Push-to-Talk / WAV -> ASR (`custom`) -> rule-extracted entity speak-back confirmation (`buildConfirmationPrompt()`) -> user **Confirm** / **Edit** gate -> `MockAgent` (`data/mock_agent/scenarios.json`) -> `normalizeForSpeech()` -> streaming TTS playback with **Cancel** and turn history.

## 4. Workers, Cancellation & Offline Caching

- Whisper and Kokoro run in separate module Web Workers so the main thread stays responsive.
- `cancel()` stops active `AudioContext` playback immediately and terminates + resets whichever worker has an in-flight job, rejecting pending promises cleanly with `'... cancelled'`.
- `public/sw.js` caches same-origin static assets (`solyield-app-v1`) and fetched model/voice assets (`solyield-models-v1`) for offline reloads.

## 5. WER & Technical Scoring Method (`bench/score.py`)

- Whisper frequently outputs digits (`650`, `10:30`, `PV-1024`) while `data/asr/practice_scripts.json` references are written in spoken words (`six hundred and fifty`, `ten thirty`, `P V one zero two four`).
- `bench/score.py` applies **one shared normalizer** (`normalize_for_wer`) identically to both reference and hypothesis (lowercase, expand IDs/codes/times/units, convert digits/decimals/negatives to words, strip punctuation, normalize `"hundred and"` -> `"hundred"`) before calling `jiwer.wer()`.
- Technical accuracy and numeric/ID/unit accuracy are scored separately against each script's `critical_information` list.
