import type { RevealedKey } from '../../api/api-keys';
import { Button } from '../ui/form/button';

/**
 * Dialog sekali pakai untuk menampilkan plaintext kunci API tepat setelah
 * dibuat/diputar. Menutup dialog menghapus plaintext dari state induk.
 */
export function RevealedKeyDialog({
  revealed,
  onClose,
}: {
  revealed: RevealedKey | null;
  onClose: () => void;
}) {
  if (!revealed) return null;
  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="kunci-api-baru"
      className="rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <h3 id="kunci-api-baru" className="text-base font-bold text-ink">
        Simpan kunci API {revealed.name}
      </h3>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Simpan sekarang. Kunci ini tidak akan ditampilkan lagi setelah dialog ditutup.
      </p>
      <div className="mt-4 rounded-lg border border-line bg-soft p-3">
        <code className="block break-all font-mono text-sm text-ink">
          {revealed.plaintext}
        </code>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={onClose}>Tutup &amp; hapus dari layar</Button>
      </div>
    </section>
  );
}
