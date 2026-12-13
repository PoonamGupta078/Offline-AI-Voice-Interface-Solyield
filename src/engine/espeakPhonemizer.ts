import { phonemize as espeakPhonemize } from 'phonemizer';
import type { Phonemizer } from './phonemizer';

export class EspeakKokoroPhonemizer implements Phonemizer {
  readonly id = 'espeak-kokoro';
  readonly license = 'Apache-2.0 wrapper + eSpeak-NG WASM (GPL-3.0)';
  readonly isCopyleftRisk = true;

  async phonemize(text: string, lang: 'en-us' | 'en-gb' = 'en-us'): Promise<string> {
    const cleaned = text
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[^\S \n]/g, ' ')
      .replace(/  +/g, ' ')
      .trim();

    if (!cleaned) {
      return '';
    }

    const parts = cleaned.split(/(\s*[;:,.!?—…"(){}[\]]+\s*)/g);
    const out: string[] = [];

    for (const part of parts) {
      if (!part) {
        continue;
      }
      if (/^[\s;:,.!?—…"(){}[\]]+$/.test(part)) {
        out.push(part);
      } else {
        const phones = await espeakPhonemize(part, lang);
        out.push(Array.isArray(phones) ? phones.join(' ') : String(phones));
      }
    }

    let ipa = out
      .join('')
      .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
      .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
      .replace(/ʲ/g, 'j')
      .replace(/r/g, 'ɹ')
      .replace(/x/g, 'k')
      .replace(/ɬ/g, 'l')
      .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
      .replace(/ z(?=[;:,.!?—…" ]|$)/g, 'z');

    if (lang === 'en-us') {
      ipa = ipa.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
    }

    return ipa.trim();
  }
}
