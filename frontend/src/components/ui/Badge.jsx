const VARIANT_CLASSES = {
  neutral: 'bg-muted text-ink-secondary border-border',
  forest: 'bg-forest-50 text-forest-800 border-forest-200',
  ember: 'bg-ember-50 text-ember-700 border-ember-100',
  outline: 'bg-transparent text-ink-secondary border-border-strong',
  success: 'bg-forest-50 text-forest-700 border-forest-200',
  warning: 'bg-ember-50 text-ember-700 border-ember-100',
};

const DOT_CLASSES = {
  neutral: 'bg-ink-muted',
  forest: 'bg-forest-700',
  ember: 'bg-ember-500',
  outline: 'bg-ink-muted',
  success: 'bg-forest-600',
  warning: 'bg-ember-500',
};

export function Badge({
  children,
  variant = 'neutral',
  dot = false,
  className = '',
}) {
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.neutral;
  const dotClass = DOT_CLASSES[variant] || DOT_CLASSES.neutral;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 ${variantClass} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />}
      {children}
    </span>
  );
}
