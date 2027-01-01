import { useState } from 'react';

/** Thumbnail dari berkas organisasi; gagal muat → placeholder jujur. */
export function TemplateThumbnail({
  src,
  name,
  large = false,
  placeholder = 'Belum ada pratinjau template',
}: {
  src: string | null;
  name: string;
  large?: boolean;
  placeholder?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  if (!showImage || !src) {
    return (
      <div
        className={[
          'flex items-center justify-center rounded-lg border border-dashed border-line bg-soft text-center text-sm text-ink-muted',
          large ? 'min-h-64 p-6' : 'h-36 p-4',
        ].join(' ')}
      >
        {placeholder}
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
        onError={() => setFailed(true)}
        className={large ? 'max-h-[70vh] w-auto max-w-full object-contain' : 'h-full w-auto max-w-full object-contain'}
      />
    </div>
  );
}
