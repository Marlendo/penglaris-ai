import { useState } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import type { IntegrationDisplay } from '../../api/integrations';
import {
  G2_FAMILY_IDENTIFIERS,
  G2_FAMILY_LABELS,
  G2_FAMILY_SPECS,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_MAX_CHARS,
  G2_INSTANCE_REQUIRED_COPY,
  isG2FamilyIdentifier,
  mapG2AuthorizeError,
  startG2InstanceConnect,
  type G2FamilyId,
  type G2Identifier,
} from '../../api/g2-instance-connect';
import type { QueryState } from '../../hooks/use-post-query';

export interface G2InstanceConnectCardViewProps {
  family: G2FamilyId;
  identifier: G2Identifier;
  instance: string;
  onIdentifierChange: (id: G2Identifier) => void;
  onInstanceChange: (value: string) => void;
  /** Status dari integrations 4c keluarga ini; tanpa internalId. */
  connectedChannels: readonly IntegrationDisplay[];
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  busy: boolean;
  error: string | null;
  onConnect: () => void;
}

/** Kartu connect G2 per-instance: registrasi/probe dinamis di BE, tanpa form rahasia atau configId FE. */
export function G2InstanceConnectCardView({
  family, identifier, instance, onIdentifierChange, onInstanceChange,
  connectedChannels, integrationsStatus, integrationsError, onIntegrationsRetry,
  busy, error, onConnect,
}: G2InstanceConnectCardViewProps) {
  const spec = G2_FAMILY_SPECS[family];
  return (
    <section
      aria-labelledby={`hubungkan-${family}`}
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="space-y-1">
        <h3 id={`hubungkan-${family}`} className="text-base font-bold text-ink">
          {spec.title}
        </h3>
        <p className="text-xs leading-5 text-ink-muted">{spec.capabilityCopy}</p>
      </div>

      {connectedChannels.length > 0 && (
        <ul className="space-y-2">
          {connectedChannels.map((channel) => (
            <li
              key={channel.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft bg-soft p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="truncate text-sm font-semibold text-ink">{channel.label}</p>
                <p className="text-xs text-ink-muted">{channel.tokenText}</p>
              </div>
              <Badge tone={channel.statusText === 'Aktif' ? 'positive' : 'brand'}>
                {channel.statusText}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      {integrationsStatus === 'loading' && connectedChannels.length === 0 && <PageSkeleton />}
      {integrationsStatus === 'error' && (
        <SettingsErrorBox
          message={integrationsError || 'Daftar channel belum dapat dimuat.'}
          onRetry={onIntegrationsRetry}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${family}-identifier`} className="text-sm font-semibold text-ink">
            Jenis instance
          </label>
          <select
            id={`${family}-identifier`}
            value={identifier}
            onChange={(e) => {
              if (isG2FamilyIdentifier(family, e.target.value)) onIdentifierChange(e.target.value);
            }}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          >
            {G2_FAMILY_IDENTIFIERS[family].map((id) => (
              <option key={id} value={id}>{G2_FAMILY_LABELS[id]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${family}-instance`} className="text-sm font-semibold text-ink">
            Instance
          </label>
          <input
            id={`${family}-instance`}
            type="text"
            value={instance}
            onChange={(e) => onInstanceChange(e.target.value)}
            maxLength={G2_INSTANCE_MAX_CHARS}
            placeholder={G2_INSTANCE_HELP_COPY}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          <p className="mt-1 text-xs text-ink-muted">{G2_INSTANCE_HELP_COPY}</p>
        </div>
      </div>

      {error && <SettingsErrorBox message={error} />}

      <div className="flex flex-wrap gap-3">
        <Button
          loading={busy}
          disabled={busy}
          onClick={onConnect}
        >
          {busy ? `Membuka ${G2_FAMILY_LABELS[identifier]}…` : 'Hubungkan'}
        </Button>
      </div>
    </section>
  );
}

export function G2InstanceConnectCard({
  family,
  integrationsStatus, integrationsError, onIntegrationsRetry, channels,
}: {
  family: G2FamilyId;
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  channels: readonly IntegrationDisplay[];
}) {
  const defaultIdentifier = G2_FAMILY_IDENTIFIERS[family][0]!;
  const [identifier, setIdentifier] = useState<G2Identifier>(defaultIdentifier);
  const [instance, setInstance] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectedChannels = channels.filter((channel) =>
    isG2FamilyIdentifier(family, channel.providerIdentifier),
  );

  const handleConnect = () => {
    setError(null);
    const value = instance.trim();
    if (!value || value.length > G2_INSTANCE_MAX_CHARS) {
      setError(G2_INSTANCE_REQUIRED_COPY);
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        await startG2InstanceConnect(identifier, value, (url) => window.location.assign(url));
      } catch (err) {
        setError(mapG2AuthorizeError(err));
        setBusy(false);
      }
    })();
  };

  return (
    <G2InstanceConnectCardView
      family={family}
      identifier={identifier}
      instance={instance}
      onIdentifierChange={setIdentifier}
      onInstanceChange={setInstance}
      connectedChannels={connectedChannels}
      integrationsStatus={integrationsStatus}
      integrationsError={integrationsError}
      onIntegrationsRetry={onIntegrationsRetry}
      busy={busy}
      error={error}
      onConnect={handleConnect}
    />
  );
}
