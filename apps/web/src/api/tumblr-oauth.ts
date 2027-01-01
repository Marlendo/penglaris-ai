import {
  OAUTH2_CONNECT_SPECS,
  mapOAuth2AuthorizeError,
  mapOAuth2CallbackError,
  oauth2ConnectApi,
  parseAuthorizeUrl,
  startOAuth2Connect,
} from './oauth2-connect';

const SPEC = OAUTH2_CONNECT_SPECS.tumblr;

/** Kompatibilitas path/export Tumblr 098b136f; jalur aktual kini lewat registry oauth2-connect. */
export const TUMBLR_AUTHORIZE_PATH = SPEC.authorizePath;
export const TUMBLR_CALLBACK_API_PATH = SPEC.callbackApiPath;
export const TUMBLR_CALLBACK_PAGE_PATH = SPEC.callbackPath;
export const TUMBLR_CHANNELS_PATH = SPEC.channelsPath;

export const TUMBLR_CONFIG_MISSING_COPY = SPEC.configMissingCopy;
export const TUMBLR_AUTHORIZE_402_COPY = SPEC.authorize402Copy;
export const TUMBLR_AUTHORIZE_403_COPY = SPEC.authorize403Copy;
export const TUMBLR_AUTHORIZE_409_COPY = SPEC.authorize409Copy;
export const TUMBLR_CALLBACK_400_COPY = SPEC.callback400Copy;
export const TUMBLR_CALLBACK_403_COPY = SPEC.callback403Copy;

export { parseAuthorizeUrl };
export const mapTumblrAuthorizeError = (err: unknown) => mapOAuth2AuthorizeError('tumblr', err);
export const mapTumblrCallbackError = (err: unknown) => mapOAuth2CallbackError('tumblr', err);

export const tumblrOAuthApi = {
  authorize: (configId: string) => oauth2ConnectApi.authorize('tumblr', configId),
  callback: (code: string, state: string) => oauth2ConnectApi.callback('tumblr', code, state),
};

export const startTumblrConnect = (
  configId: string,
  assign: (url: string) => void,
) => startOAuth2Connect('tumblr', configId, assign);
