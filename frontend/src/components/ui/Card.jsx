export function Card({ children, className = '', padding = 'default' }) {
  const paddingClass =
    padding === 'none' ? '' : padding === 'compact' ? 'p-4' : 'p-5 sm:p-6';

  return (
    <div
      className={`rounded-xl border border-border bg-surface shadow-card ${paddingClass} ${className}`}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, description, action, className = '' }) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
        {description && (
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
