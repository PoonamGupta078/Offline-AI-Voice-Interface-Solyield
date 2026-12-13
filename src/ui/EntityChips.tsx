import { extractTranscriptEntities, type EntityKind } from '../core/entities';

interface EntityChipsProps {
  text: string;
  confirmed: boolean;
}

const KIND_LABELS: Record<EntityKind, string> = {
  identifier: 'ID',
  alarm_code: 'Code',
  numeric_unit: 'Reading',
  number_or_time: 'Number',
};

export function EntityChips({ text, confirmed }: EntityChipsProps) {
  const entities = extractTranscriptEntities(text);
  if (entities.length === 0) {
    return null;
  }

  return (
    <div className="entity-bar">
      <span className="label">
        Extracted Entities ({confirmed ? 'confirmed' : 'numbers unconfirmed'})
      </span>
      <div className="row">
        {entities.map((ent, idx) => {
          const isNumeric = ent.kind === 'numeric_unit' || ent.kind === 'number_or_time';
          const tone = isNumeric ? (confirmed ? 'confirmed' : 'amber') : 'neutral';
          return (
            <span key={`${ent.kind}-${ent.start}-${idx}`} className={`entity-chip ${tone}`}>
              <strong>{KIND_LABELS[ent.kind]}:</strong> {ent.value}
            </span>
          );
        })}
      </div>
    </div>
  );
}
