import glossaryData from '../../data/domain/glossary.json';
import type { Domain, GlossaryEntry, TextChange } from './types';

export type { GlossaryEntry };

export interface GlossaryCorrectionOptions {
  domain?: Domain;
  protectedTerms?: string[];
  entries?: GlossaryEntry[];
}

const COMMON_ENGLISH_GUARD = new Set([
  'boiling',
  'spoiling',
  'soiling',
  'smiling',
  'tooling',
  'sharing',
  'shaping',
  'shaving',
  'strong',
  'strings',
  'inverted',
  'inverters',
  'voltages',
  'currents',
  'torrent',
  'rating',
  'dating',
  'curing',
  'breaker',
  'breakers',
  'circuits',
  'alarms',
  'faults',
  'grids',
  'peaks',
]);

const DEFAULT_SINGLE_WORD_TARGETS = [
  'inverter',
  'irradiance',
  'soiling',
  'shading',
  'curtailment',
  'derating',
  'voltage',
  'current',
  'overvoltage',
  'generation',
];

const DEFAULT_MULTI_WORD_TARGETS = [
  'solar string',
  'performance ratio',
  'insulation fault',
  'power factor',
  'circuit breaker',
  'grid import',
  'grid export',
  'peak demand',
  'alarm code',
];

export const GLOSSARY_ENTRIES: GlossaryEntry[] = glossaryData as GlossaryEntry[];

export function buildVocabularyPrompt(
  domain: Domain,
  entries: GlossaryEntry[] = GLOSSARY_ENTRIES,
  extraTerms: string[] = []
): string {
  if (domain === 'general') {
    return '';
  }
  const terms = entries.map((e) => e.term.trim()).filter(Boolean);
  for (const t of extraTerms) {
    if (t && !terms.includes(t)) {
      terms.push(t);
    }
  }
  return terms.join(', ');
}

export function editDistance(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 1) {
    return Math.abs(m - n);
  }

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

function matchCase(source: string, target: string): string {
  if (source.length > 0 && source[0] >= 'A' && source[0] <= 'Z') {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

export function correctGlossaryTerms(
  input: string,
  options: GlossaryCorrectionOptions = {}
): { text: string; changes: TextChange[] } {
  const domain = options.domain ?? 'solar';
  if (domain === 'general' || !input.trim()) {
    return { text: input, changes: [] };
  }

  const protectedSet = new Set(
    (options.protectedTerms ?? []).map((t) => t.toLowerCase())
  );

  const singleTargets = new Set<string>();
  const multiTargets = new Set<string>();

  if (options.entries) {
    for (const entry of options.entries) {
      const lower = entry.term.toLowerCase().trim();
      if (!lower) {
        continue;
      }
      if (lower.includes(' ')) {
        multiTargets.add(lower);
      } else if (lower.length >= 5) {
        singleTargets.add(lower);
      }
    }
  } else {
    for (const t of DEFAULT_SINGLE_WORD_TARGETS) {
      singleTargets.add(t);
    }
    for (const t of DEFAULT_MULTI_WORD_TARGETS) {
      multiTargets.add(t);
    }
  }

  const changes: TextChange[] = [];
  let text = input;

  for (const phrase of multiTargets) {
    const [w1, w2] = phrase.split(' ');
    if (!w1 || !w2) {
      continue;
    }
    const pairRegex = /\b([A-Za-z]{4,})\s+([A-Za-z]{4,})\b/g;
    text = text.replace(pairRegex, (full, a: string, b: string) => {
      const lowerPair = `${a.toLowerCase()} ${b.toLowerCase()}`;
      if (lowerPair === phrase || lowerPair === `${phrase}s`) {
        return full;
      }
      if (
        protectedSet.has(lowerPair) ||
        COMMON_ENGLISH_GUARD.has(a.toLowerCase()) ||
        COMMON_ENGLISH_GUARD.has(b.toLowerCase())
      ) {
        return full;
      }
      const dist = editDistance(lowerPair, phrase);
      if (dist === 1 && lowerPair.length >= 8) {
        const replaced = matchCase(a, phrase);
        changes.push({ from: full, to: replaced, rule: 'glossary_correction' });
        return replaced;
      }
      return full;
    });
  }

  text = text.replace(/\b([A-Za-z]{5,})\b/g, (word) => {
    const lower = word.toLowerCase();
    if (singleTargets.has(lower) || protectedSet.has(lower) || COMMON_ENGLISH_GUARD.has(lower)) {
      return word;
    }

    let best: string | null = null;
    for (const target of singleTargets) {
      if (Math.abs(lower.length - target.length) > 1) {
        continue;
      }
      if (editDistance(lower, target) === 1) {
        if (best !== null) {
          return word;
        }
        best = target;
      }
    }

    if (!best) {
      return word;
    }
    const replacement = matchCase(word, best);
    changes.push({ from: word, to: replacement, rule: 'glossary_correction' });
    return replacement;
  });

  return { text, changes };
}
