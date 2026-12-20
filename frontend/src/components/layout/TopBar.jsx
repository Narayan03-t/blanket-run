import { LogIn, LogOut, Menu, User } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { NAVIGATION_ITEMS } from '../../routes/navigation.js';
import { Badge, Button } from '../ui/index.js';

const ROLE_LABELS = {
  donor: 'Donor',
  volunteer: 'Volunteer',
  shelter_manager: 'Shelter Manager',
  admin: 'Admin',
};

export function TopBar({ onMenuClick }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, loading, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const currentNav =
    NAVIGATION_ITEMS.find((item) =>
      item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)
    ) || null;

  const pageTitle =
    currentNav?.name ||
    (pathname === '/admin'
      ? 'Admin Console'
      : pathname === '/login'
        ? 'Sign in'
        : pathname === '/register'
          ? 'Create account'
          : 'Workspace');

  const pageDescription =
    currentNav?.description ||
    (pathname === '/admin'
      ? 'System oversight, user roles, shelter review, and audit logs'
      : pathname === '/login'
        ? 'Access your Blanket Run account'
        : pathname === '/register'
          ? 'Register a new donor account'
          : '');

  async function handleLogout() {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-ink-secondary hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700 lg:hidden"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-ink lg:hidden">Blanket Run</span>
            <span className="text-border-strong lg:hidden" aria-hidden="true">
              /
            </span>
            <h1 className="truncate text-sm font-semibold text-ink">{pageTitle}</h1>
          </div>
          {pageDescription && (
            <p className="hidden truncate text-xs text-ink-muted sm:block">{pageDescription}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
        {loading ? (
          <Badge variant="outline">Checking session</Badge>
        ) : isAuthenticated && user ? (
          <>
            <Badge variant="forest" dot className="hidden sm:inline-flex">
              {ROLE_LABELS[user.role] || user.role}
            </Badge>

            <div className="flex items-center gap-2.5 rounded-full border border-border bg-canvas py-1 pl-1 pr-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-forest-50 text-forest-800">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <div className="hidden text-left leading-tight sm:block">
                <p className="max-w-[140px] truncate text-xs font-medium text-ink">{user.name}</p>
                <p className="max-w-[140px] truncate text-[10px] text-ink-muted">{user.email}</p>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleLogout}
              disabled={signingOut}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{signingOut ? 'Signing out...' : 'Sign out'}</span>
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <Link to="/login">
              <Button variant="secondary" size="sm">
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </Button>
            </Link>
            <Link to="/register" className="hidden sm:inline-flex">
              <Button variant="primary" size="sm">
                Create account
              </Button>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
