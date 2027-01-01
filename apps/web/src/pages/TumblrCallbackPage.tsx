import {
  OAuth2CallbackPage,
  OAuth2CallbackView,
  type OAuth2CallbackViewProps,
} from './OAuth2CallbackPage';

export type TumblrCallbackViewProps = Omit<OAuth2CallbackViewProps, 'providerId'>;

/** Kompatibilitas penuh callback Tumblr 098b136f di atas callback generik 4al. */
export function TumblrCallbackView(props: TumblrCallbackViewProps) {
  return <OAuth2CallbackView {...props} providerId="tumblr" />;
}

export function TumblrCallbackPage() {
  return <OAuth2CallbackPage providerId="tumblr" />;
}
