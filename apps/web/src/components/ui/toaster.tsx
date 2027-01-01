import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

type ToasterEvent = {
  text: string;
  type?: 'success' | 'warning';
  href?: string;
  hrefLabel?: string;
};

class ToasterEmitter extends EventTarget {
  show(params: ToasterEvent) {
    this.dispatchEvent(new CustomEvent('show', { detail: params }));
  }
}

const toaster = new ToasterEmitter();

/** Adaptasi dari react-shared-libraries/toaster: token semantik, tanpa hex. */
export const Toaster = () => {
  const [showToaster, setShowToaster] = useState(false);
  const [toasterText, setToasterText] = useState('');
  const [toasterType, setToasterType] = useState<'success' | 'warning' | ''>('');
  const [toasterHref, setToasterHref] = useState<string | undefined>(undefined);
  const [toasterHrefLabel, setToasterHrefLabel] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onShow = (event: Event) => {
      const params = (event as CustomEvent<ToasterEvent>).detail;
      setToasterText(params.text);
      setToasterType(params.type || 'success');
      setToasterHref(params.href);
      setToasterHrefLabel(params.hrefLabel);
      setShowToaster(true);
      const timer = setTimeout(() => setShowToaster(false), 4200);
      return () => clearTimeout(timer);
    };
    toaster.addEventListener('show', onShow);
    return () => toaster.removeEventListener('show', onShow);
  }, []);

  if (!showToaster) return <></>;

  const toneClass =
    toasterType === 'success'
      ? 'border-positive text-positive'
      : toasterType === 'warning'
        ? 'border-danger text-danger'
        : 'border-brand text-brand-ink';

  const toast = (
    <div
      role="status"
      className={clsx(
        'animate-fadeDown rounded-lg gap-3 flex items-center border border-line border-s-4 bg-panel px-4 py-3 min-w-[260px] max-w-[calc(100vw-2rem)] fixed start-[50%] text-ink shadow-panel z-[1000] top-6 -translate-x-50',
        toneClass,
      )}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        {toasterType === 'success' ? (
          <path d="M20 6 9 17l-5-5" />
        ) : (
          <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        )}
      </svg>
      <div className="flex-1 text-sm text-ink">{toasterText}</div>
      {toasterHref && (
        <a href={toasterHref} className="shrink-0 text-sm font-semibold underline">
          {toasterHrefLabel || toasterHref}
        </a>
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(toast, document.body)
    : toast;
};

export const useToaster = () => ({
  show: useCallback(
    (
      text: string,
      type?: 'success' | 'warning',
      href?: string,
      hrefLabel?: string,
    ) => toaster.show({ text, type, href, hrefLabel }),
    [],
  ),
});
