import { useEffect } from 'react';
import { PUBLIC_META } from '../app/public-content';

/**
 * Metadata dokumen sederhana untuk Vite client-only: title & meta description.
 * Tidak menghasilkan OG dinamis per tautan share (butuh prerender/SSR + endpoint).
 */
export function useDocumentMeta(pathKey: string) {
  useEffect(() => {
    const meta = PUBLIC_META[pathKey];
    if (!meta) return;
    document.title = meta.title;
    let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!tag) {
      tag = document.createElement('meta');
      tag.name = 'description';
      document.head.appendChild(tag);
    }
    tag.content = meta.description;
  }, [pathKey]);
}
