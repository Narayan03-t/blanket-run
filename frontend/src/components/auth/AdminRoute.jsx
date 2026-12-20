import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { Button, Card, EmptyState, LoadingSpinner } from '../ui/index.js';

export function AdminRoute({ children }) {
  const { user, isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <Card className="flex items-center justify-center py-12">
        <LoadingSpinner label="Checking your session..." />
      </Card>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user?.role !== 'admin') {
    return (
      <EmptyState
        icon={ShieldAlert}
        badgeLabel="403 Forbidden"
        title="Administrator access required"
        description="Your account does not have permission to access the Admin Console. All administrative endpoints are strictly enforced on the server."
        action={
          <Link to="/">
            <Button variant="primary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Return to Dashboard
            </Button>
          </Link>
        }
      />
    );
  }

  return children;
}
