import seedData from '../../data/domain/pronunciation_seed.json';
import {
  digitsToWords,
  integerToWords,
  numberStringToWords,
  ordinalToWords,
  yearToWords,
} from './numberToWords';
import type { Domain, TextChange } from './types';

export interface UnitPronunciation {
  singular: string;
  plural: string;
}

export interface PronunciationSeed {
  abbreviations: Record<string, string>;
  units: Record<string, UnitPronunciation>;
}

export interface NormalizeOptions {
  domain?: Domain;
  seed?: PronunciationSeed;
}

export interface NormalizedTextResult {
  originalText: string;
  spokenText: string;
  changes: TextChange[];
}

interface CurrencySpec {
  singular: string;
  plural: string;
  subSingular: string;
  subPlural: string;
}

const CURRENCIES: Record<string, CurrencySpec> = {
  INR: { singular: 'rupee', plural: 'rupees', subSingular: 'paisa', subPlural: 'paise' },
  RS: { singular: 'rupee', plural: 'rupees', subSingular: 'paisa', subPlural: 'paise' },
  '₹': { singular: 'rupee', plural: 'rupees', subSingular: 'paisa', subPlural: 'paise' },
  AUD: {
    singular: 'Australian dollar',
    plural: 'Australian dollars',
    subSingular: 'cent',
    subPlural: 'cents',
  },
  USD: { singular: 'dollar', plural: 'dollars', subSingular: 'cent', subPlural: 'cents' },
  $: { singular: 'dollar', plural: 'dollars', subSingular: 'cent', subPlural: 'cents' },
  EUR: { singular: 'euro', plural: 'euros', subSingular: 'cent', subPlural: 'cents' },
  '€': { singular: 'euro', plural: 'euros', subSingular: 'cent', subPlural: 'cents' },
  GBP: { singular: 'pound', plural: 'pounds', subSingular: 'penny', subPlural: 'pence' },
  '£': { singular: 'pound', plural: 'pounds', subSingular: 'penny', subPlural: 'pence' },
};

const EXTRA_UNITS: Record<string, UnitPronunciation> = {
  MWh: { singular: 'megawatt-hour', plural: 'megawatt-hours' },
  MW: { singular: 'megawatt', plural: 'megawatts' },
  Wh: { singular: 'watt-hour', plural: 'watt-hours' },
  W: { singular: 'watt', plural: 'watts' },
  Hz: { singular: 'hertz', plural: 'hertz' },
  kHz: { singular: 'kilohertz', plural: 'kilohertz' },
  mA: { singular: 'milliampere', plural: 'milliamperes' },
  mV: { singular: 'millivolt', plural: 'millivolts' },
  '%': { singular: 'percent', plural: 'percent' },
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const KNOWN_TIMEZONES = new Set([
  'IST',
  'UTC',
  'GMT',
  'EST',
  'EDT',
  'CST',
  'CDT',
  'MST',
  'MDT',
  'PST',
  'PDT',
  'AEST',
  'AEDT',
  'AWST',
  'ACST',
  'BST',
  'CET',
  'CEST',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function spellLetters(letters: string): string {
  return letters.toUpperCase().split('').join(' ');
}

function spellAlnumCode(value: string): string {
  const parts: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch >= '0' && ch <= '9') {
      parts.push(digitsToWords(ch));
    } else if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) {
      parts.push(ch.toUpperCase());
    }
  }
  return parts.join(' ');
}

function stripMarkdown(text: string): string {
  const lines = text.split(/\r?\n/);
  const cleanedLines = lines.map((line) => {
    let s = line.replace(/^\s{0,3}#{1,6}\s+/, '');
    s = s.replace(/^\s*>\s+/, '');
    s = s.replace(/^\s*[-*+]\s+/, '');
    s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
    s = s.replace(/__([^_]+)__/g, '$1');
    s = s.replace(/`([^`]+)`/g, '$1');
    s = s.replace(/\*([^*\n]+)\*/g, '$1');
    s = s.replace(/(^|\s)_([^_\n]+)_(?=$|\s|[.,!?;:])/g, '$1$2');
    return s;
  });
  return cleanedLines.join('\n');
}

function formatCurrency(rawCode: string, rawAmount: string): string {
  const key = rawCode.replace(/\.$/, '').toUpperCase();
  const spec = CURRENCIES[key] ?? CURRENCIES[rawCode];
  if (!spec) {
    return `${rawCode} ${rawAmount}`;
  }

  const cleaned = rawAmount.replace(/,/g, '');
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const dotIdx = unsigned.indexOf('.');
  const prefix = negative ? 'minus ' : '';

  if (dotIdx === -1) {
    const major = Number(unsigned);
    if (!Number.isFinite(major)) {
      return `${rawCode} ${rawAmount}`;
    }
    const unit = major === 1 ? spec.singular : spec.plural;
    return `${prefix}${integerToWords(major)} ${unit}`;
  }

  const majorStr = unsigned.slice(0, dotIdx) || '0';
  const fracStr = unsigned.slice(dotIdx + 1);
  const major = Number(majorStr);
  if (!Number.isFinite(major)) {
    return `${rawCode} ${rawAmount}`;
  }

  if (fracStr.length <= 2) {
    const minor = Number(fracStr.padEnd(2, '0'));
    const majorUnit = major === 1 ? spec.singular : spec.plural;
    if (minor === 0) {
      return `${prefix}${integerToWords(major)} ${majorUnit}`;
    }
    const minorUnit = minor === 1 ? spec.subSingular : spec.subPlural;
    return `${prefix}${integerToWords(major)} ${majorUnit} and ${integerToWords(minor)} ${minorUnit}`;
  }

  return `${prefix}${numberStringToWords(unsigned)} ${spec.plural}`;
}

export function normalizeForSpeech(
  input: string,
  options: NormalizeOptions = {}
): NormalizedTextResult {
  const originalText = input;
  if (!input.trim()) {
    return { originalText, spokenText: '', changes: [] };
  }

  const domain = options.domain ?? 'solar';
  const isGeneral = domain === 'general';
  const seed = options.seed ?? (seedData as PronunciationSeed);

  const tokens: Array<{ spoken: string; change?: TextChange }> = [];
  const hold = (spoken: string, from?: string, rule?: string): string => {
    const idx = tokens.length;
    const change =
      from && rule && from !== spoken ? { from, to: spoken, rule } : undefined;
    tokens.push({ spoken, change });
    return `\uE000T${idx}\uE001`;
  };

  let text = stripMarkdown(input);

  // Protect equipment identifiers (e.g. PV-1024, BESS-07, SY-006) before any expansion.
  if (!isGeneral) {
    text = text.replace(/\b([A-Za-z]{1,8})-(\d+[A-Za-z0-9]*)\b/g, (full, letters: string, code: string) => {
      return hold(`${spellLetters(letters)} ${spellAlnumCode(code)}`, full, 'identifier_digits');
    });
  }

  // Code context numbers preserve leading zeros digit by digit.
  text = text.replace(
    /\b(alarm|code|error|fault|ticket)(\s+(?:(?:number|no\.?|id|#)\s*)?)(\d+)\b/gi,
    (full, label: string, sep: string, digits: string) => {
      return hold(`${label}${sep}${digitsToWords(digits)}`, full, 'code_digits');
    }
  );

  // Times such as 09:15 AM IST or 14:30.
  text = text.replace(
    /\b(\d{1,2}):(\d{2})(?:\s*(AM|PM|am|pm))?(?:\s+([A-Z]{2,5}))?\b/g,
    (full, hhStr: string, mmStr: string, meridiem?: string, tz?: string) => {
      const hh = Number(hhStr);
      const mm = Number(mmStr);
      if (hh > 23 || mm > 59) {
        return full;
      }

      const parts: string[] = [integerToWords(hh)];
      if (mm === 0) {
        if (!meridiem) {
          parts.push('hundred');
        }
      } else if (mm < 10) {
        parts.push(`oh ${integerToWords(mm)}`);
      } else {
        parts.push(integerToWords(mm));
      }

      if (meridiem) {
        parts.push(spellLetters(meridiem));
      }

      let trailing = '';
      if (tz) {
        if (meridiem || KNOWN_TIMEZONES.has(tz)) {
          parts.push(spellLetters(tz));
        } else {
          trailing = ` ${tz}`;
        }
      }

      const matched = trailing ? full.slice(0, full.length - trailing.length) : full;
      return hold(parts.join(' '), matched, 'clock_time') + trailing;
    }
  );

  // Dates: DD Month YYYY?, Month DD(, YYYY)?, and YYYY-MM-DD.
  const monthPattern = MONTHS.join('|');
  const dmyRegex = new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})(?:\\s+(\\d{4}))?\\b`, 'gi');
  text = text.replace(dmyRegex, (full, dayStr: string, month: string, yearStr?: string) => {
    const day = Number(dayStr);
    if (day < 1 || day > 31) {
      return full;
    }
    const monthName = MONTHS.find((m) => m.toLowerCase() === month.toLowerCase()) ?? month;
    const base = `${ordinalToWords(day)} of ${monthName}`;
    return hold(yearStr ? `${base} ${yearToWords(Number(yearStr))}` : base, full, 'date_spoken');
  });

  const mdyRegex = new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\b`, 'gi');
  text = text.replace(mdyRegex, (full, month: string, dayStr: string, yearStr?: string) => {
    const day = Number(dayStr);
    if (day < 1 || day > 31) {
      return full;
    }
    const monthName = MONTHS.find((m) => m.toLowerCase() === month.toLowerCase()) ?? month;
    const base = `${monthName} ${ordinalToWords(day)}`;
    return hold(yearStr ? `${base} ${yearToWords(Number(yearStr))}` : base, full, 'date_spoken');
  });

  text = text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (full, yStr: string, mStr: string, dStr: string) => {
    const m = Number(mStr);
    const d = Number(dStr);
    if (m < 1 || m > 12 || d < 1 || d > 31) {
      return full;
    }
    return hold(`${ordinalToWords(d)} of ${MONTHS[m - 1]} ${yearToWords(Number(yStr))}`, full, 'date_spoken');
  });

  // Currency before or after amount.
  text = text.replace(
    /(^|[\s(=])(?:(INR|AUD|USD|EUR|GBP|Rs\.?)\b|(₹|\$|€|£))\s*(-?\d[\d,]*(?:\.\d+)?)\b/g,
    (full, lead: string, alphaCode: string | undefined, symCode: string | undefined, amt: string) => {
      const code = alphaCode ?? symCode ?? '';
      return `${lead}${hold(formatCurrency(code, amt), full.slice(lead.length), 'currency_spoken')}`;
    }
  );
  text = text.replace(
    /(^|[\s(=])(-?\d[\d,]*(?:\.\d+)?)\s+(INR|AUD|USD|EUR|GBP)\b/g,
    (full, lead: string, amt: string, code: string) => {
      return `${lead}${hold(formatCurrency(code, amt), full.slice(lead.length), 'currency_spoken')}`;
    }
  );

  // Number + unit, longest unit first. Only '%' applies in 'general' domain.
  const unitMap: Record<string, UnitPronunciation> = isGeneral
    ? { '%': EXTRA_UNITS['%'] }
    : { ...EXTRA_UNITS, ...seed.units };
  const unitKeys = Object.keys(unitMap).sort((a, b) => b.length - a.length);

  if (unitKeys.length > 0) {
    const unitPattern = unitKeys.map(escapeRegex).join('|');
    const formatUnitMatch = (rawNum: string, unitKey: string, rawSpan: string): string => {
      const unit = unitMap[unitKey];
      const cleanNum = rawNum.replace(/,/g, '');
      const numWords = numberStringToWords(cleanNum);
      const unitWord = cleanNum === '1' ? unit.singular : unit.plural;
      return hold(`${numWords} ${unitWord}`, rawSpan, 'unit_spoken');
    };

    const signedUnitRegex = new RegExp(
      `(^|[\\s=(])(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitPattern})(?=$|[\\s.,!?;:)])`,
      'g'
    );
    text = text.replace(signedUnitRegex, (full, lead: string, rawNum: string, unitKey: string) => {
      return `${lead}${formatUnitMatch(rawNum, unitKey, full.slice(lead.length))}`;
    });

    const unsignedUnitRegex = new RegExp(
      `\\b(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitPattern})(?=$|[\\s.,!?;:)])`,
      'g'
    );
    text = text.replace(unsignedUnitRegex, (full, rawNum: string, unitKey: string) => {
      return formatUnitMatch(rawNum, unitKey, full);
    });
  }

  // Abbreviations in technical context only.
  if (!isGeneral) {
    const abbrKeys = Object.keys(seed.abbreviations).sort((a, b) => b.length - a.length);
    if (abbrKeys.length > 0) {
      const abbrRegex = new RegExp(`\\b(${abbrKeys.map(escapeRegex).join('|')})\\b`, 'g');
      text = text.replace(abbrRegex, (_m, abbr: string) => {
        return hold(seed.abbreviations[abbr], abbr, 'abbreviation');
      });
    }
  }

  // Equals sign -> equals.
  text = text.replace(/\s*=\s*/g, () => ` ${hold('equals', '=', 'equals_sign')} `);

  // Remaining numbers -> cardinals/decimals; minus only when attached after start/space/=.
  text = text.replace(/(^|[\s=])(-\d[\d,]*(?:\.\d+)?)\b/g, (_m, lead: string, num: string) => {
    return `${lead}${hold(numberStringToWords(num), num, 'number_spoken')}`;
  });
  text = text.replace(/\b(\d[\d,]*(?:\.\d+)?)\b/g, (_m, num: string) => {
    return hold(numberStringToWords(num), num, 'number_spoken');
  });

  // Restore protected tokens in left-to-right order and collect changes[].
  const changes: TextChange[] = [];
  const restored = text.replace(/\uE000T(\d+)\uE001/g, (_m, idx: string) => {
    const entry = tokens[Number(idx)];
    if (!entry) {
      return '';
    }
    if (entry.change) {
      changes.push(entry.change);
    }
    return entry.spoken;
  });
  const spokenText = restored
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim();

  return { originalText, spokenText, changes };
}

export function normalizeText(input: string, options: NormalizeOptions = {}): string {
  return normalizeForSpeech(input, options).spokenText;
}
