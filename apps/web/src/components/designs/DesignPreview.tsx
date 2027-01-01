/** Copy jujur: tidak ada editor visual pada fase ini. */
export const NO_EDITOR_COPY =
  'Editor visual belum tersedia; desain yang dibuat saat ini tersimpan sebagai dokumen dan dapat dilihat kembali di sini.';

/**
 * Pratinjau desain: hanya menampilkan <img> bila sumber benar-benar ada.
 * Tanpa pratinjau → placeholder teks jujur, tanpa gambar karangan.
 */
export function DesignPreview({
  src,
  name,
  large = false,
}: {
  src: string | null;
  name: string;
  large?: boolean;
}) {
  if (!src) {
    return (
      <div
        className={[
          'flex items-center justify-center rounded-lg border border-dashed border-line bg-soft text-center text-sm text-ink-muted',
          large ? 'min-h-64 p-6' : 'h-36 p-4',
        ].join(' ')}
      >
        Belum ada pratinjau
      </div>
    );
  }
  return (
    <div
      className={[
        'flex items-center justify-center overflow-hidden rounded-lg border border-line-soft bg-canvas p-2',
        large ? 'min-h-64' : 'h-36',
      ].join(' ')}
    >
      <img
        src={src}
        alt={`Pratinjau ${name}`}
        className={large ? 'max-h-[70vh] w-auto max-w-full object-contain' : 'h-full w-auto max-w-full object-contain'}
      />
    </div>
  );
}
