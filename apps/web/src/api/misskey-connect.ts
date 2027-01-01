import { prettifyProviderIdentifier } from './integrations';
import {
  G2_AUTHORIZE_402_COPY,
  G2_AUTHORIZE_403_COPY,
  G2_FAMILY_SPECS,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_INSTANCE_MAX_CHARS,
  G2_INSTANCE_REQUIRED_COPY,
  G2_MISSKEY_IDENTIFIERS,
  G2_UPSTREAM_COPY,
  g2InstanceApi,
  isG2MisskeyIdentifier,
  mapG2AuthorizeError,
  mapG2CallbackError,
  startG2InstanceConnect,
  type G2MisskeyIdentifier,
} from './g2-instance-connect';

/** Kontrak Misskey/Sharkey (G2b) di atas jalur G2 generik. */
export const G2_MISSKEY_CAPABILITY_COPY = G2_FAMILY_SPECS.misskey.capabilityCopy;
export {
  G2_AUTHORIZE_402_COPY,
  G2_AUTHORIZE_403_COPY,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_INSTANCE_MAX_CHARS,
  G2_INSTANCE_REQUIRED_COPY,
  G2_MISSKEY_IDENTIFIERS,
  G2_UPSTREAM_COPY,
  isG2MisskeyIdentifier,
  type G2MisskeyIdentifier,
};
export { buildG2InstanceInput, isG2FamilyIdentifier } from './g2-instance-connect';

/** Label Misskey/Sharkey dari identifier legacy. */
export const G2_MISSKEY_LABELS: Readonly<Record<G2MisskeyIdentifier, string>> = {
  misskey: prettifyProviderIdentifier('misskey'),
  sharkey: prettifyProviderIdentifier('sharkey'),
};

export const mapG2MisskeyAuthorizeError = (err: unknown) => mapG2AuthorizeError(err);
export const mapG2MisskeyCallbackError = (
  err: unknown,
  identifier: G2MisskeyIdentifier,
) => mapG2CallbackError(err, identifier);

export const misskeyConnectApi = {
  authorize: (identifier: G2MisskeyIdentifier, instance: string) =>
    g2InstanceApi.authorize(identifier, instance),
  callback: (identifier: G2MisskeyIdentifier, code: string, state: string) =>
    g2InstanceApi.callback(identifier, code, state),
};

export const startMisskeyConnect = (
  identifier: G2MisskeyIdentifier,
  instance: string,
  assign: (url: string) => void,
) => startG2InstanceConnect(identifier, instance, assign);
