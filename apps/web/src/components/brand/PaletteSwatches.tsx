import { safeHexSwatch } from '../../api/brands';

/** Swatch hanya dari hex tervalidasi; nilai lain tampil sebagai teks kecil apa adanya. */
export function PaletteSwatches({ values }: { values: readonly string[] }) {
  if (!values.length) {
    return <p className="text-xs text-ink-muted">Palet belum diatur</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {values.map((value, index) => {
        const hex = safeHexSwatch(value);
        const key = `${index}-${value}`;
        return hex ? (
          <span
            key={key}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-soft bg-panel px-2 py-1 text-xs text-ink-muted"
          >
            <span
              aria-hidden="true"
              className="inline-block h-4 w-4 rounded-sm border border-line"
              style={{ backgroundColor: hex }}
            />
            {hex}
          </span>
        ) : (
          <span
            key={key}
            className="inline-block max-w-[180px] truncate rounded-md border border-line-soft px-2 py-1 text-xs text-ink-muted"
          >
            {value}
          </span>
        );
      })}
    </div>
  );
}
