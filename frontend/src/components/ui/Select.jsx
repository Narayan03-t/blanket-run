export function Select({
  label,
  id,
  hint,
  error,
  options = [],
  className = '',
  selectClassName = '',
  ...props
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-ink-secondary">
          {label}
        </label>
      )}
      <select
        id={id}
        className={`block h-9 w-full rounded-lg border bg-surface px-3 text-sm text-ink focus:border-forest-700 focus:outline-none focus:ring-2 focus:ring-forest-700/15 disabled:cursor-not-allowed disabled:bg-muted disabled:text-ink-muted ${
          error ? 'border-ember-500 focus:border-ember-500 focus:ring-ember-500/20' : 'border-border-strong'
        } ${selectClassName}`}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <p className="text-xs text-ember-600">{error}</p>
      ) : (
        hint && <p className="text-xs text-ink-muted">{hint}</p>
      )}
    </div>
  );
}
