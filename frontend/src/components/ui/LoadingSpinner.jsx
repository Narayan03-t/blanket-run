import { Loader2 } from 'lucide-react';

const SIZE_CLASSES = {
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
};

export function LoadingSpinner({ label = 'Loading...', size = 'md', className = '' }) {
  const iconSize = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 text-sm text-ink-secondary ${className}`}
    >
      <Loader2 className={`${iconSize} animate-spin text-forest-700`} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
