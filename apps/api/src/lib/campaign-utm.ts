/**
 * Port murni dari `_appendUtmToMessages` (posts.service.ts:1110-1153)
 * tanpa lookup short-link/DB: `shortLinkDomain` menjadi parameter opsional.
 */
export function campaignUtmSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

export function appendCampaignUtm(
  messages: string[],
  campaign: { name: string; utmEnabled?: boolean | null },
  providerIdentifier?: string,
  shortLinkDomain?: string,
): string[] {
  if (!campaign.utmEnabled || !providerIdentifier) return messages;
  const slug = campaignUtmSlug(campaign.name);
  const utm = `utm_campaign=${encodeURIComponent(slug)}&utm_source=${encodeURIComponent(providerIdentifier)}&utm_medium=social`;

  return messages.map((msg) =>
    msg.replace(/(https?:\/\/[^\s<"']+)/g, (url) => {
      const trailing = url.match(/[).,]+$/)?.[0] || '';
      const core = trailing ? url.slice(0, -trailing.length) : url;
      if (core.includes('utm_campaign')) return url;
      if (shortLinkDomain && shortLinkDomain !== 'empty' && core.includes(shortLinkDomain)) {
        return url;
      }
      const sep = core.includes('?') ? '&' : '?';
      return `${core}${sep}${utm}${trailing}`;
    }),
  );
}
