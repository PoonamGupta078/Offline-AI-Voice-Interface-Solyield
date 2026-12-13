import type { TextChange } from './types';

export interface HighlightSegment {
  text: string;
  change?: TextChange;
}

export function splitHighlightedSegments(
  text: string,
  changes: TextChange[],
  target: 'from' | 'to'
): HighlightSegment[] {
  if (!text) {
    return [];
  }
  if (changes.length === 0) {
    return [{ text }];
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const ch of changes) {
    const needle = target === 'to' ? ch.to : ch.from;
    if (!needle) {
      continue;
    }
    const idx = text.indexOf(needle, cursor);
    if (idx === -1) {
      continue;
    }
    if (idx > cursor) {
      segments.push({ text: text.slice(cursor, idx) });
    }
    segments.push({ text: needle, change: ch });
    cursor = idx + needle.length;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }

  return segments.length > 0 ? segments : [{ text }];
}
