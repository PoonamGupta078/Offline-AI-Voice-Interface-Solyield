# Models and Runtime Dependencies

Every model, runtime, voice, and phonemizer used by this app is tracked here. Unverified sizes or SHA-256 values are left blank until checked against downloaded local artifacts.

## Runtime Libraries

| Component | Package / Source | Version | License | Commercial Use | Notes |
| --- | --- | --- | --- | --- | --- |
| Browser ML runtime | `@huggingface/transformers` | `4.3.2` (`^4.3.2`) | Apache-2.0 | Yes | Verified via `npm view @huggingface/transformers`. Runs ONNX Runtime Web (WebGPU / WASM). |
| Kokoro JS wrapper | `kokoro-js` | `1.2.1` (`^1.2.1`) | Apache-2.0 | Yes | Verified via `node_modules/kokoro-js/package.json`. `tts.worker.ts` calls `tts.tokenizer(phonemes)` + `tts.generate_from_ids(input_ids)` directly. |
| Phonemizer (Default, Impl B) | `cmu-pronouncing-dictionary` + `DictionaryPhonemizer` | `3.0.0` | **ISC** | **Yes** | Verified via `node_modules/cmu-pronouncing-dictionary/license`. 134k+ entry dictionary with ARPAbet-to-Kokoro-IPA mapping, inflection rules, and OOV spell-out fallback. |
| Phonemizer (Legacy/Unused, Impl A) | `phonemizer` (`xenova/phonemizer.js`) | `1.2.1` | Apache-2.0 wrapper; **GPL-3.0** `eSpeak-NG` WASM | **No (Copyleft risk)** | Bypassed at runtime by `DictionaryPhonemizer`, but still pulled into `tts.worker` bundle transitively by `kokoro-js`'s top-level import (`kokoro-js` dependency). To exclude it from the bundle completely, load `StyleTextToSpeech2Model` + `AutoTokenizer` directly from `@huggingface/transformers`. |
| UI framework | `react`, `react-dom` | `^19.0.0` | MIT | Yes | Browser UI only; excluded from `src/core`. |

## Models

| Role | Model / Revision | Source URL | Format / Quantization | Download Size | SHA-256 | License | Runtime |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ASR (Baseline) | `onnx-community/whisper-base.en` | https://huggingface.co/onnx-community/whisper-base.en | ONNX (`q8`) | TBD on local cache | TBD on local cache | Apache-2.0 (OpenAI Whisper weights) | `@huggingface/transformers` (WebGPU / WASM) |
| TTS | `onnx-community/Kokoro-82M-v1.0-ONNX` | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX | ONNX (`q8` default; `fp32` selectable) | TBD on local cache | TBD on local cache | Apache-2.0 (`hexgrad/Kokoro-82M` weights) | `kokoro-js` + ONNX Runtime Web |

## Voices

| Voice ID | Language | Source | License |
| --- | --- | --- | --- |
| `af_heart`, `af_bella`, `am_michael`, `bf_emma`, `bm_george` | `en-us` / `en-gb` | `onnx-community/Kokoro-82M-v1.0-ONNX/voices/*.bin` | Apache-2.0 (Kokoro-82M repository) |
