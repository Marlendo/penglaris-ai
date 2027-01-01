import { ApiError, apiRequest } from './client';

export const SIGNATURE_MAX_CHARS = 200_000;

/** Copy jujur: penyisipan otomatis ke postingan belum berjalan. */
export const SIGNATURES_HONEST_COPY =
  'Tanda tangan disimpan untuk organisasi ini. Penyisipan otomatis ke postingan belum berjalan; penanda otomatis hanya mencatat preferensi.';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface SignatureItem {
  id: string;
  name: string | null;
  displayName: string;
  content: string;
  contentPreview: string;
  autoAdd: boolean;
  channels: string[];
  usageCount: number;
  pictureId: string | null;
  picturePath: string | null;
  updatedAtLabel: string;
}

export interface SignatureFormValues {
  name: string;
  content: string;
  autoAdd: boolean;
  channels: string[];
  pictureId: string;
}

export const EMPTY_SIGNATURE_FORM: SignatureFormValues = {
  name: '',
  content: '',
  autoAdd: false,
  channels: [],
  pictureId: '',
};

export interface SignatureFieldErrors {
  name?: string;
  content?: string;
  channels?: string;
  pictureId?: string;
}

/** `content` tetap teks apa adanya; ringkasan hanya pemotongan tampilan. */
export function normalizeSignature(payload: unknown): SignatureItem | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string') return null;
  const content = typeof r.content === 'string' ? r.content : '';
  const name = typeof r.name === 'string' && r.name.trim() ? r.name : null;
  const picture = record(r.picture);
  return {
    id: r.id,
    name,
    displayName: name || 'Tanda tangan tanpa nama',
    content,
    contentPreview: content.length > 220 ? `${content.slice(0, 220)}…` : content,
    autoAdd: r.autoAdd === true,
    channels: Array.isArray(r.channels)
      ? r.channels.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    usageCount: typeof r.usageCount === 'number' && r.usageCount > 0 ? r.usageCount : 0,
    pictureId: typeof picture?.id === 'string' ? picture.id : null,
    picturePath: typeof picture?.path === 'string' ? picture.path : null,
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function normalizeSignatures(payload: unknown): SignatureItem[] {
  const container = record(payload);
  const list: unknown[] = Array.isArray(payload)
    ? payload
    : container && Array.isArray(container.signatures)
      ? container.signatures
      : [];
  return list.map(normalizeSignature).filter((s): s is SignatureItem => s !== null);
}

export function validateSignatureForm(form: SignatureFormValues): SignatureFieldErrors {
  const errors: SignatureFieldErrors = {};
  if (form.name.length > 200) errors.name = 'Nama maksimal 200 karakter.';
  if (!form.content.trim()) errors.content = 'Konten tanda tangan wajib diisi.';
  if (form.content.length > SIGNATURE_MAX_CHARS) {
    errors.content = `Konten maksimal ${SIGNATURE_MAX_CHARS.toLocaleString('id-ID')} karakter.`;
  }
  if (form.channels.length > 100) errors.channels = 'Maksimal 100 channel.';
  if (form.pictureId.trim().length > 128) errors.pictureId = 'Gambar tidak valid.';
  return errors;
}

/** Persis `signatureSchema` BE: {name?, content, autoAdd, channels?, pictureId?}. */
export function buildSignatureBody(form: SignatureFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    content: form.content,
    autoAdd: form.autoAdd,
  };
  if (form.name.trim()) body.name = form.name.trim();
  if (form.channels.length) body.channels = form.channels;
  if (form.pictureId.trim()) body.pictureId = form.pictureId.trim();
  return body;
}

export function mapSignatureError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk mengelola tanda tangan.';
    if (err.status === 404) return 'Tanda tangan tidak ditemukan atau telah dihapus.';
    if (err.status === 400) return 'Periksa kembali isian tanda tangan, lalu coba lagi.';
  }
  return fallback;
}

export const signaturesApi = {
  list: () => apiRequest<unknown>('/signatures').then(normalizeSignatures),
  default: () => apiRequest<unknown>('/signatures/default').then(normalizeSignature),
  auto: () => apiRequest<unknown>('/signatures/auto').then(normalizeSignatures),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/signatures', { method: 'POST', body }),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/signatures/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id: string) =>
    apiRequest<unknown>(`/signatures/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
