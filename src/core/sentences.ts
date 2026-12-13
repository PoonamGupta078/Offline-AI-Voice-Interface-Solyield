export function hasSpeakableContent(text: string): boolean {
  return /[A-Za-z0-9]/.test(text);
}

export function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  const lines = trimmed.split(/\r?\n+/);
  const sentences: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    let start = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch !== '.' && ch !== '!' && ch !== '?') {
        continue;
      }

      const prev = i > 0 ? line[i - 1] : '';
      const next = i + 1 < line.length ? line[i + 1] : '';

      if (ch === '.' && isDigit(prev) && isDigit(next)) {
        continue;
      }

      if (next && !isSpace(next)) {
        continue;
      }

      const part = line.slice(start, i + 1).trim();
      if (part && hasSpeakableContent(part)) {
        sentences.push(part);
      }
      start = i + 1;
    }

    const tail = line.slice(start).trim();
    if (tail && hasSpeakableContent(tail)) {
      sentences.push(tail);
    }
  }

  return sentences;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t';
}
