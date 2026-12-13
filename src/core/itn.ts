import { correctGlossaryTerms, type GlossaryEntry } from './glossary';
import type { Domain, TextChange } from './types';

export interface ItnOptions {
  domain?: Domain;
  protectedTerms?: string[];
  glossaryEntries?: GlossaryEntry[];
  enableGlossary?: boolean;
}

export interface ItnResult {
  text: string;
  changes: TextChange[];
}

const DIGIT_MAP: Record<string, string> = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

const SMALL_MAP: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS_MAP: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALE_MAP: Record<string, number> = {
  thousand: 1000,
  million: 1_000_000,
  billion: 1_000_000_000,
};

const KNOWN_ACRONYMS = new Set(['MPPT', 'BESS', 'SOC', 'PV', 'DC', 'AC', 'IST', 'UTC', 'GMT']);

const NON_ID_PREFIXES = new Set([
  'AT',
  'BY',
  'IN',
  'ON',
  'TO',
  'OR',
  'OF',
  'IS',
  'AS',
  'IT',
  'NO',
  'SO',
  'IF',
  'DO',
  'GO',
  'WE',
  'HE',
  'ME',
  'MY',
  'UP',
  'US',
  'AM',
  'PM',
]);

const LABEL_BEFORE_ONE = new Set([
  'string',
  'inverter',
  'mppt',
  'row',
  'platform',
  'phase',
  'unit',
  'line',
  'channel',
  'bus',
  'rack',
  'module',
  'cell',
  'bay',
  'panel',
  'bank',
  'number',
  'phase',
  'part',
  'step',
  'stage',
]);

const UNIT_AFTER_ONE = new Set([
  'kilowatt',
  'kilowatts',
  'kilowatt-hour',
  'kilowatt-hours',
  'megawatt',
  'megawatts',
  'watt',
  'watts',
  'volt',
  'volts',
  'ampere',
  'amperes',
  'amp',
  'amps',
  'percent',
  'minute',
  'minutes',
  'hour',
  'hours',
  'kw',
  'kwh',
  'mwp',
  'kwp',
  'mw',
  'mwh',
  'v',
  'a',
]);

function digitWordsToDigits(phrase: string): string | null {
  const words = phrase.trim().split(/\s+/);
  let out = '';
  for (const w of words) {
    const d = DIGIT_MAP[w.toLowerCase()];
    if (d === undefined) {
      return null;
    }
    out += d;
  }
  return out || null;
}

function parseNumberWords(phrase: string): number | null {
  const rawTokens = phrase
    .toLowerCase()
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return null;
  }

  let total = 0;
  let current = 0;
  let seenNumber = false;
  let allowAnd = false;

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (tok === 'and') {
      if (!allowAnd || i === rawTokens.length - 1) {
        return null;
      }
      allowAnd = false;
      continue;
    }

    if (tok in SMALL_MAP) {
      const val = SMALL_MAP[tok];
      const mod100 = current % 100;
      if (seenNumber && current % 10 === 0 && mod100 >= 20 && val < 10 && val > 0) {
        current += val;
      } else if (seenNumber && mod100 !== 0) {
        return null;
      } else {
        current += val;
      }
      seenNumber = true;
      allowAnd = false;
      continue;
    }

    if (tok in TENS_MAP) {
      if (seenNumber && current % 100 !== 0) {
        return null;
      }
      current += TENS_MAP[tok];
      seenNumber = true;
      allowAnd = false;
      continue;
    }

    if (tok === 'hundred') {
      if (!seenNumber || current === 0 || current >= 100) {
        return null;
      }
      current *= 100;
      allowAnd = true;
      continue;
    }

    if (tok in SCALE_MAP) {
      if (!seenNumber || current === 0) {
        return null;
      }
      total += current * SCALE_MAP[tok];
      current = 0;
      allowAnd = true;
      continue;
    }

    return null;
  }

  return seenNumber ? total + current : null;
}

function replaceWithTrack(
  text: string,
  regex: RegExp,
  rule: string,
  changes: TextChange[],
  replacer: (...args: string[]) => string | null
): string {
  return text.replace(regex, (...args) => {
    const full = args[0];
    const next = replacer(...args);
    if (next === null || next === full) {
      return full;
    }
    changes.push({ from: full, to: next, rule });
    return next;
  });
}

function isDigitWord(word: string): boolean {
  return word.toLowerCase() in DIGIT_MAP;
}

function isNumberToken(word: string): boolean {
  const lower = word.toLowerCase();
  return (
    lower in SMALL_MAP ||
    lower in TENS_MAP ||
    lower === 'hundred' ||
    lower in SCALE_MAP
  );
}

const NUMBER_WORD_CORE =
  '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';

const CARDINAL_PHRASE_PATTERN = `${NUMBER_WORD_CORE}(?:(?:[-\\s]+(?:and[-\\s]+)?)${NUMBER_WORD_CORE})*`;
const DIGIT_RUN_PATTERN = `(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)(?:\\s+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))*`;

export function applyItn(input: string, options: ItnOptions = {}): ItnResult {
  const domain = options.domain ?? 'solar';
  const isGeneral = domain === 'general';
  const changes: TextChange[] = [];
  let text = input;

  if (!text.trim()) {
    return { text, changes };
  }

  // 1. Spelled letters -> acronyms in technical domains only.
  if (!isGeneral) {
    text = replaceWithTrack(
      text,
      /\b([A-Z])(?:\.?[\s]+([A-Z])){1,5}\.?\b/g,
      'spelled_acronym',
      changes,
      (full) => {
        const letters = full.replace(/[^A-Z]/g, '');
        if (letters.length < 2) {
          return null;
        }
        if (KNOWN_ACRONYMS.has(letters)) {
          return letters;
        }
        if (letters.length === 2 && (letters[0] === 'I' || letters[0] === 'A')) {
          return null;
        }
        if (letters.length >= 3 || !NON_ID_PREFIXES.has(letters)) {
          return letters;
        }
        return null;
      }
    );

    // 2. Equipment identifier + spoken digit runs (e.g. PV one zero two four -> PV-1024, BESS zero seven -> BESS-07).
    text = replaceWithTrack(
      text,
      new RegExp(
        `\\b([A-Z]{2,5})(?:\\s+|-)((?:${DIGIT_RUN_PATTERN}))(?:\\s+([A-Z]{1,3}))?\\b`,
        'g'
      ),
      'identifier_digits',
      changes,
      (_full, prefix: string, digitPhrase: string, suffix?: string) => {
        if (NON_ID_PREFIXES.has(prefix)) {
          return null;
        }
        const words = digitPhrase.trim().split(/\s+/);
        if (words.length < 2) {
          return null;
        }
        const digits = digitWordsToDigits(digitPhrase);
        if (!digits) {
          return null;
        }
        if (suffix) {
          return `${prefix}${digits}${suffix}`;
        }
        return `${prefix}-${digits}`;
      }
    );
  }

  // 3. Code context + digit words (preserves leading zeros).
  text = replaceWithTrack(
    text,
    new RegExp(
      `\\b(alarm|code|error|fault|ticket)(\\s+(?:(?:number|no\\.?|id|#)\\s*)?)(${DIGIT_RUN_PATTERN})\\b`,
      'gi'
    ),
    'code_digits',
    changes,
    (_full, label: string, sep: string, digitPhrase: string) => {
      const digits = digitWordsToDigits(digitPhrase);
      if (!digits) {
        return null;
      }
      return `${label}${sep}${digits}`;
    }
  );

  // 4. Clock times after at/by context.
  const minutePhrase = `(?:oh\\s+(?:one|two|three|four|five|six|seven|eight|nine)|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty)(?:[-\\s]+(?:one|two|three|four|five|six|seven|eight|nine))?|o['’]?clock)`;
  const hourPhrase = `(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
  text = replaceWithTrack(
    text,
    new RegExp(
      `\\b(at|by)\\s+(${hourPhrase})\\s+(${minutePhrase})(?:\\s+(AM|PM|A\\s+M|P\\s+M))?\\b`,
      'gi'
    ),
    'clock_time',
    changes,
    (_full, prep: string, hourWord: string, minRaw: string, meridiem?: string) => {
      const hour = parseNumberWords(hourWord);
      if (hour === null || hour < 1 || hour > 12) {
        return null;
      }
      const lowerMin = minRaw.toLowerCase().trim();
      let minStr = '';
      if (lowerMin.startsWith('o\'clock') || lowerMin.startsWith('o’clock') || lowerMin === 'oclock') {
        minStr = '00';
      } else if (lowerMin.startsWith('oh ')) {
        const d = DIGIT_MAP[lowerMin.slice(3).trim()];
        if (!d) {
          return null;
        }
        minStr = `0${d}`;
      } else {
        const mVal = parseNumberWords(lowerMin);
        if (mVal === null || mVal < 10 || mVal > 59) {
          return null;
        }
        minStr = String(mVal);
      }
      const mer = meridiem ? ` ${meridiem.replace(/\s+/g, '').toUpperCase()}` : '';
      return `${prep} ${hour}:${minStr}${mer}`;
    }
  );

  // 5a. Negative decimals and cardinals ("minus two point five" -> "-2.5").
  text = replaceWithTrack(
    text,
    new RegExp(
      `\\bminus\\s+(${CARDINAL_PHRASE_PATTERN})(?:\\s+point\\s+(${DIGIT_RUN_PATTERN}))?\\b`,
      'gi'
    ),
    'negative_number',
    changes,
    (_full, intPhrase: string, fracPhrase?: string) => {
      const intVal = parseNumberWords(intPhrase);
      if (intVal === null) {
        return null;
      }
      if (fracPhrase) {
        const fracDigits = digitWordsToDigits(fracPhrase);
        if (!fracDigits) {
          return null;
        }
        return `-${intVal}.${fracDigits}`;
      }
      return `-${intVal}`;
    }
  );

  // 5b. Positive decimals ("one hundred twenty-five point four" -> "125.4").
  text = replaceWithTrack(
    text,
    new RegExp(`\\b(${CARDINAL_PHRASE_PATTERN})\\s+point\\s+(${DIGIT_RUN_PATTERN})\\b`, 'gi'),
    'decimal_number',
    changes,
    (_full, intPhrase: string, fracPhrase: string) => {
      const intVal = parseNumberWords(intPhrase);
      const fracDigits = digitWordsToDigits(fracPhrase);
      if (intVal === null || !fracDigits) {
        return null;
      }
      return `${intVal}.${fracDigits}`;
    }
  );

  // 5c. Remaining cardinal number words -> digits (with pronoun 'one' gate).
  const cardinalRegex = new RegExp(`\\b(${CARDINAL_PHRASE_PATTERN})\\b`, 'gi');
  text = text.replace(cardinalRegex, (full, _phrase: string, offset: number, source: string) => {
    const trimmed = full.trim();
    const lower = trimmed.toLowerCase();
    const words = lower.split(/[\s-]+/).filter(Boolean);

    if (words.length === 1 && lower === 'one') {
      const before = source.slice(0, offset).trimEnd();
      const after = source.slice(offset + full.length).trimStart();
      const prevWord = before.split(/[\s,.;:!?()]+/).pop()?.toLowerCase() ?? '';
      const nextWord = after.split(/[\s,.;:!?()]+/)[0]?.toLowerCase() ?? '';

      const allowOne = LABEL_BEFORE_ONE.has(prevWord) || UNIT_AFTER_ONE.has(nextWord);
      if (!allowOne) {
        return full;
      }
    }

    // Reject partial fragments when adjacent to unconsumed 'and' or number tokens.
    const val = parseNumberWords(trimmed);
    if (val === null) {
      return full;
    }

    // Do not collapse a standalone number word that looks like a digit list after non-numeric words if ambiguous?
    const replaced = String(val);
    if (replaced !== full) {
      changes.push({ from: full, to: replaced, rule: 'cardinal_number' });
    }
    return replaced;
  });

  // 6. Unit phrases -> symbols.
  const numPrefix = '(-?\\d[\\d,]*(?:\\.\\d+)?)';

  // 'percent' applies across all domains when preceded by a number.
  text = replaceWithTrack(
    text,
    new RegExp(`(^|[\\s=(])${numPrefix}\\s+(?:percent|per\\s+cent)\\b`, 'gi'),
    'unit_percent',
    changes,
    (_full, lead: string, num: string) => `${lead}${num}%`
  );

  if (!isGeneral) {
    const unitRules: Array<[RegExp, string, string]> = [
      [/\bmegawatts?\s+peak\b/gi, 'MWp', 'unit_symbol'],
      [/\bkilowatts?\s+peak\b/gi, 'kWp', 'unit_symbol'],
      [/\bmegawatt[-\s]hours?\b/gi, 'MWh', 'unit_symbol'],
      [/\bkilowatt[-\s]hours?\b/gi, 'kWh', 'unit_symbol'],
      [/\bwatt[-\s]hours?\b/gi, 'Wh', 'unit_symbol'],
      [/\bmegawatts?\b/gi, 'MW', 'unit_symbol'],
      [/\bkilowatts?\b/gi, 'kW', 'unit_symbol'],
      [/\bvolts?\s+D\s*C\b/gi, 'V DC', 'unit_symbol'],
      [/\bvolts?\s+A\s*C\b/gi, 'V AC', 'unit_symbol'],
    ];

    for (const [regex, symbol, rule] of unitRules) {
      text = replaceWithTrack(text, regex, rule, changes, () => symbol);
    }

    const gatedUnitRules: Array<[RegExp, string]> = [
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+(?:milliamperes?|milliamps?)\\b`, 'gi'), 'mA'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+millivolts?\\b`, 'gi'), 'mV'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+volts?\\b`, 'gi'), 'V'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+(?:amperes?|amps?)\\b`, 'gi'), 'A'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+watts?\\b`, 'gi'), 'W'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+kilohertz\\b`, 'gi'), 'kHz'],
      [new RegExp(`(^|[\\s=(])${numPrefix}\\s+hertz\\b`, 'gi'), 'Hz'],
    ];

    for (const [regex, symbol] of gatedUnitRules) {
      text = replaceWithTrack(text, regex, 'unit_symbol', changes, (_full, lead: string, num: string) => {
        return `${lead}${num} ${symbol}`;
      });
    }
  }

  // 7. Conservative glossary correction (technical domains only).
  if (options.enableGlossary !== false && !isGeneral) {
    const gloss = correctGlossaryTerms(text, {
      domain,
      protectedTerms: options.protectedTerms,
      entries: options.glossaryEntries,
    });
    text = gloss.text;
    changes.push(...gloss.changes);
  }

  return { text, changes };
}

export { isDigitWord, isNumberToken };
