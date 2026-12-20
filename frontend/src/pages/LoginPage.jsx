import { AlertCircle, LogIn } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button, Card, Input, LoadingSpinner } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';

export function LoginPage() {
  const {
    login,
    isAuthenticated,
    loading: authLoading,
    serviceError,
    sessionMessage,
    clearSessionMessage,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = location.state?.from?.pathname;
  const redirectTo =
    rawFrom && rawFrom !== '/login' && rawFrom !== '/register' ? rawFrom : '/donations';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (authLoading) {
    return (
      <Card className="mx-auto max-w-md py-12 text-center">
        <LoadingSpinner label="Restoring session..." />
      </Card>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setFieldErrors({});
    clearSessionMessage();

    const trimmedEmail = email.trim();
    const nextErrors = {};
    if (!trimmedEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);

    try {
      await login({ email: trimmedEmail, password });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-4 sm:py-8">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
          Account Access
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Sign in</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Sign in to register winter donations and manage your records securely.
        </p>
      </div>

      {serviceError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-ember-100 bg-ember-50/80 px-4 py-3 text-xs text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-ember-600" aria-hidden="true" />
          <p>{serviceError.message}</p>
        </div>
      )}

      {!serviceError && sessionMessage && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-ember-100 bg-ember-50/70 px-4 py-3 text-xs text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-ember-600" aria-hidden="true" />
          <p>{sessionMessage}</p>
        </div>
      )}

      <Card>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-ember-100 bg-ember-50 px-3 py-2.5 text-xs text-ember-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <Input
            id="login-email"
            type="email"
            label="Email address"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: '' }));
              }
            }}
            error={fieldErrors.email}
            required
          />

          <Input
            id="login-password"
            type="password"
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: '' }));
              }
            }}
            error={fieldErrors.password}
            required
          />

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>

        <p className="mt-5 border-t border-border pt-4 text-center text-xs text-ink-secondary">
          New to Blanket Run?{' '}
          <Link to="/register" className="font-medium text-forest-800 hover:underline">
            Create a donor account
          </Link>
        </p>
      </Card>
    </div>
  );
}
