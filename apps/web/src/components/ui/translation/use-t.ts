/**
 * SHIM i18n sementara untuk komponen bersama yang dimigrasi dari library lama.
 * Mengembalikan fallback bahasa pengguna apa adanya; pengikatan katalog terjemahan
 * dilakukan saat area fitur dipindah di Phase 5 (i18n existing tidak dipaksakan
 * ke scaffold client-side sebelum backend dan katalog siap).
 */
export type Translate = (
  key: string,
  fallback: string,
  params?: Record<string, string | number>,
) => string;

export function useT(): Translate {
  return (key, fallback) => {
    void key;
    return fallback;
  };
}
