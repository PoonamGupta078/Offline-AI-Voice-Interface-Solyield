import { buildVocabularyPrompt } from '../core/glossary';
import type { Domain, GlossaryEntry } from '../core/types';

const NON_SPEECH_MARKERS = new Set([
  '[blank_audio]',
  '(blank audio)',
  '[silence]',
  '(silence)',
  '[noise]',
  '(noise)',
  '[inaudible]',
  'you',
  'thank you.',
  'thanks for watching!',
]);

function normalizeForCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isNonSpeechOrPromptEcho(
  text: string,
  domain: Domain,
  glossaryEntries?: GlossaryEntry[]
): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return true;
  }

  const lower = trimmed.toLowerCase();
  if (NON_SPEECH_MARKERS.has(lower)) {
    return true;
  }

  const normalized = normalizeForCheck(trimmed);
  if (!normalized) {
    return true;
  }

  // Discard if output echoes a slice of the glossary prompt or is mostly glossary prompt words.
  const prompt = normalizeForCheck(buildVocabularyPrompt(domain, glossaryEntries));
  if (prompt && normalized.length >= 12 && prompt.includes(normalized)) {
    return true;
  }

  // Discard repetitive decoder loops (same 1-3 word phrase repeated >= 4 times).
  const words = normalized.split(' ');
  if (words.length >= 8) {
    const unique = new Set(words);
    if (unique.size <= 2) {
      return true;
    }
  }

  return false;
}

export function joinChunkTranscripts(parts: string[]): string {
  let result = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) {
      continue;
    }
    if (!result) {
      result = part;
      continue;
    }

    const prevWords = result.split(/\s+/);
    const nextWords = part.split(/\s+/);
    let overlap = 0;
    const maxCheck = Math.min(6, prevWords.length, nextWords.length);

    for (let k = maxCheck; k >= 1; k--) {
      const tail = prevWords.slice(prevWords.length - k).join(' ').toLowerCase();
      const head = nextWords.slice(0, k).join(' ').toLowerCase();
      if (tail === head) {
        overlap = k;
        break;
      }
    }

    const remaining = nextWords.slice(overlap).join(' ');
    if (remaining) {
      result = `${result} ${remaining}`;
    }
  }
  return result.trim();
}
