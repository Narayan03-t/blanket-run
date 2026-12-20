const VARIANT_CLASSES = {
  primary:
    'bg-forest-800 text-white border border-forest-800 hover:bg-forest-900 focus-visible:ring-forest-700',
  secondary:
    'bg-surface text-ink border border-border-strong hover:bg-muted focus-visible:ring-forest-700',
  accent:
    'bg-ember-500 text-white border border-ember-500 hover:bg-ember-600 focus-visible:ring-ember-500',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-muted hover:text-ink focus-visible:ring-forest-700',
};

const SIZE_CLASSES = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  className = '',
  ...props
}) {
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50 ${variantClass} ${sizeClass} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
