import { Badge } from './Badge.jsx';

export function EmptyState({
  icon: Icon,
  title,
  description,
  badgeLabel = 'Not implemented yet',
  action,
  details,
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-surface/70 px-6 py-12 text-center sm:px-10 sm:py-16">
      {Icon && (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-forest-100 bg-forest-50 text-forest-800">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
      {badgeLabel && (
        <Badge variant="outline" className="mb-3">
          {badgeLabel}
        </Badge>
      )}
      <h3 className="text-base font-semibold tracking-tight text-ink">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">{description}</p>
      {details && details.length > 0 && (
        <div className="mt-6 w-full max-w-md rounded-lg border border-border bg-canvas/70 p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Details
          </p>
          <ul className="mt-2.5 space-y-1.5 text-xs text-ink-secondary">
            {details.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ember-500"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
