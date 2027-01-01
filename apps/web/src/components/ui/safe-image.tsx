import type { FC, ImgHTMLAttributes } from 'react';

/** Adaptasi dari react-shared-libraries/safe.image: img native (SPA Vite). */
type SafeImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string;
};

const SafeImage: FC<SafeImageProps> = ({
  src,
  alt,
  width,
  height,
  className,
  style,
  onError,
  ...rest
}) => (
  <img
    src={src}
    alt={alt || ''}
    width={typeof width === 'number' ? width : undefined}
    height={typeof height === 'number' ? height : undefined}
    className={className}
    style={style}
    onError={onError}
    {...rest}
  />
);

export default SafeImage;
