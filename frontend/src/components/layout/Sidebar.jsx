import { ShieldCheck, X } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { NAVIGATION_ITEMS } from '../../routes/navigation.js';

function BrandMark() {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-forest-800 shadow-card">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M4 10.5L12 4.5L20 10.5V18.5C20 19.0523 19.5523 19.5 19 19.5H5C4.44772 19.5 4 19.0523 4 18.5V10.5Z"
          stroke="#F6F4EF"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M8 14H16" stroke="#C45D2C" strokeWidth="2" strokeLinecap="round" />
        <path d="M8 17H13" stroke="#DAE5DE" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function SidebarContent({ onNavigate, onClose, showClose = false }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <NavLink
          to="/"
          onClick={onNavigate}
          className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700"
        >
          <BrandMark />
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight text-ink">Blanket Run</p>
            <p className="text-[11px] font-medium text-ink-muted">Winter Hacks 2026</p>
          </div>
        </NavLink>
        {showClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Primary" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
        <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Operations
        </p>
        {NAVIGATION_ITEMS.map(({ name, to, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700 ${
                isActive
                  ? 'bg-forest-50 text-forest-800'
                  : 'text-ink-secondary hover:bg-muted hover:text-ink'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-forest-800' : 'text-ink-muted group-hover:text-ink-secondary'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{name}</span>
                {isActive && (
                  <span
                    className="ml-auto h-1.5 w-1.5 rounded-full bg-ember-500"
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </NavLink>
        ))}

        {isAdmin && (
          <div className="pt-4">
            <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Administration
            </p>
            <NavLink
              to="/admin"
              onClick={onNavigate}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700 ${
                  isActive
                    ? 'bg-forest-50 text-forest-800'
                    : 'text-ink-secondary hover:bg-muted hover:text-ink'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <ShieldCheck
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-forest-800' : 'text-ink-muted group-hover:text-ink-secondary'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">Admin Console</span>
                  {isActive && (
                    <span
                      className="ml-auto h-1.5 w-1.5 rounded-full bg-ember-500"
                      aria-hidden="true"
                    />
                  )}
                </>
              )}
            </NavLink>
          </div>
        )}
      </nav>

      <div className="border-t border-border p-4">
        <div className="rounded-lg border border-forest-200 bg-forest-50/70 p-3">
          <p className="text-xs font-semibold text-ink">AWS EC2 Deployment</p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
            Hosted on AWS EC2 with MongoDB Atlas. Live GPS tracking is not implemented yet.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ isOpen, onClose }) {
  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-border">
        <SidebarContent />
      </aside>

      {/* Mobile & tablet slide-over drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-ink/35 backdrop-blur-[1px] transition-opacity"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[82vw] flex-col border-r border-border bg-surface shadow-elevated">
            <SidebarContent showClose onClose={onClose} onNavigate={onClose} />
          </aside>
        </div>
      )}
    </>
  );
}
