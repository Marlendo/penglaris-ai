export function ExtraConfigJsonField({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        Konfigurasi tambahan (JSON, opsional)
      </label>
      <textarea
        id={id}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-ink"
      />
      {error ? (
        <p className="mt-1 text-xs text-danger">{error}</p>
      ) : (
        <p className="mt-1 text-xs text-ink-muted">Kosongkan untuk mempertahankan konfigurasi yang tersimpan.</p>
      )}
    </div>
  );
}
