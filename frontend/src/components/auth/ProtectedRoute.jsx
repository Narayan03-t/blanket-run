import { Navigate, useLocation } from 'react-router-dom';
import { Card, LoadingSpinner } from '../ui/index.js';
import { useAuth } from '../../context/AuthContext.jsx';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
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

  return children;
}
