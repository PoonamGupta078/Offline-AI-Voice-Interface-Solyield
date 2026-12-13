# Mobile Architecture (React Native / Expo + Hermes)

## 1. Shared Code vs Platform Adapters

`src/core/` is compiled independently under `tsconfig.core.json` (`lib: ["ES2022"]`) with zero browser APIs, zero Node APIs, zero `Intl`, and no regex lookbehinds. It can be copied or imported unchanged into an Expo / React Native app running on the **Hermes** JS engine:

- `src/core/types.ts` (`VoiceEngine`, `AgentAdapter`, `DomainContext`, results)
- `src/core/normalize.ts` + `src/core/numberToWords.ts` (TTS pre-processing)
- `src/core/itn.ts` + `src/core/glossary.ts` (ASR post-processing)
- `src/core/entities.ts`, `src/core/sentences.ts`, `src/core/mockAgent.ts`

Only `src/engine/` and `src/ui/` are platform-specific:

| Capability | Web (`src/engine/`) | Mobile (`engine/native/`, planned) |
| --- | --- | --- |
| Audio capture / decode | `MediaRecorder`, `AudioContext`, `audio.ts` | `expo-av` / `react-native-audio-api` -> 16 kHz mono PCM |
| ASR inference | `asr.worker.ts` (`@huggingface/transformers` Whisper ONNX) | `whisper.rn` (`whisper.cpp` GGML `base.en` quantized, CoreML / NNAPI / CPU) |
| TTS inference | `tts.worker.ts` (`kokoro-js` + `DictionaryPhonemizer`) | `sherpa-onnx` React Native bindings or `onnxruntime-react-native` with `Kokoro-82M` ONNX + same `DictionaryPhonemizer` |
| Audio playback | `StreamingAudioPlayer` (`AudioContext` queue) | Native PCM track queue (`react-native-audio-api` / `expo-av`) |
| Persistence | `localStorage` (`GlossaryPanel.tsx`) | `AsyncStorage` / `expo-file-system` |

## 2. Expo & Hermes Integration Path

- **Build mode**: **Expo Development Build / Expo Prebuild** (`npx expo prebuild`) with config plugins for native C++ JSI modules (`whisper.rn`, `onnxruntime-react-native`). Expo Go cannot load custom C++ ONNX/GGML bindings.
- **Execution boundary**: Hermes executes only UI state, `src/core/` normalization/ITN/glossary/mock-agent logic, and JSI bridge calls. Tensor math runs strictly in native C++ threads (Metal/CoreML on iOS, Vulkan/NNAPI/CPU on Android).
- **Mobile `VoiceEngine` adapter**: Implements the exact `VoiceEngine` interface (`initialize`, `transcribe`, `synthesize`, `cancel`, `dispose`), returning the same `TranscriptResult` and `AudioResult` shapes so UI screens call `VoiceEngine` identically across platforms.

## 3. Separate Removable Model Packs

To keep the app binary small and allow offline updates without an app-store release:

1. **Manifest-driven packs**: Each pack (`asr-whisper-base-en-q8`, `tts-kokoro-82m-q8`) carries `{ id, version, url, sha256, sizeBytes }`.
2. **Storage**: Stored outside the JS bundle under `FileSystem.documentDirectory + 'voice-packs/<id>/<version>/'` (`expo-file-system`).
3. **Integrity & lifecycle**: Verify SHA-256 before activating a downloaded pack; expose `deletePack(id)` to reclaim storage; keep at least one fallback state when no pack is installed (`initialize()` returns a clear missing-pack error).

## 4. Verification Boundary

All benchmarks and tests in this repository were run on **desktop / Node / browser** environments. Desktop WebGPU/WASM latency, memory footprint, and battery behavior are **not proof of phone performance**; on-device Android/iOS profiling with `whisper.rn` and `onnxruntime-react-native` is required before claiming mobile latency or memory targets.
