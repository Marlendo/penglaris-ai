import { Button } from '../ui/form/button';

export function SettingsErrorBox({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && <Button secondary onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}
