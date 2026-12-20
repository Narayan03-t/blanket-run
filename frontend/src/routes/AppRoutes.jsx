import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AdminRoute } from '../components/auth/AdminRoute.jsx';
import { ProtectedRoute } from '../components/auth/ProtectedRoute.jsx';
import { Card, LoadingSpinner } from '../components/ui/index.js';
import { AppLayout } from '../layouts/AppLayout.jsx';
import { DashboardPage } from '../pages/DashboardPage.jsx';
import { DonationsPage } from '../pages/DonationsPage.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { RegisterPage } from '../pages/RegisterPage.jsx';

const AdminConsolePage = lazy(() =>
  import('../pages/AdminConsolePage.jsx').then((m) => ({ default: m.AdminConsolePage }))
);
const DeliveriesPage = lazy(() =>
  import('../pages/DeliveriesPage.jsx').then((m) => ({ default: m.DeliveriesPage }))
);
const ShelterRequestsPage = lazy(() =>
  import('../pages/ShelterRequestsPage.jsx').then((m) => ({ default: m.ShelterRequestsPage }))
);
const VolunteerPickupsPage = lazy(() =>
  import('../pages/VolunteerPickupsPage.jsx').then((m) => ({ default: m.VolunteerPickupsPage }))
);

function RouteLoadingFallback() {
  return (
    <Card className="flex items-center justify-center py-12">
      <LoadingSpinner label="Loading page..." />
    </Card>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route
          path="donations"
          element={
            <ProtectedRoute>
              <DonationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="shelter-requests"
          element={
            <ProtectedRoute>
              <Suspense fallback={<RouteLoadingFallback />}>
                <ShelterRequestsPage />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route
          path="volunteer-pickups"
          element={
            <ProtectedRoute>
              <Suspense fallback={<RouteLoadingFallback />}>
                <VolunteerPickupsPage />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route
          path="deliveries"
          element={
            <ProtectedRoute>
              <Suspense fallback={<RouteLoadingFallback />}>
                <DeliveriesPage />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route
          path="admin"
          element={
            <AdminRoute>
              <Suspense fallback={<RouteLoadingFallback />}>
                <AdminConsolePage />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
