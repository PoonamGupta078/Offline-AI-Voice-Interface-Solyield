import { dictionary } from 'cmu-pronouncing-dictionary';
import type { Phonemizer } from './phonemizer';

export const KOKORO_ALLOWED_CHARS = new Set(
  Array.from(
    '$;:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ'
  )
);

const ARPABET_CONSONANTS: Record<string, string> = {
  B: 'b',
  CH: 'ʧ',
  D: 'd',
  DH: 'ð',
  F: 'f',
  G: 'ɡ',
  HH: 'h',
  JH: 'ʤ',
  K: 'k',
  L: 'l',
  M: 'm',
  N: 'n',
  NG: 'ŋ',
  P: 'p',
  R: 'ɹ',
  S: 's',
  SH: 'ʃ',
  T: 't',
  TH: 'θ',
  V: 'v',
  W: 'w',
  Y: 'j',
  Z: 'z',
  ZH: 'ʒ',
};

const LETTER_IPA: Record<string, string> = {
  A: 'ˈeɪ',
  B: 'bˈi',
  C: 'sˈi',
  D: 'dˈi',
  E: 'ˈi',
  F: 'ˈɛf',
  G: 'ʤˈi',
  H: 'ˈeɪʧ',
  I: 'ˈaɪ',
  J: 'ʤˈeɪ',
  K: 'kˈeɪ',
  L: 'ˈɛl',
  M: 'ˈɛm',
  N: 'ˈɛn',
  O: 'ˈoʊ',
  P: 'pˈi',
  Q: 'kjˈu',
  R: 'ˈɑɹ',
  S: 'ˈɛs',
  T: 'tˈi',
  U: 'jˈu',
  V: 'vˈi',
  W: 'dˈʌbəljˌu',
  X: 'ˈɛks',
  Y: 'wˈaɪ',
  Z: 'zˈi',
};

const TECH_ARPABET_OVERRIDES: Record<string, string> = {
  kilowatt: 'K IH1 L AH0 W AA2 T',
  kilowatts: 'K IH1 L AH0 W AA2 T S',
  megawatt: 'M EH1 G AH0 W AA2 T',
  megawatts: 'M EH1 G AH0 W AA2 T S',
  kilohertz: 'K IH1 L AH0 HH ER2 T S',
  milliampere: 'M IH2 L IY0 AE1 M P IH0 R',
  milliamperes: 'M IH2 L IY0 AE1 M P IH0 R Z',
  millivolt: 'M IH1 L IY0 V OW2 L T',
  millivolts: 'M IH1 L IY0 V OW2 L T S',
  derating: 'D IY0 R EY1 T IH0 NG',
  overvoltage: 'OW2 V ER0 V OW1 L T IH0 JH',
  irradiance: 'IH0 R EY1 D IY0 AH0 N S',
  soiling: 'S OY1 L IH0 NG',
  curtailment: 'K ER0 T EY1 L M AH0 N T',
  paisa: 'P AY1 S AH0',
  paise: 'P AY1 S EY0',
  ampere: 'AE1 M P IH0 R',
  amperes: 'AE1 M P IH0 R Z',
  rupees: 'R UW0 P IY1 Z',
  rupee: 'R UW0 P IY1',
};

function arpabetVowelToIpa(phone: string, stress: string, lang: 'en-us' | 'en-gb'): string {
  const prefix = stress === '1' ? 'ˈ' : stress === '2' ? 'ˌ' : '';
  let ipa = '';

  switch (phone) {
    case 'AA':
      ipa = lang === 'en-gb' ? 'ɑː' : 'ɑ';
      break;
    case 'AE':
      ipa = 'æ';
      break;
    case 'AH':
      ipa = stress === '0' ? 'ə' : 'ʌ';
      break;
    case 'AO':
      ipa = 'ɔ';
      break;
    case 'AW':
      ipa = 'aʊ';
      break;
    case 'AY':
      ipa = 'aɪ';
      break;
    case 'EH':
      ipa = 'ɛ';
      break;
    case 'ER':
      if (lang === 'en-gb') {
        ipa = stress === '0' ? 'ə' : 'ɜː';
      } else {
        ipa = stress === '0' ? 'ɚ' : 'ɜɹ';
      }
      break;
    case 'EY':
      ipa = 'eɪ';
      break;
    case 'IH':
      ipa = 'ɪ';
      break;
    case 'IY':
      ipa = 'i';
      break;
    case 'OW':
      ipa = lang === 'en-gb' ? 'əʊ' : 'oʊ';
      break;
    case 'OY':
      ipa = 'ɔɪ';
      break;
    case 'UH':
      ipa = 'ʊ';
      break;
    case 'UW':
      ipa = 'u';
      break;
    default:
      ipa = phone.toLowerCase();
  }

  return `${prefix}${ipa}`;
}

export function arpabetToKokoroIpa(arpabet: string, lang: 'en-us' | 'en-gb' = 'en-us'): string {
  const clean = arpabet.replace(/#.*$/, '').trim();
  if (!clean) {
    return '';
  }

  const parts = clean.split(/\s+/);
  let out = '';

  for (const token of parts) {
    const match = /^([A-Z]+)([012])?$/.exec(token);
    if (!match) {
      continue;
    }
    const base = match[1];
    const stress = match[2];
    if (stress !== undefined) {
      out += arpabetVowelToIpa(base, stress, lang);
    } else if (base in ARPABET_CONSONANTS) {
      out += ARPABET_CONSONANTS[base];
    }
  }

  return out;
}

function lookupRawCmu(word: string): string | undefined {
  const raw = TECH_ARPABET_OVERRIDES[word] ?? dictionary[word];
  if (!raw) {
    return undefined;
  }
  return raw.replace(/#.*$/, '').trim();
}

function tryInflectedLookup(lower: string, lang: 'en-us' | 'en-gb'): string | null {
  const direct = lookupRawCmu(lower);
  if (direct) {
    return arpabetToKokoroIpa(direct, lang);
  }

  if (lower.endsWith('s') && lower.length > 3) {
    const stem = lower.slice(0, -1);
    const stemArpa = lookupRawCmu(stem);
    if (stemArpa) {
      const last = stemArpa.split(/\s+/).pop() ?? '';
      const suffix = /[PTKF]$|TH$/.test(last) ? 's' : /[SZ]$|CH$|SH$|JH$|ZH$/.test(last) ? 'ɪz' : 'z';
      return arpabetToKokoroIpa(stemArpa, lang) + suffix;
    }
  }

  if (lower.endsWith('es') && lower.length > 4) {
    const stem = lower.slice(0, -2);
    const stemArpa = lookupRawCmu(stem);
    if (stemArpa) {
      return arpabetToKokoroIpa(stemArpa, lang) + 'ɪz';
    }
  }

  if (lower.endsWith('ed') && lower.length > 4) {
    for (const stem of [lower.slice(0, -2), lower.slice(0, -1)]) {
      const stemArpa = lookupRawCmu(stem);
      if (stemArpa) {
        const last = stemArpa.split(/\s+/).pop() ?? '';
        const suffix = /[TD]$/.test(last) ? 'ɪd' : /[PKFS]$|SH$|CH$|TH$/.test(last) ? 't' : 'd';
        return arpabetToKokoroIpa(stemArpa, lang) + suffix;
      }
    }
  }

  if (lower.endsWith('ing') && lower.length > 5) {
    for (const stem of [lower.slice(0, -3), `${lower.slice(0, -3)}e`]) {
      const stemArpa = lookupRawCmu(stem);
      if (stemArpa) {
        return arpabetToKokoroIpa(stemArpa, lang) + 'ɪŋ';
      }
    }
  }

  if (lower.endsWith('ly') && lower.length > 4) {
    const stemArpa = lookupRawCmu(lower.slice(0, -2));
    if (stemArpa) {
      return arpabetToKokoroIpa(stemArpa, lang) + 'li';
    }
  }

  return null;
}

function spellOutWord(word: string, lang: 'en-us' | 'en-gb'): string {
  const letters: string[] = [];
  for (let i = 0; i < word.length; i++) {
    const ch = word[i].toUpperCase();
    if (ch === 'Z' && lang === 'en-gb') {
      letters.push('zˈɛd');
    } else if (ch in LETTER_IPA) {
      letters.push(LETTER_IPA[ch]);
    }
  }
  return letters.join(' ');
}

function phonemizeWord(word: string, lang: 'en-us' | 'en-gb'): string {
  if (/^[A-Z]$/.test(word)) {
    if (word === 'Z' && lang === 'en-gb') {
      return 'zˈɛd';
    }
    return LETTER_IPA[word] ?? '';
  }

  const lower = word.toLowerCase();
  if (lower === 'a') {
    return 'ə';
  }
  if (lower === 'i') {
    return 'ˈaɪ';
  }

  if (lower.includes('-')) {
    const pieces = lower.split('-').filter(Boolean);
    const pieceIpa = pieces.map((p) => phonemizeWord(p, lang));
    return pieceIpa.join(' ');
  }

  const found = tryInflectedLookup(lower, lang);
  if (found) {
    return found;
  }

  if (lower.endsWith("'s") && lower.length > 2) {
    const base = tryInflectedLookup(lower.slice(0, -2), lang);
    if (base) {
      return `${base}z`;
    }
  }

  return spellOutWord(word, lang);
}

function sanitizeKokoroIpa(ipa: string): string {
  let out = '';
  for (let i = 0; i < ipa.length; i++) {
    const ch = ipa[i];
    if (KOKORO_ALLOWED_CHARS.has(ch)) {
      out += ch;
    }
  }
  return out.replace(/  +/g, ' ').trim();
}

export class DictionaryPhonemizer implements Phonemizer {
  readonly id = 'cmudict-g2p';
  readonly license = 'ISC (cmu-pronouncing-dictionary)';
  readonly isCopyleftRisk = false;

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

    const parts = cleaned.split(/([A-Za-z][A-Za-z'-]*)/g);
    const out: string[] = [];

    for (const part of parts) {
      if (!part) {
        continue;
      }
      if (/^[A-Za-z]/.test(part)) {
        out.push(phonemizeWord(part, lang));
      } else {
        out.push(part);
      }
    }

    return sanitizeKokoroIpa(out.join(''));
  }
}
