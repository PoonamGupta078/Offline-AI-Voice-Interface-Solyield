import { describe, expect, it } from 'vitest';
import { splitHighlightedSegments } from './highlightChanges';
import type { TextChange } from './types';

describe('splitHighlightedSegments', () => {
  it('highlights changed tokens in order for both baseline and custom text', () => {
    const changes: TextChange[] = [
      { from: 'P V one zero two four', to: 'PV-1024', rule: 'identifier_digits' },
      { from: 'alarm zero three nine', to: 'alarm 039', rule: 'code_digits' },
    ];

    const customSegs = splitHighlightedSegments(
      'Site PV-1024 shows alarm 039.',
      changes,
      'to'
    );
    expect(customSegs.filter((s) => s.change).map((s) => s.text)).toEqual([
      'PV-1024',
      'alarm 039',
    ]);

    const baseSegs = splitHighlightedSegments(
      'Site P V one zero two four shows alarm zero three nine.',
      changes,
      'from'
    );
    expect(baseSegs.filter((s) => s.change).map((s) => s.text)).toEqual([
      'P V one zero two four',
      'alarm zero three nine',
    ]);
  });

  it('returns plain text segment when changes list is empty', () => {
    expect(splitHighlightedSegments('No changes here.', [], 'to')).toEqual([
      { text: 'No changes here.' },
    ]);
  });
});
