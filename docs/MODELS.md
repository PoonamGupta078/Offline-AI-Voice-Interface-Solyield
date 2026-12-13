# Models and Dependencies

Every model, runtime library, voice, and phonemizer used by this app is listed below with its exact source, size, SHA-256 checksum, and license.

## Runtime Libraries

| Component | Package | Version | License | Closed-Source Commercial Use | Notes |
| --- | --- | --- | --- | --- | --- |
| Browser ML runtime | `@huggingface/transformers` | `4.3.2` (`^4.3.2`) | Apache-2.0 | Yes | Runs Whisper ONNX locally via ONNX Runtime Web (WebGPU or WASM). |
| Kokoro JS wrapper | `kokoro-js` | `1.2.1` (`^1.2.1`) | Apache-2.0 | Yes | `tts.worker.ts` calls `tts.tokenizer(phonemes)` and `tts.generate_from_ids(input_ids)`. |
| Phonemizer (Default) | `cmu-pronouncing-dictionary` + `DictionaryPhonemizer` | `3.0.0` | ISC | Yes | 134k+ word dictionary with ARPAbet-to-Kokoro-IPA mapping and letter spell-out fallback. |
| Phonemizer (Legacy/Unused) | `phonemizer` (`xenova/phonemizer.js`) | `1.2.1` | Apache-2.0 wrapper; **GPL-3.0** `eSpeak-NG` WASM | No (Copyleft risk) | Bypassed at runtime by `DictionaryPhonemizer`, though pulled into `tts.worker` bundle transitively by `kokoro-js`'s top-level import. Replace `kokoro-js` with direct `StyleTextToSpeech2Model` + `AutoTokenizer` from `@huggingface/transformers` to drop it from the bundle completely. |
| UI framework | `react`, `react-dom` | `^19.0.0` | MIT | Yes | Used only in `src/ui/` (never imported by `src/core/`). |

## Models (Existing Public ONNX Artifacts)

| Role | Model / File | Source URL | Quantization | Size (Bytes) | SHA-256 | License | Runtime |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ASR Encoder | `onnx-community/whisper-base.en` (`onnx/encoder_model_quantized.onnx`) | https://huggingface.co/onnx-community/whisper-base.en | `q8` | 23,201,320 | `6e8001198c490bbae018c0044f630c2915efb826bad957006ce36152d0ab2a10` | Apache-2.0 (OpenAI Whisper) | `@huggingface/transformers` (WebGPU / WASM) |
| ASR Decoder | `onnx-community/whisper-base.en` (`onnx/decoder_model_merged_quantized.onnx`) | https://huggingface.co/onnx-community/whisper-base.en | `q8` | 53,692,803 | `dd4761a3f7add26afda3512abff4706920404c2517e85a9f2ff090b0c0987909` | Apache-2.0 (OpenAI Whisper) | `@huggingface/transformers` (WebGPU / WASM) |
| TTS (Default) | `onnx-community/Kokoro-82M-v1.0-ONNX` (`onnx/model_quantized.onnx`) | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX | `q8` | 92,361,116 | `fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478` | Apache-2.0 (`hexgrad/Kokoro-82M`) | `kokoro-js` + ONNX Runtime Web |
| TTS (Optional) | `onnx-community/Kokoro-82M-v1.0-ONNX` (`onnx/model.onnx`) | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX | `fp32` | 325,532,232 | `8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb` | Apache-2.0 (`hexgrad/Kokoro-82M`) | `kokoro-js` + ONNX Runtime Web (WebGPU) |

## Voices

| Voice IDs | Language | Source | License |
| --- | --- | --- | --- |
| `af_heart`, `af_bella`, `am_michael`, `bf_emma`, `bm_george` | `en-us` / `en-gb` | `onnx-community/Kokoro-82M-v1.0-ONNX/voices/*.bin` | Apache-2.0 |
