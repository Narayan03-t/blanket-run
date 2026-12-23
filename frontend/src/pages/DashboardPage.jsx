import {
  Activity,
  ArrowRight,
  Building2,
  Cloud,
  Database,
  Navigation,
  Package,
  RefreshCw,
  Route,
  Server,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  LoadingSpinner,
} from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../lib/api.js';

const WORKFLOW_MODULES = [
  {
    name: 'Donations',
    description:
      'Authenticated registration, inventory tracking, filtering, pagination, and cancellation rules.',
    status: 'Implemented',
    badgeVariant: 'forest',
    to: '/donations',
  },
  {
    name: 'Shelter Requests',
    description:
      'Shelter profile verification, item-specific supply needs, urgency, and admin approvals.',
    status: 'Implemented',
    badgeVariant: 'forest',
    to: '/shelter-requests',
  },
  {
    name: 'Volunteer Pickups',
    description:
      'Inventory allocations, volunteer verification, atomic pickup claiming, and dispatch tracking.',
    status: 'Implemented',
    badgeVariant: 'forest',
    to: '/volunteer-pickups',
  },
  {
    name: 'Deliveries',
    description:
      'Verified collection-to-shelter handoffs, partial fulfillment, confirmation, and exception handling.',
    status: 'Implemented',
    badgeVariant: 'forest',
    to: '/deliveries',
  },
];

function getDbBadge(healthData) {
  if (!healthData?.database) {
    return { variant: 'neutral', label: 'Unknown' };
  }
  switch (healthData.database.status) {
    case 'connected':
      return { variant: 'success', label: 'Connected' };
    case 'not_configured':
      return { variant: 'neutral', label: 'Not configured' };
    case 'connection_failed':
      return { variant: 'warning', label: 'Connection failed' };
    default:
      return { variant: 'neutral', label: healthData.database.status };
  }
}

export function DashboardPage() {
  const { isAuthenticated } = useAuth();

  const [health, setHealth] = useState({ loading: true, data: null, error: null });
  const [summary, setSummary] = useState({ loading: false, data: null, error: null });

  const checkHealth = useCallback(async () => {
    setHealth((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await apiRequest('/api/health');
      setHealth({ loading: false, data, error: null });
    } catch (error) {
      setHealth({
        loading: false,
        data: null,
        error: error.message || 'Unable to reach backend health endpoint.',
      });
    }
  }, []);

  const loadSummary = useCallback(async () => {
    if (!isAuthenticated) {
      setSummary({ loading: false, data: null, error: null });
      return;
    }

    setSummary({ loading: true, data: null, error: null });
    try {
      const data = await apiRequest('/api/dashboard/summary');
      setSummary({ loading: false, data: data.dashboard, error: null });
    } catch (error) {
      setSummary({ loading: false, data: null, error: error.message || 'Unavailable' });
    }
  }, [isAuthenticated]);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const dbBadge = getDbBadge(health.data);
  const apiHealthy = !health.loading && !health.error && health.data?.status === 'ok';
  const dbConnected = apiHealthy && health.data?.database?.status === 'connected';
  const d = summary.data;

  const formatMetric = (value) => {
    if (!isAuthenticated) return 'Sign in';
    if (summary.loading) return '...';
    if (summary.error || value === undefined || value === null) return 'Unavailable';
    return String(value);
  };

  const liveBadge =
    isAuthenticated && !summary.error && d
      ? { variant: 'forest', label: 'Live' }
      : { variant: 'outline', label: 'Unavailable' };

  const metricCards = [
    {
      id: 'donations',
      label: 'Donation Inventory (Items)',
      value: formatMetric(d ? d.donations.remainingQuantity : null),
      subtext:
        d && !summary.error
          ? `${d.donations.allocatedQuantity} allocated · ${d.donations.totalQuantity} total (${d.donations.recordCount} record(s))`
          : !isAuthenticated
            ? 'Sign in to view live records'
            : 'Database unavailable',
      badge: liveBadge,
      icon: Package,
      to: '/donations',
    },
    {
      id: 'requests',
      label: 'Open Shelter Requests',
      value: formatMetric(d ? d.shelterRequests.openCount : null),
      subtext:
        d && !summary.error
          ? `${d.shelterRequests.outstandingQuantity} items outstanding · ${d.shelterRequests.pendingApprovalCount} pending`
          : !isAuthenticated
            ? 'Sign in to view live records'
            : 'Database unavailable',
      badge: liveBadge,
      icon: Building2,
      to: '/shelter-requests',
    },
    {
      id: 'pickups',
      label: 'Pickup Jobs (Open / Active)',
      value: !isAuthenticated
        ? 'Sign in'
        : d && d.pickupJobs === null
          ? 'Restricted'
          : formatMetric(d?.pickupJobs ? `${d.pickupJobs.openCount} / ${d.pickupJobs.activeCount}` : null),
      subtext:
        d && d.pickupJobs === null
          ? 'Restricted to volunteers, shelters & admins'
          : d?.pickupJobs
            ? `${d.pickupJobs.pickedUpCount} picked up`
            : !isAuthenticated
              ? 'Sign in to view live records'
              : 'Database unavailable',
      badge:
        d && d.pickupJobs === null
          ? { variant: 'outline', label: 'Role scoped' }
          : liveBadge,
      isTextValue: Boolean(d && d.pickupJobs === null),
      icon: Route,
      to: '/volunteer-pickups',
    },
    {
      id: 'deliveries',
      label: 'Delivered Items',
      value: formatMetric(d ? d.deliveries.deliveredItemQuantity : null),
      subtext:
        d && !summary.error
          ? `${d.deliveries.deliveredCount} delivered · ${d.deliveries.inTransitCount} in transit · ${d.deliveries.exceptionCount} exception(s)`
          : !isAuthenticated
            ? 'Sign in to view live records'
            : 'Database unavailable',
      badge: liveBadge,
      icon: Truck,
      to: '/deliveries',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Operations Overview
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Blanket Run Dashboard
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
            Real MongoDB-derived winter donation, shelter demand, pickup, and delivery metrics.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant={
              isAuthenticated && d && !summary.error
                ? 'forest'
                : dbConnected
                  ? 'success'
                  : health.loading
                    ? 'outline'
                    : 'warning'
            }
            dot
          >
            {isAuthenticated && d && !summary.error
              ? 'Live metrics'
              : dbConnected
                ? 'AWS EC2 Connected'
                : health.loading
                  ? 'Checking status'
                  : 'Status unavailable'}
          </Badge>
        </div>
      </div>

      <div
        className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm text-ink ${
          dbConnected
            ? 'border-forest-200 bg-forest-50/70'
            : health.loading
              ? 'border-border bg-canvas/70'
              : 'border-ember-100 bg-ember-50/70'
        }`}
      >
        <Cloud
          className={`mt-0.5 h-4 w-4 shrink-0 ${
            dbConnected
              ? 'text-forest-700'
              : health.loading
                ? 'text-ink-muted'
                : 'text-ember-600'
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-ink">
              {dbConnected
                ? 'AWS Deployment Active'
                : health.loading
                  ? 'Checking Deployment Status'
                  : 'AWS Deployment Status Unavailable'}
            </p>
            {d && (
              <Badge variant="outline">
                Scope: {d.scope.replace('_', ' ')}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
            {dbConnected
              ? 'Blanket Run is running on AWS EC2 with a connected MongoDB Atlas database. Operational metrics depend on successful signed-in dashboard requests.'
              : health.loading
                ? 'Verifying live backend API and MongoDB Atlas connectivity via /api/health.'
                : health.error
                  ? 'The backend API could not be reached right now. Metrics and database status will update once connectivity resumes.'
                  : 'The backend API responded, but MongoDB Atlas is not currently connected. Check System Readiness for details.'}
          </p>
        </div>
      </div>

      <section aria-label="Operational metrics">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {metricCards.map(({ id, label, value, subtext, badge, isTextValue, icon: Icon, to }) => (
            <Card key={id} padding="compact" className="flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-forest-100 bg-forest-50 text-forest-800">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </div>
              <div className="mt-4">
                <p className="text-xs font-medium text-ink-secondary">{label}</p>
                <p
                  className={`mt-1 font-semibold tracking-tight text-ink ${
                    isTextValue ? 'text-lg leading-8' : 'text-2xl tabular-nums'
                  }`}
                >
                  {value}
                </p>
                <p className="mt-1 text-xs text-ink-muted">{subtext}</p>
              </div>
              <div className="mt-4 border-t border-border pt-3">
                <Link
                  to={to}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-forest-800 hover:text-forest-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700"
                >
                  <span>Open module</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card padding="none" className="lg:col-span-2">
          <div className="border-b border-border px-5 py-4 sm:px-6">
            <CardHeader
              title="Coordination Modules"
              description="Current implementation status across Blanket Run workflows."
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="px-5 py-3 sm:px-6">Module</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right sm:px-6">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {WORKFLOW_MODULES.map((module) => (
                  <tr key={module.name} className="transition-colors hover:bg-canvas/40">
                    <td className="whitespace-nowrap px-5 py-3.5 font-medium text-ink sm:px-6">
                      {module.name}
                    </td>
                    <td className="px-4 py-3.5 text-xs leading-relaxed text-ink-secondary">
                      {module.description}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <Badge variant={module.badgeVariant}>{module.status}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right sm:px-6">
                      <Link
                        to={module.to}
                        className="inline-flex items-center gap-1 text-xs font-medium text-forest-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700"
                      >
                        Open
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="flex flex-col justify-between">
          <div>
            <CardHeader
              title="System Readiness"
              description="Live check against GET /api/health."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    checkHealth();
                    loadSummary();
                  }}
                  disabled={health.loading}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${health.loading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Refresh
                </Button>
              }
            />

            <div className="mt-5 space-y-3">
              {health.loading ? (
                <div className="flex items-center justify-center rounded-lg border border-border bg-canvas/60 py-8">
                  <LoadingSpinner label="Checking API health..." size="sm" />
                </div>
              ) : health.error ? (
                <div className="rounded-lg border border-ember-100 bg-ember-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                      <Server className="h-4 w-4 text-ember-600" aria-hidden="true" />
                      Backend API
                    </span>
                    <Badge variant="warning" dot>
                      Unreachable
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{health.error}</p>
                </div>
              ) : (
                <>
                  <div className="rounded-lg border border-border bg-canvas/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                        <Server className="h-4 w-4 text-forest-700" aria-hidden="true" />
                        Backend API
                      </span>
                      <Badge variant="success" dot>
                        {health.data?.status === 'ok' ? 'Healthy' : 'Degraded'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] text-ink-muted tabular-nums">
                      Service: {health.data?.service} · Uptime: {health.data?.uptimeSeconds ?? 0}s
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-canvas/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                        <Database className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
                        MongoDB Atlas
                      </span>
                      <Badge variant={dbBadge.variant} dot>
                        {dbBadge.label}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
                      {health.data?.database?.message}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-canvas/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                        <Activity className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
                        Maps &amp; Routing
                      </span>
                      <Badge
                        variant={health.data?.routing?.configured ? 'outline' : 'neutral'}
                        dot
                      >
                        {health.data?.routing?.configured
                          ? 'Configured'
                          : 'Not configured'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
                      {health.data?.routing?.configured
                        ? 'OpenRouteService key is reported as configured by the backend. Live route generation is not verified automatically and requires valid pickup and shelter coordinates.'
                        : 'Leaflet + OSM map available on Deliveries. External driving directions are not configured yet.'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-canvas/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                        <Navigation className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
                        Live GPS Tracking
                      </span>
                      <Badge variant="neutral">Coming soon</Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
                      Real-time background GPS tracking is not implemented yet.
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          <p className="mt-5 border-t border-border pt-3 text-[11px] text-ink-muted">
            Health endpoint operates independently of MongoDB configuration.
          </p>
        </Card>
      </div>
    </div>
  );
}
