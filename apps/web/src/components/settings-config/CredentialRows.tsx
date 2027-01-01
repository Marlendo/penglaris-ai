import { Button } from '../ui/form/button';
import type { CredentialEntry } from '../../api/extended-configs';

/** Baris kredensial generik: password input, nilai tidak pernah ditampilkan ulang. */
export function CredentialRows({
  credentials,
  errors,
  onChange,
  note,
}: {
  credentials: readonly CredentialEntry[];
  errors?: Record<number, string>;
  onChange: (next: CredentialEntry[]) => void;
  note?: string;
}) {
  const setEntry = (index: number, patch: Partial<CredentialEntry>) => {
    onChange(credentials.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-ink">Kredensial</p>
      <p className="text-xs text-ink-muted">
        {note || 'Masukkan pasangan nama dan nilai rahasia. Nilai tidak pernah ditampilkan kembali setelah disimpan.'}
      </p>
      {credentials.map((entry, index) => (
        <div key={index} className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Nama kredensial ${index + 1}`}
              value={entry.key}
              onChange={(e) => setEntry(index, { key: e.target.value })}
              placeholder="Nama kredensial"
              className="h-11 w-48 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            <input
              aria-label={`Nilai kredensial ${index + 1}`}
              type="password"
              autoComplete="new-password"
              value={entry.value}
              onChange={(e) => setEntry(index, { value: e.target.value })}
              placeholder="Nilai rahasia"
              aria-invalid={errors?.[index] ? true : undefined}
              className="h-11 w-64 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            <Button secondary onClick={() => onChange(credentials.filter((_, i) => i !== index))}>
              Hapus kredensial
            </Button>
          </div>
          {errors?.[index] && <p className="text-xs text-danger">{errors[index]}</p>}
        </div>
      ))}
      <Button secondary onClick={() => onChange([...credentials, { key: '', value: '' }])}>
        Tambah kredensial
      </Button>
    </div>
  );
}
