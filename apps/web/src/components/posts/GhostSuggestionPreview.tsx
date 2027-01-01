import { Button } from '../ui/form/button';

/** Pratinjau saran redup di area composer; teks React biasa, aria-hidden, tanpa loading/AI badge. */
export function GhostSuggestionPreview({
  suggestion,
  onAccept,
}: {
  suggestion: string;
  onAccept: () => void;
}) {
  if (!suggestion) return null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line-soft bg-soft px-4 py-3">
      <p aria-hidden="true" className="min-w-0 flex-1 text-sm leading-6 text-ink-muted opacity-60">
        {suggestion}
      </p>
      <Button
        type="button"
        secondary
        onMouseDown={(e) => e.preventDefault()}
        onClick={onAccept}
        className="shrink-0"
      >
        Terima saran
      </Button>
    </div>
  );
}
