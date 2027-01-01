import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BrandMark } from '../../components/ui/icons';
import { PRODUCT_NAME } from '../../app/navigation';

export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-4 sm:py-8">
      <div className="flex flex-col items-start gap-4">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-2.5 rounded-lg text-ink no-underline"
        >
          <BrandMark size={32} className="shrink-0 text-brand" />
          <span className="text-lg font-bold tracking-tight">{PRODUCT_NAME}</span>
        </Link>
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight text-ink">{title}</h1>
          {description && (
            <p className="text-sm leading-6 text-ink-muted">{description}</p>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-7">
        {children}
      </section>

      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted">
          {footer}
        </div>
      )}
    </div>
  );
}
