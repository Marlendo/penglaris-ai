import { prettifyProviderIdentifier } from './integrations';
import {
  G2_AUTHORIZE_402_COPY,
  G2_AUTHORIZE_403_COPY,
  G2_FAMILY_SPECS,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_INSTANCE_MAX_CHARS,
  G2_INSTANCE_REQUIRED_COPY,
  G2_MASTODON_IDENTIFIERS,
  G2_UPSTREAM_COPY,
  g2InstanceApi,
  isG2MastodonIdentifier,
  mapG2AuthorizeError,
  mapG2CallbackError,
  startG2InstanceConnect,
  type G2MastodonIdentifier,
} from './g2-instance-connect';

/** Kompatibilitas penuh modul Mastodon 14277528 di atas jalur G2 generik. */
export const G2_CAPABILITY_COPY = G2_FAMILY_SPECS.mastodon.capabilityCopy;
export {
  G2_AUTHORIZE_402_COPY,
  G2_AUTHORIZE_403_COPY,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_INSTANCE_MAX_CHARS,
  G2_INSTANCE_REQUIRED_COPY,
  G2_MASTODON_IDENTIFIERS,
  G2_UPSTREAM_COPY,
  isG2MastodonIdentifier,
  type G2MastodonIdentifier,
};
export { buildG2InstanceInput, isG2FamilyIdentifier } from './g2-instance-connect';

/** Kompatibilitas 4 label Mastodon (tanpa mengekspos identifier keluarga lain). */
export const G2_MASTODON_LABELS: Readonly<Record<G2MastodonIdentifier, string>> = {
  mastodon: prettifyProviderIdentifier('mastodon'),
  akkoma: prettifyProviderIdentifier('akkoma'),
  friendica: prettifyProviderIdentifier('friendica'),
  gotosocial: prettifyProviderIdentifier('gotosocial'),
};

export const mapG2MastodonAuthorizeError = (err: unknown) => mapG2AuthorizeError(err);
export const mapG2MastodonCallbackError = (
  err: unknown,
  identifier: G2MastodonIdentifier,
) => mapG2CallbackError(err, identifier);

export const mastodonConnectApi = {
  authorize: (identifier: G2MastodonIdentifier, instance: string) =>
    g2InstanceApi.authorize(identifier, instance),
  callback: (identifier: G2MastodonIdentifier, code: string, state: string) =>
    g2InstanceApi.callback(identifier, code, state),
};

export const startMastodonConnect = (
  identifier: G2MastodonIdentifier,
  instance: string,
  assign: (url: string) => void,
) => startG2InstanceConnect(identifier, instance, assign);
