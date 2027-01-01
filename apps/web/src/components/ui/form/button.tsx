
import {
  ButtonHTMLAttributes,
  DetailedHTMLProps,
  FC,
  useCallback,
  useState,
} from 'react';
import { clsx } from 'clsx';
const ReactLoading = ({ width = 20, height = 20 }: { type?: string; color?: string; width?: number; height?: number }) => {
  const size = Math.min(width, height);
  const borderWidth = Math.max(2, Math.round(size / 8));
  return (
    <div
      style={{
        width: size,
        height: size,
        border: `${borderWidth}px solid transparent`,
        borderTopColor: 'currentColor',
        borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }}
    />
  );
};
  export const Button: FC<
    DetailedHTMLProps<
      ButtonHTMLAttributes<HTMLButtonElement>,
      HTMLButtonElement
    > & {
      secondary?: boolean;
      danger?: boolean;
      loading?: boolean;
      innerClassName?: string;
    }
  > = ({ children, loading, innerClassName, secondary, danger, ...props }) => {
  const [height, setHeight] = useState<number | null>(null);
  const buttonRef = useCallback((node: HTMLButtonElement | null) => {
    if (node) {
      setHeight(node.offsetHeight);
    }
  }, []);
  return (
    <button
      {...props}
      type={props.type || 'button'}
      ref={buttonRef}
      className={clsx(
        (props.disabled || loading) && 'opacity-50 pointer-events-none',
        `${
          danger ? 'bg-danger-tint text-danger hover:bg-danger-tint active:scale-[0.98]'
          : secondary ? 'bg-panel text-ink border border-line hover:bg-hover'
          : 'bg-brand text-white hover:bg-brand-ink active:scale-[0.98]'
        } px-[20px] h-[40px] text-[14px] font-[500] rounded-[8px] cursor-pointer items-center justify-center flex relative transition-all duration-150 focus-visible:ring-2 ring-brand/40 outline-hidden`,
        props?.className
      )}
      aria-busy={loading || undefined}
    >
      {loading && (
        <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
          <ReactLoading
            width={height! / 2}
            height={height! / 2}
          />
        </div>
      )}
      <div
        className={clsx(
          innerClassName,
          'flex-1 items-center justify-center flex',
          loading && 'opacity-0'
        )}
      >
        {children}
      </div>
    </button>
  );
};
