const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const TENS = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
];

const ORDINAL_MAP: Record<string, string> = {
  one: 'first',
  two: 'second',
  three: 'third',
  five: 'fifth',
  eight: 'eighth',
  nine: 'ninth',
  twelve: 'twelfth',
};

const SCALES: Array<{ value: number; name: string }> = [
  { value: 1_000_000_000_000, name: 'trillion' },
  { value: 1_000_000_000, name: 'billion' },
  { value: 1_000_000, name: 'million' },
  { value: 1_000, name: 'thousand' },
];

function belowThousandToWords(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) {
    const ten = TENS[Math.floor(n / 10)];
    const rem = n % 10;
    parts.push(rem > 0 ? `${ten}-${ONES[rem]}` : ten);
  } else if (n > 0 || parts.length === 0) {
    parts.push(ONES[n]);
  }
  return parts.join(' ');
}

export function integerToWords(n: number): string {
  if (!Number.isFinite(n)) {
    return String(n);
  }
  if (n < 0) {
    return `minus ${integerToWords(-n)}`;
  }
  const int = Math.floor(n);
  if (int === 0) {
    return 'zero';
  }

  let rem = int;
  const parts: string[] = [];

  for (const scale of SCALES) {
    if (rem >= scale.value) {
      const count = Math.floor(rem / scale.value);
      parts.push(`${belowThousandToWords(count)} ${scale.name}`);
      rem %= scale.value;
    }
  }

  if (rem > 0) {
    parts.push(belowThousandToWords(rem));
  }

  return parts.join(' ');
}

export function digitsToWords(digits: string): string {
  const out: string[] = [];
  for (let i = 0; i < digits.length; i++) {
    const ch = digits[i];
    if (ch >= '0' && ch <= '9') {
      out.push(ONES[ch.charCodeAt(0) - 48]);
    }
  }
  return out.join(' ');
}

export function numberStringToWords(raw: string): string {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) {
    return raw;
  }

  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const dotIdx = unsigned.indexOf('.');

  let spoken: string;
  if (dotIdx === -1) {
    const val = Number(unsigned);
    if (!Number.isFinite(val)) {
      return raw;
    }
    spoken = integerToWords(val);
  } else {
    const intPart = unsigned.slice(0, dotIdx) || '0';
    const fracPart = unsigned.slice(dotIdx + 1);
    const intVal = Number(intPart);
    if (!Number.isFinite(intVal)) {
      return raw;
    }
    const intWords = integerToWords(intVal);
    spoken = fracPart ? `${intWords} point ${digitsToWords(fracPart)}` : intWords;
  }

  return negative ? `minus ${spoken}` : spoken;
}

export function ordinalToWords(n: number): string {
  const card = integerToWords(n);
  const lastSpace = card.lastIndexOf(' ');
  const lastDash = card.lastIndexOf('-');
  const sep = Math.max(lastSpace, lastDash);
  const prefix = sep >= 0 ? card.slice(0, sep + 1) : '';
  const tail = sep >= 0 ? card.slice(sep + 1) : card;

  if (ORDINAL_MAP[tail]) {
    return prefix + ORDINAL_MAP[tail];
  }
  if (tail.endsWith('y')) {
    return `${prefix}${tail.slice(0, -1)}ieth`;
  }
  return `${prefix}${tail}th`;
}

export function yearToWords(year: number): string {
  if (year >= 2000 && year <= 2009) {
    return integerToWords(year);
  }
  if (year >= 1100 && year <= 2099) {
    const hi = Math.floor(year / 100);
    const lo = year % 100;
    if (lo === 0) {
      return `${integerToWords(hi)} hundred`;
    }
    if (lo < 10) {
      return `${integerToWords(hi)} oh ${integerToWords(lo)}`;
    }
    return `${integerToWords(hi)} ${integerToWords(lo)}`;
  }
  return integerToWords(year);
}
