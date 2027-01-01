import type { SubscriptionDisplay } from './settings';

/**
 * Copy gate yang jujur mengikuti data BE (settings-service.subscriptionStatus):
 * - billingEnabled=false → penagihan nonaktif di instalasi ini (netral, tanpa klaim gratis selamanya)
 * - gateAllowsAccess=false → beberapa fitur berbayar belum dapat digunakan
 * - selain itu → akses tersedia
 */
export const GATE_BLOCKED_COPY =
  'Beberapa fitur berbayar belum dapat digunakan sampai langganan aktif.';
export const BILLING_DISABLED_COPY =
  'Penagihan nonaktif pada instalasi ini. Status akses mengikuti konfigurasi server.';
export const GATE_ALLOWED_COPY = 'Akses ke fitur berbayar tersedia untuk organisasi ini.';

/** Hanya fitur yang terbukti memasang billingGuard di route BE baru. */
export const GATED_FEATURES: readonly { title: string; description: string; evidence: string }[] =
  [
    {
      title: 'Menambah channel',
      description: 'Menyimpan channel baru pada organisasi.',
      evidence: 'apps/api/src/routes/integrations.ts:92',
    },
    {
      title: 'Menerbitkan postingan',
      description: 'Membuat postingan baru ke kalender.',
      evidence: 'apps/api/src/routes/posts.ts:105',
    },
    {
      title: 'Kampanye',
      description: 'Membuka dan mengelola kampanye berbayar.',
      evidence: 'apps/api/src/routes/campaigns.ts:159-187',
    },
  ];

export function gateNoticeFor(sub: SubscriptionDisplay): string {
  if (!sub.billingEnabled) return BILLING_DISABLED_COPY;
  if (!sub.gateAllowsAccess) return GATE_BLOCKED_COPY;
  return GATE_ALLOWED_COPY;
}

export interface BillingView {
  statusLabel: string;
  tierLabel: string;
  periodLabel: string;
  gateNotice: string;
  accessLabel: string;
  details: Array<{ label: string; value: string }>;
}

/** Menyusun tampilan dari whitelist BE; tidak memasukkan id atau field internal apa pun. */
export function toBillingView(sub: SubscriptionDisplay): BillingView {
  const details: Array<{ label: string; value: string }> = [];
  if (sub.isLifetime) details.push({ label: 'Jenis', value: 'Seumur hidup' });
  if (sub.totalChannels !== null)
    details.push({ label: 'Batas channel', value: String(sub.totalChannels) });
  if (sub.cancelAtLabel) details.push({ label: 'Berhenti pada', value: sub.cancelAtLabel });
  if (sub.gracePeriodEndLabel)
    details.push({ label: 'Akhir masa tenggang', value: sub.gracePeriodEndLabel });
  if (sub.createdAtLabel) details.push({ label: 'Dimulai', value: sub.createdAtLabel });
  if (sub.updatedAtLabel) details.push({ label: 'Terakhir diperbarui', value: sub.updatedAtLabel });
  return {
    statusLabel: sub.statusLabel,
    tierLabel: sub.tierLabel,
    periodLabel: sub.periodLabel,
    gateNotice: gateNoticeFor(sub),
    accessLabel: sub.accessLabel,
    details,
  };
}
