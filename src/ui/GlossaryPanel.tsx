import { useState } from 'react';
import { buildVocabularyPrompt, GLOSSARY_ENTRIES } from '../core/glossary';
import type { Domain, GlossaryEntry } from '../core/types';

export const GLOSSARY_STORAGE_KEY = 'solyield.glossary.v1';

export function loadStoredGlossary(): GlossaryEntry[] {
  try {
    const raw = localStorage.getItem(GLOSSARY_STORAGE_KEY);
    if (!raw) {
      return GLOSSARY_ENTRIES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is GlossaryEntry =>
          item && typeof item.term === 'string' && typeof item.definition === 'string'
      );
    }
  } catch {
    // Fall back to starter glossary when storage is unavailable or malformed.
  }
  return GLOSSARY_ENTRIES;
}

export function saveStoredGlossary(entries: GlossaryEntry[]): void {
  try {
    localStorage.setItem(GLOSSARY_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

interface GlossaryPanelProps {
  domain: Domain;
  onDomainChange: (domain: Domain) => void;
  entries: GlossaryEntry[];
  onEntriesChange: (entries: GlossaryEntry[]) => void;
}

export function GlossaryPanel({
  domain,
  onDomainChange,
  entries,
  onEntriesChange,
}: GlossaryPanelProps) {
  const [open, setOpen] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newDef, setNewDef] = useState('');

  const promptPreview = buildVocabularyPrompt(domain, entries);

  function updateEntries(next: GlossaryEntry[]) {
    onEntriesChange(next);
    saveStoredGlossary(next);
  }

  function handleAddTerm(e: React.FormEvent) {
    e.preventDefault();
    const term = newTerm.trim();
    if (!term) {
      return;
    }
    const definition = newDef.trim() || 'Custom technical term';
    const exists = entries.some((item) => item.term.toLowerCase() === term.toLowerCase());
    if (exists) {
      return;
    }
    updateEntries([...entries, { term, definition }]);
    setNewTerm('');
    setNewDef('');
  }

  function handleUpdateTerm(index: number, field: 'term' | 'definition', value: string) {
    const next = entries.map((item, i) => (i === index ? { ...item, [field]: value } : item));
    updateEntries(next);
  }

  function handleRemoveTerm(index: number) {
    updateEntries(entries.filter((_, i) => i !== index));
  }

  function handleReset() {
    updateEntries(GLOSSARY_ENTRIES);
  }

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <strong>Domain &amp; Glossary</strong>
          <select
            value={domain}
            onChange={(e) => onDomainChange(e.target.value as Domain)}
            aria-label="Glossary domain"
          >
            <option value="solar">solar</option>
            <option value="battery">battery</option>
            <option value="electrical">electrical</option>
            <option value="service">service</option>
            <option value="billing">billing</option>
            <option value="general">general</option>
          </select>
          <span className="status-bar">{entries.length} terms (saved locally)</span>
        </div>

        <button className="btn secondary" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide Glossary' : 'Edit Glossary'}
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 14 }}>
          <div style={{ marginBottom: 12 }}>
            <span className="label">Active Vocabulary Prompt ({domain})</span>
            <div className="box readonly-rich" style={{ minHeight: 54 }}>
              {promptPreview || (
                <span className="muted-placeholder">
                  Disabled in general domain (ordinary text is left untouched).
                </span>
              )}
            </div>
          </div>

          <form onSubmit={handleAddTerm} className="row" style={{ marginBottom: 12 }}>
            <input
              type="text"
              className="glossary-input"
              placeholder="New term (e.g. pyranometer)"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
            />
            <input
              type="text"
              className="glossary-input wide"
              placeholder="Definition (optional)"
              value={newDef}
              onChange={(e) => setNewDef(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!newTerm.trim()}>
              Add Term
            </button>
            <button type="button" className="btn secondary" onClick={handleReset}>
              Reset Defaults
            </button>
          </form>

          <div className="glossary-list">
            {entries.map((item, idx) => (
              <div key={idx} className="glossary-row">
                <input
                  type="text"
                  className="glossary-input"
                  value={item.term}
                  onChange={(e) => handleUpdateTerm(idx, 'term', e.target.value)}
                  aria-label={`Term ${idx + 1}`}
                />
                <input
                  type="text"
                  className="glossary-input wide"
                  value={item.definition}
                  onChange={(e) => handleUpdateTerm(idx, 'definition', e.target.value)}
                  aria-label={`Definition ${idx + 1}`}
                />
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => handleRemoveTerm(idx)}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
