import { ApiError, apiRequest } from './client';

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Hanya warna hex valid yang boleh masuk ke style inline; nilai lain jadi teks biasa. */
export function safeHexSwatch(value: string): string | null {
  const clean = value.trim();
  return HEX_PATTERN.test(clean) ? clean : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : [];
}

function jsonRecord(value: unknown): Record<string, unknown> | null {
  const r = record(value);
  if (!r) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) clean[k] = v;
  return clean;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface BrandAsset {
  fileId?: string;
  url: string;
  caption?: string;
}

/** `id`, `slug` & fileId hanya untuk href/aksi/src, bukan teks tampilan. */
export interface BrandItem {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
  enabled: boolean;
  instructions: string | null;
  language: string | null;
  platformInstructions: Record<string, unknown> | null;
  languageProfiles: Record<string, unknown> | null;
  enforcement: Record<string, unknown> | null;
  palette: string[];
  fontFamilies: string[];
  logoFileIds: string[];
  preferredFormats: string[];
  assets: BrandAsset[];
  customFonts: Record<string, unknown>[];
  introFileId: string | null;
  outroFileId: string | null;
  createdAtLabel: string;
  updatedAtLabel: string;
}

/** Bentuk tampilan daftar: membuang id, slug & fileId. */
export interface BrandDisplay {
  name: string;
  isDefault: boolean;
  enabled: boolean;
  palette: string[];
  language: string | null;
  updatedAtLabel: string;
}

export function normalizeBrand(payload: unknown): BrandItem | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  return {
    id: r.id,
    name: r.name,
    slug: typeof r.slug === 'string' ? r.slug : '',
    isDefault: r.isDefault === true,
    enabled: r.enabled !== false,
    instructions: typeof r.instructions === 'string' ? r.instructions : null,
    language: typeof r.language === 'string' ? r.language : null,
    platformInstructions: jsonRecord(r.platformInstructions),
    languageProfiles: jsonRecord(r.languageProfiles),
    enforcement: jsonRecord(r.enforcement),
    palette: stringArray(r.palette),
    fontFamilies: stringArray(r.fontFamilies),
    logoFileIds: stringArray(r.logoFileIds),
    preferredFormats: stringArray(r.preferredFormats),
    assets: Array.isArray(r.assets)
      ? r.assets.flatMap((entry): BrandAsset[] => {
          const a = record(entry);
          if (!a || typeof a.url !== 'string' || !a.url.trim()) return [];
          return [{
            url: a.url,
            ...(typeof a.fileId === 'string' ? { fileId: a.fileId } : {}),
            ...(typeof a.caption === 'string' ? { caption: a.caption } : {}),
          }];
        })
      : [],
    customFonts: Array.isArray(r.customFonts)
      ? r.customFonts.flatMap((entry) => {
          const f = record(entry);
          return f ? [f] : [];
        })
      : [],
    introFileId: typeof r.introFileId === 'string' && r.introFileId.trim() ? r.introFileId : null,
    outroFileId: typeof r.outroFileId === 'string' && r.outroFileId.trim() ? r.outroFileId : null,
    createdAtLabel: dateLabel(r.createdAt),
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function normalizeBrands(payload: unknown): BrandItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.brands) ? r.brands : [])
    .map(normalizeBrand)
    .filter((b): b is BrandItem => b !== null);
}

export function toBrandDisplay(item: BrandItem): BrandDisplay {
  return {
    name: item.name,
    isDefault: item.isDefault,
    enabled: item.enabled,
    palette: item.palette,
    language: item.language,
    updatedAtLabel: item.updatedAtLabel,
  };
}

export interface BrandCreateFormValues {
  name: string;
  paletteLines: string[];
  instructions: string;
  language: string;
  enabled: boolean;
}

export const EMPTY_BRAND_CREATE_FORM: BrandCreateFormValues = {
  name: '',
  paletteLines: ['#2563EB'],
  instructions: '',
  language: '',
  enabled: true,
};

export interface BrandFormErrors {
  name?: string;
  paletteLines?: Record<number, string>;
  instructions?: string;
  language?: string;
}

export function validatePaletteLines(lines: readonly string[]): Record<number, string> {
  const errors: Record<number, string> = {};
  lines.forEach((line, index) => {
    const clean = line.trim();
    if (clean && !safeHexSwatch(clean)) {
      errors[index] = 'Gunakan kode warna hex seperti #2563EB.';
    }
  });
  return errors;
}

export function validateBrandCreateForm(form: BrandCreateFormValues): BrandFormErrors {
  const errors: BrandFormErrors = {};
  if (!form.name.trim()) errors.name = 'Nama kit merek wajib diisi.';
  if (form.name.trim().length > 255) errors.name = 'Nama maksimal 255 karakter.';
  const paletteErrors = validatePaletteLines(form.paletteLines);
  if (Object.keys(paletteErrors).length) errors.paletteLines = paletteErrors;
  if (form.instructions.length > 20_000) errors.instructions = 'Petunjuk maksimal 20.000 karakter.';
  if (form.language.trim().length > 64) errors.language = 'Bahasa maksimal 64 karakter.';
  return errors;
}

/** Persis createBrandSchema BE: field strict, tanpa slug/isDefault/organizationId. */
export function buildCreateBrandPayload(form: BrandCreateFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    enabled: form.enabled,
    palette: form.paletteLines.map((line) => line.trim()).filter(Boolean),
  };
  if (form.instructions.trim()) payload.instructions = form.instructions.trim();
  if (form.language.trim()) payload.language = form.language.trim();
  return payload;
}

function parseJsonField(
  raw: string,
  label: string,
  kind: 'object' | 'array',
): { value?: unknown; error?: string } {
  if (!raw.trim()) return { value: kind === 'object' ? {} : [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (kind === 'object' && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) {
      return { error: `${label} harus berupa objek JSON yang valid.` };
    }
    if (kind === 'array' && !Array.isArray(parsed)) {
      return { error: `${label} harus berupa daftar JSON yang valid.` };
    }
    return { value: parsed };
  } catch {
    return { error: `${label} harus berupa JSON yang valid.` };
  }
}

export interface BrandEditFormValues {
  name: string;
  enabled: boolean;
  language: string;
  instructions: string;
  paletteLines: string[];
  fontFamiliesLines: string[];
  preferredFormatsLines: string[];
  logoFileIds: string[];
  platformInstructionsJson: string;
  languageProfilesJson: string;
  enforcementJson: string;
  assetsJson: string;
  customFontsJson: string;
  introFileId: string;
  outroFileId: string;
}

export interface BrandEditErrors {
  name?: string;
  paletteLines?: Record<number, string>;
  platformInstructionsJson?: string;
  languageProfilesJson?: string;
  enforcementJson?: string;
  assetsJson?: string;
  customFontsJson?: string;
}

export const BRAND_JSON_LABELS: Record<'platformInstructionsJson' | 'languageProfilesJson' | 'enforcementJson' | 'assetsJson' | 'customFontsJson', string> = {
  platformInstructionsJson: 'Petunjuk per platform',
  languageProfilesJson: 'Profil bahasa',
  enforcementJson: 'Aturan penerapan',
  assetsJson: 'Aset merek',
  customFontsJson: 'Font kustom',
};

export function validateBrandEditForm(form: BrandEditFormValues): BrandEditErrors {
  const errors: BrandEditErrors = {};
  if (!form.name.trim()) errors.name = 'Nama kit merek wajib diisi.';
  const paletteErrors: Record<number, string> = {};
  form.paletteLines.forEach((line, index) => {
    if (line.trim().length > 128) paletteErrors[index] = 'Setiap entri palet maksimal 128 karakter.';
  });
  if (Object.keys(paletteErrors).length) errors.paletteLines = paletteErrors;
  const checks: Array<[BrandEditFormValues, keyof typeof BRAND_JSON_LABELS, 'object' | 'array']> = [
    [form, 'platformInstructionsJson', 'object'],
    [form, 'languageProfilesJson', 'object'],
    [form, 'enforcementJson', 'object'],
    [form, 'assetsJson', 'array'],
    [form, 'customFontsJson', 'array'],
  ];
  for (const [values, key, kind] of checks) {
    const parsed = parseJsonField(values[key], BRAND_JSON_LABELS[key], kind);
    if (parsed.error) errors[key] = parsed.error;
  }
  const assets = parseJsonField(form.assetsJson, BRAND_JSON_LABELS.assetsJson, 'array').value;
  if (Array.isArray(assets) && assets.some((a) => !record(a) || typeof record(a)?.url !== 'string' || !(record(a)?.url as string).trim())) {
    errors.assetsJson = 'Setiap aset memerlukan alamat URL yang terisi.';
  }
  return errors;
}

/** Persis updateBrandSchema BE (PUT/PATCH), tanpa field yang tidak diterima. */
export function buildUpdateBrandPayload(form: BrandEditFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    enabled: form.enabled,
    palette: form.paletteLines.map((s) => s.trim()).filter(Boolean),
    fontFamilies: form.fontFamiliesLines.map((s) => s.trim()).filter(Boolean),
    preferredFormats: form.preferredFormatsLines.map((s) => s.trim()).filter(Boolean),
    logoFileIds: form.logoFileIds.map((s) => s.trim()).filter(Boolean),
    language: form.language.trim(),
    instructions: form.instructions.trim(),
    platformInstructions: parseJsonField(form.platformInstructionsJson, '', 'object').value,
    languageProfiles: parseJsonField(form.languageProfilesJson, '', 'object').value,
    enforcement: parseJsonField(form.enforcementJson, '', 'object').value,
    assets: parseJsonField(form.assetsJson, '', 'array').value,
    customFonts: parseJsonField(form.customFontsJson, '', 'array').value,
    introFileId: form.introFileId.trim(),
    outroFileId: form.outroFileId.trim(),
  };
  return payload;
}

export function toBrandEditForm(item: BrandItem): BrandEditFormValues {
  return {
    name: item.name,
    enabled: item.enabled,
    language: item.language ?? '',
    instructions: item.instructions ?? '',
    paletteLines: [...item.palette],
    fontFamiliesLines: [...item.fontFamilies],
    preferredFormatsLines: [...item.preferredFormats],
    logoFileIds: [...item.logoFileIds],
    platformInstructionsJson: JSON.stringify(item.platformInstructions ?? {}, null, 2),
    languageProfilesJson: JSON.stringify(item.languageProfiles ?? {}, null, 2),
    enforcementJson: JSON.stringify(item.enforcement ?? {}, null, 2),
    assetsJson: JSON.stringify(item.assets, null, 2),
    customFontsJson: JSON.stringify(item.customFonts, null, 2),
    introFileId: item.introFileId ?? '',
    outroFileId: item.outroFileId ?? '',
  };
}

/** 402 datang dari kuota Sections.BRANDS (STARTER = 0), 403 dari RBAC brands:*. */
export function mapBrandError(err: unknown, fallback: string, action: 'read' | 'create' | 'update' | 'delete' | 'default' = 'read'): string {
  if (err instanceof ApiError) {
    if (err.status === 402) {
      return action === 'create'
        ? 'Langganan organisasi belum menyediakan kuota kit merek tambahan. Periksa halaman langganan atau hapus kit merek yang tidak dipakai.'
        : 'Langganan aktif diperlukan untuk memakai kit merek. Periksa halaman langganan organisasi.';
    }
    if (err.status === 403) return 'Anda tidak memiliki izin untuk mengelola kit merek ini.';
    if (err.status === 404) return 'Kit merek tidak ditemukan atau telah dihapus.';
    if (err.status === 400) return 'Periksa kembali isian kit merek, lalu coba lagi.';
  }
  return fallback;
}

export const brandsApi = {
  list: () => apiRequest<unknown>('/brands').then(normalizeBrands),
  get: (id: string) =>
    apiRequest<unknown>(`/brands/${encodeURIComponent(id)}`).then((data) => normalizeBrand((record(data) || {}).brand)),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/brands', { method: 'POST', body }).then((data) => normalizeBrand((record(data) || {}).brand)),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/brands/${encodeURIComponent(id)}`, { method: 'PUT', body }).then((data) =>
      normalizeBrand((record(data) || {}).brand),
    ),
  setDefault: (id: string) =>
    apiRequest<unknown>(`/brands/${encodeURIComponent(id)}/default`, { method: 'POST' }).then((data) =>
      normalizeBrand((record(data) || {}).brand),
    ),
  remove: (id: string) =>
    apiRequest<unknown>(`/brands/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
