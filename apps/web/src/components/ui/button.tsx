import type { ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

/** Button kanonik berasal dari library bersama yang sudah dimigrasi. */
export { Button } from './form/button';

type Variant = 'primary' | 'secondary';

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-ink',
  secondary:
    'border border-line bg-panel text-ink hover:bg-hover',
};

export function LinkButton({
  variant = 'primary',
  className = '',
  children,
  ...props
}: LinkProps & { variant?: Variant; children: ReactNode }) {
  return (
    <Link className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props}>
      {children}
    </Link>
  );
}

export function Badge({
  children,
  tone = 'brand',
}: {
  children: ReactNode;
  tone?: 'brand' | 'positive';
}) {
  const toneClass =
    tone === 'positive'
      ? 'bg-positive-tint text-positive border-positive/25'
      : 'bg-brand-tint text-brand-ink border-brand/25';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${toneClass}`}
    >
      {children}
    </span>
  );
}
