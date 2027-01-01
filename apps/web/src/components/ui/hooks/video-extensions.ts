/** Daftar ekstensi video bersama (salinan dari libraries/helpers/utils/video.extensions). */
export const VIDEO_EXTENSIONS = [
  'mp4',
  'webm',
  'mov',
  'm4v',
  'avi',
  'mkv',
] as const;

const VIDEO_EXTENSION_REGEX = new RegExp(
  `\\.(${VIDEO_EXTENSIONS.join('|')})(\\?|#|$)`,
  'i',
);

export const isVideoPath = (path: string | undefined | null): boolean =>
  !!path && VIDEO_EXTENSION_REGEX.test(path);
