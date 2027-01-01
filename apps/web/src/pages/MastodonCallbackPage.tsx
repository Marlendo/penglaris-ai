import {
  G2CallbackPage,
  G2CallbackView,
  type G2CallbackViewProps,
} from './G2CallbackPage';
import type { G2MastodonIdentifier } from '../api/mastodon-connect';

export type MastodonCallbackViewProps = Omit<G2CallbackViewProps, 'family'> & {
  identifier: G2MastodonIdentifier;
};

/** Kompatibilitas penuh callback Mastodon 14277528 di atas callback G2 generik. */
export function MastodonCallbackView(props: MastodonCallbackViewProps) {
  return <G2CallbackView {...props} family="mastodon" />;
}

export function MastodonCallbackPage({ identifier }: { identifier: G2MastodonIdentifier }) {
  return <G2CallbackPage family="mastodon" identifier={identifier} />;
}
