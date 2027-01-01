import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { brandKitGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { BrandsService, type BrandWrite } from '../services/brands-service';

const COLOR_ROLES = ['primary', 'accent', 'background', 'text'] as const;
const LOGO_ROLES = ['main', 'icon', 'dark'] as const;

const paletteEntry = z.union([
  z.string().min(1).max(128),
  z.object({
    name: z.string().max(128).optional(),
    hex: z.string().max(32).optional(),
    role: z.enum(COLOR_ROLES).optional(),
  }).strict(),
]);
const logoFileEntry = z.union([
  z.string().min(1).max(255),
  z.object({ fileId: z.string().min(1).max(255), role: z.enum(LOGO_ROLES).optional() }).strict(),
]);
const fontFamilyEntry = z.union([
  z.string().min(1).max(255),
  z.object({ name: z.string().max(255).optional(), fallback: z.string().max(255).optional() }).strict(),
]);
const boundedRecord = (valueMax: number, maxKeys: number) =>
  z.record(z.string(), z.unknown().refine((v) => JSON.stringify(v ?? null).length <= valueMax, {
    message: 'Isian terlalu besar.',
  })).refine((v) => Object.keys(v).length <= maxKeys, { message: 'Terlalu banyak entri.' });

const brandWriteBase = {
  instructions: z.string().max(20_000).optional(),
  language: z.string().max(64).optional(),
  platformInstructions: boundedRecord(20_000, 50).optional(),
  languageProfiles: boundedRecord(20_000, 50).optional(),
  enabled: z.boolean().optional(),
  logoFileIds: z.array(logoFileEntry).max(50).optional(),
  palette: z.array(paletteEntry).max(50).optional(),
  fontFamilies: z.array(fontFamilyEntry).max(50).optional(),
  preferredFormats: z.array(z.string().min(1).max(64)).max(50).optional(),
  enforcement: boundedRecord(20_000, 50).optional(),
  assets: z.array(
    z.object({
      fileId: z.string().max(255).optional(),
      url: z.string().min(1).max(2048),
      caption: z.string().max(1000).optional(),
    }).strict(),
  ).max(100).optional(),
};

const createBrandSchema = z.object({ name: z.string().min(1).max(255), ...brandWriteBase }).strict();
const updateBrandSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  ...brandWriteBase,
  customFonts: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
  introFileId: z.string().max(255).optional(),
  outroFileId: z.string().max(255).optional(),
}).strict();

/** Normalisasi ke tipe kolom jsonColumn<string[]> di schema (brand-kit.ts:121-134,147-225). */
function normalizeWrite(body: z.infer<typeof createBrandSchema> | z.infer<typeof updateBrandSchema>): BrandWrite {
  const out: BrandWrite = {};
  if (body.name !== undefined) out.name = body.name;
  if (body.instructions !== undefined) out.instructions = body.instructions;
  if (body.language !== undefined) out.language = body.language;
  if (body.platformInstructions !== undefined) out.platformInstructions = body.platformInstructions;
  if (body.languageProfiles !== undefined) out.languageProfiles = body.languageProfiles;
  if (body.enabled !== undefined) out.enabled = body.enabled;
  if (body.enforcement !== undefined) out.enforcement = body.enforcement;
  if (body.assets !== undefined) out.assets = body.assets;
  if ('customFonts' in body && body.customFonts !== undefined) out.customFonts = body.customFonts;
  if ('introFileId' in body && body.introFileId !== undefined) out.introFileId = body.introFileId;
  if ('outroFileId' in body && body.outroFileId !== undefined) out.outroFileId = body.outroFileId;
  if (body.logoFileIds !== undefined) {
    out.logoFileIds = body.logoFileIds
      .map((entry) => (typeof entry === 'string' ? entry : entry.fileId))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (body.palette !== undefined) {
    out.palette = body.palette
      .map((entry) => (typeof entry === 'string' ? entry : entry.hex || entry.name || ''))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (body.fontFamilies !== undefined) {
    out.fontFamilies = body.fontFamilies
      .map((entry) => (typeof entry === 'string' ? entry : entry.name || ''))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (body.preferredFormats !== undefined) out.preferredFormats = body.preferredFormats;
  return out;
}

export function createBrandRoute(deps: { db: LocalDbClient; jwtSecret?: string; service?: BrandsService }) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new BrandsService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  // brands.controller.ts:153-202 — RBAC brands:<action> + @CheckPolicies(Sections.BRANDS).
  const readPerm = requirePermission(deps.db, 'brands', 'read');
  const createPerm = requirePermission(deps.db, 'brands', 'create');
  const updatePerm = requirePermission(deps.db, 'brands', 'update');
  const deletePerm = requirePermission(deps.db, 'brands', 'delete');
  const payRead = brandKitGuard(deps.db, 'read', (orgId) => service.count(orgId));
  const payCreate = brandKitGuard(deps.db, 'create', (orgId) => service.count(orgId));
  const payUpdate = brandKitGuard(deps.db, 'update', (orgId) => service.count(orgId));
  const payDelete = brandKitGuard(deps.db, 'delete', (orgId) => service.count(orgId));

  route.get('/brands', requireAuth, bindContextOrg, readPerm, payRead, (c) =>
    success(c, { brands: service.list(c.get('orgId')!) }),
  );

  // Get satu brand (scoped) — memakai BrandsService.getBrand yang sudah ada di legacy.
  route.get('/brands/:id', requireAuth, bindContextOrg, readPerm, payRead, (c) => {
    const brand = service.get(c.get('orgId')!, c.req.param('id') ?? '');
    if (!brand) throw new AppError(404, 'NOT_FOUND', 'Brand tidak ditemukan.');
    return success(c, { brand });
  });

  route.post('/brands', requireAuth, bindContextOrg, createPerm, payCreate, async (c) => {
    const body = await parseJson(c, createBrandSchema);
    return success(c, { brand: service.create(c.get('orgId')!, normalizeWrite(body) as BrandWrite & { name: string }) }, { status: 201 });
  });

  const update = async (c: Context<AppEnv>) => {
    const body = await parseJson(c, updateBrandSchema);
    const brand = service.update(c.get('orgId')!, c.req.param('id') ?? '', normalizeWrite(body));
    if (!brand) throw new AppError(404, 'NOT_FOUND', 'Brand tidak ditemukan.');
    return success(c, { brand });
  };
  route.put('/brands/:id', requireAuth, bindContextOrg, updatePerm, payUpdate, update);
  route.patch('/brands/:id', requireAuth, bindContextOrg, updatePerm, payUpdate, update);

  route.delete('/brands/:id', requireAuth, bindContextOrg, deletePerm, payDelete, (c) => {
    if (!service.delete(c.get('orgId')!, c.req.param('id') ?? '')) {
      throw new AppError(404, 'NOT_FOUND', 'Brand tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  route.post('/brands/:id/default', requireAuth, bindContextOrg, updatePerm, payUpdate, (c) => {
    const brand = service.setDefault(c.get('orgId')!, c.req.param('id') ?? '');
    if (!brand) throw new AppError(404, 'NOT_FOUND', 'Brand tidak ditemukan.');
    return success(c, { brand });
  });

  return route;
}
