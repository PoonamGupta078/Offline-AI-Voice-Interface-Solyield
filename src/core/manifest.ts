export interface ManifestRow {
  clip_id: string;
  file_path: string;
  script_id: string;
  speaker_pseudonym: string;
  accent_group: string;
  noise_condition: string;
  actual_reference_transcript: string;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseManifestCsv(csvText: string): ManifestRow[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return [];
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (name: string) => headers.indexOf(name);

  const rows: ManifestRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const get = (name: string) => {
      const col = idx(name);
      return col >= 0 ? (cols[col] ?? '').trim() : '';
    };
    const filePath = get('file_path');
    const clipId = get('clip_id');
    if (!filePath && !clipId) {
      continue;
    }

    rows.push({
      clip_id: clipId || `clip_${i}`,
      file_path: filePath,
      script_id: get('script_id'),
      speaker_pseudonym: get('speaker_pseudonym') || 'unknown',
      accent_group: get('accent_group') || get('self_described_accent_optional') || 'unspecified',
      noise_condition: get('noise_condition') || 'unspecified',
      actual_reference_transcript: get('actual_reference_transcript'),
    });
  }

  return rows;
}
