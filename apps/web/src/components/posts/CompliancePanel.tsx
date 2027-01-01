import {
  COMPLIANCE_CLOSE_COPY,
  COMPLIANCE_CONTENT_CHANGED_COPY,
  COMPLIANCE_HEADING_CLEAR,
  COMPLIANCE_HEADING_ISSUES,
  COMPLIANCE_HEADING_REVIEW,
  COMPLIANCE_SEVERITY_LABELS,
  COMPLIANCE_SUGGESTIONS_HEADING,
  COMPLIANCE_THROTTLE_COPY,
  COMPLIANCE_UNAVAILABLE_COPY,
  type ComplianceOutcome,
} from '../../api/ai-compliance';
import { Button } from '../ui/form/button';

/** Panel hasil informatif inline: teks React murni, bukan gerbang publikasi, tanpa auto-apply. */
export function CompliancePanel({
  state,
  onClose,
}: {
  state: ComplianceOutcome | null;
  onClose: () => void;
}) {
  if (!state) return null;

  const errorCopy =
    state.kind === 'throttle' ? COMPLIANCE_THROTTLE_COPY
      : state.kind === 'content-changed' ? COMPLIANCE_CONTENT_CHANGED_COPY
        : state.kind === 'unavailable' ? COMPLIANCE_UNAVAILABLE_COPY
          : null;

  const result = state.kind === 'result' ? state.result : null;
  // B-13: kontradiksi passed:true + violations terisi = "Perlu ditinjau".
  const heading = !result ? null
    : result.passed && result.violations.length === 0 ? COMPLIANCE_HEADING_CLEAR
      : result.passed ? COMPLIANCE_HEADING_REVIEW
        : COMPLIANCE_HEADING_ISSUES;

  return (
    <section
      role="status"
      aria-label="Hasil pemeriksaan kepatuhan"
      className="space-y-3 rounded-lg border border-line-soft bg-soft p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="text-sm font-bold text-ink">
          {heading ?? 'Pemeriksaan kepatuhan'}
        </h4>
        <Button type="button" secondary onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
          {COMPLIANCE_CLOSE_COPY}
        </Button>
      </div>

      {errorCopy && <p className="text-xs leading-5 text-ink-muted">{errorCopy}</p>}

      {result && (
        <>
          {result.violations.length > 0 && (
            <ul className="space-y-2">
              {result.violations.map((violation, index) => (
                <li key={`${index}-${violation.description}`} className="text-sm leading-6 text-ink-muted">
                  <span className="mr-2 text-xs font-semibold text-ink">
                    {COMPLIANCE_SEVERITY_LABELS[violation.severity] ?? 'Catatan'}
                  </span>
                  <span>{violation.description}</span>
                </li>
              ))}
            </ul>
          )}

          {result.suggestions.length > 0 && (
            <div className="space-y-2">
              <h5 className="text-xs font-bold text-ink">{COMPLIANCE_SUGGESTIONS_HEADING}</h5>
              <ul className="space-y-1">
                {result.suggestions.map((suggestion, index) => (
                  <li key={`${index}-${suggestion}`} className="text-sm leading-6 text-ink-muted">
                    {suggestion}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
