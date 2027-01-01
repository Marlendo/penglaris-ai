
import { FC, ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export const EmptyState: FC<EmptyStateProps> = ({ icon, title, description, action, className }) => {
  return (
    <div className={`bg-panel border border-line rounded-[12px] p-[32px] flex flex-col items-center gap-[12px] text-center ${className || ''}`}>
      {icon && (
        <div className="text-ink-muted/40">
          {icon}
        </div>
      )}
      <div className="text-[16px] font-[600] text-ink">{title}</div>
      {description && (
        <div className="text-[13px] text-ink-muted max-w-[320px]">{description}</div>
      )}
      {action && (
        <div className="mt-[8px]">{action}</div>
      )}
    </div>
  );
};
