export type EntityKind = 'identifier' | 'alarm_code' | 'numeric_unit' | 'number_or_time';

export interface ExtractedEntity {
  kind: EntityKind;
  value: string;
  start: number;
  end: number;
}

const ENTITY_PATTERNS: Array<{ kind: EntityKind; regex: RegExp | null; safeKind?: 'unit' | 'num' }> = [
  {
    kind: 'identifier',
    regex: /\b(?:[A-Z]{2,5}-\d+[A-Za-z0-9]*|SG\d+[A-Z]{1,3})\b/g,
  },
  {
    kind: 'alarm_code',
    regex: /\b(?:alarm|code|error|fault|ticket)\s+#?\d+\b/gi,
  },
  {
    kind: 'identifier',
    regex: /\b(?:inverter|string|mppt|row|platform)\s+\d+[A-Za-z]?\b/gi,
  },
  {
    kind: 'numeric_unit',
    regex: null,
    safeKind: 'unit',
  },
  {
    kind: 'numeric_unit',
    regex: /\b(?:INR|AUD|USD|EUR|GBP)\s+-?\d[\d,]*(?:\.\d+)?\b/gi,
  },
  {
    kind: 'number_or_time',
    regex: /\b\d{1,2}:\d{2}(?:\s*(?:AM|PM|IST|UTC|GMT))*\b/gi,
  },
  {
    kind: 'number_or_time',
    regex: null,
    safeKind: 'num',
  },
];

const SAFE_UNIT_REGEX =
  /(^|[\s=(])(-?\d[\d,]*(?:\.\d+)?(?:\s*(?:MWp|kWp|MWh|kWh|MW|kW|Wh|W|V\s+DC|V\s+AC|V|mA|mV|A|kHz|Hz|%)|%))(?=$|[\s.,!?;:)])/g;
const SAFE_NUMBER_REGEX = /(^|[\s=(])(-?\d[\d,]*(?:\.\d+)?)\b/g;

export function extractTranscriptEntities(text: string): ExtractedEntity[] {
  if (!text.trim()) {
    return [];
  }

  const found: ExtractedEntity[] = [];
  const overlaps = (start: number, end: number): boolean =>
    found.some((e) => start < e.end && end > e.start);

  const pushIfFree = (kind: EntityKind, value: string, start: number, end: number) => {
    if (!value || overlaps(start, end)) {
      return;
    }
    found.push({ kind, value: value.trim(), start, end });
  };

  for (const spec of ENTITY_PATTERNS) {
    if (spec.safeKind === 'unit') {
      let m: RegExpExecArray | null;
      SAFE_UNIT_REGEX.lastIndex = 0;
      while ((m = SAFE_UNIT_REGEX.exec(text)) !== null) {
        const lead = m[1] ?? '';
        const val = m[2] ?? '';
        const start = m.index + lead.length;
        pushIfFree('numeric_unit', val, start, start + val.length);
      }
      continue;
    }
    if (spec.safeKind === 'num') {
      let m: RegExpExecArray | null;
      SAFE_NUMBER_REGEX.lastIndex = 0;
      while ((m = SAFE_NUMBER_REGEX.exec(text)) !== null) {
        const lead = m[1] ?? '';
        const val = m[2] ?? '';
        const start = m.index + lead.length;
        pushIfFree('number_or_time', val, start, start + val.length);
      }
      continue;
    }

    if (!spec.regex) {
      continue;
    }
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      pushIfFree(spec.kind, m[0], m.index, m.index + m[0].length);
    }
  }

  found.sort((a, b) => a.start - b.start);
  return found;
}

export function buildConfirmationPrompt(text: string): {
  summaryText: string;
  entities: ExtractedEntity[];
} {
  const entities = extractTranscriptEntities(text);
  if (entities.length === 0) {
    return {
      entities,
      summaryText: `Heard: ${text.trim()}. Please confirm or edit before sending.`,
    };
  }
  const items = entities.map((e) => e.value).join(', ');
  return {
    entities,
    summaryText: `Heard ${items}. Please confirm or edit before sending.`,
  };
}
