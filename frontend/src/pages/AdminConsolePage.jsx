import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  LoadingSpinner,
  Select,
  Textarea,
} from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../lib/api.js';

const ROLE_OPTIONS = [
  { value: 'donor', label: 'Donor' },
  { value: 'volunteer', label: 'Volunteer' },
  { value: 'shelter_manager', label: 'Shelter Manager' },
  { value: 'admin', label: 'Admin' },
];

const OPS_TABS = [
  { key: 'donations', label: 'Donations' },
  { key: 'requests', label: 'Shelter Requests' },
  { key: 'allocations', label: 'Allocations' },
  { key: 'pickups', label: 'Pickup Jobs' },
  { key: 'deliveries', label: 'Deliveries' },
];

const STATUS_BADGES = {
  pending: 'ember',
  verified: 'forest',
  rejected: 'outline',
  suspended: 'warning',
  active: 'forest',
  available: 'forest',
  reserved: 'ember',
  collected: 'neutral',
  delivered: 'success',
  open: 'forest',
  partially_fulfilled: 'forest',
  fulfilled: 'success',
  in_transit: 'ember',
  arrived: 'forest',
  exception: 'warning',
  cancelled: 'outline',
  pending_approval: 'ember',
  awaiting_pickup: 'neutral',
  accepted: 'ember',
  assigned: 'ember',
  en_route_pickup: 'warning',
  picked_up: 'success',
  completed: 'success',
};

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function StatusBreakdownCard({ title, total, byStatus }) {
  return (
    <Card padding="compact">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{title}</h3>
        <span className="text-xl font-semibold text-ink tabular-nums">{total}</span>
      </div>
      <dl className="mt-3 space-y-1.5 text-xs">
        {Object.entries(byStatus || {}).map(([status, count]) => (
          <div key={status} className="flex items-center justify-between gap-2">
            <dt className="capitalize text-ink-secondary">{status.replace(/_/g, ' ')}</dt>
            <dd className="font-medium text-ink tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function ConfirmDialog({ title, description, confirmLabel, requireReason = false, reasonLabel = 'Reason (optional)', busy, onCancel, onConfirm }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (requireReason && trimmed.length < 3) {
      setError('Please enter a reason (at least 3 characters).');
      return;
    }
    setError('');
    onConfirm(trimmed);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-md shadow-elevated">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <h3 className="text-base font-semibold text-ink">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{description}</p>
          </div>
          <Textarea
            id="admin-confirm-reason"
            label={reasonLabel}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={error}
            required={requireReason}
          />
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? 'Applying...' : confirmLabel}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function AdminConsolePage() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [successMessage, setSuccessMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Overview state
  const [overviewState, setOverviewState] = useState({ loading: true, data: null, error: '' });

  // Users state
  const [usersState, setUsersState] = useState({ loading: false, items: [], pagination: null, error: '' });
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userFilters, setUserFilters] = useState({ search: '', role: '', isActive: '', page: 1 });
  const [roleDrafts, setRoleDrafts] = useState({});

  // Shelters state
  const [sheltersState, setSheltersState] = useState({ loading: false, items: [], pagination: null, error: '' });
  const [shelterStatusFilter, setShelterStatusFilter] = useState('pending');
  const [shelterPage, setShelterPage] = useState(1);

  // Read-only Operations state
  const [opsTab, setOpsTab] = useState('donations');
  const [opsState, setOpsState] = useState({ loading: false, items: [], pagination: null, error: '' });
  const [opsPage, setOpsPage] = useState(1);
  const [opsSearchInput, setOpsSearchInput] = useState('');
  const [opsSearch, setOpsSearch] = useState('');

  // Audit Log state
  const [auditState, setAuditState] = useState({ loading: false, items: [], pagination: null, error: '' });
  const [auditFilters, setAuditFilters] = useState({
    action: '',
    entityType: '',
    actorId: '',
    entityId: '',
    from: '',
    to: '',
    page: 1,
  });

  const loadOverview = useCallback(async () => {
    setOverviewState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const data = await apiRequest('/api/admin/overview');
      setOverviewState({ loading: false, data: data.overview, error: '' });
    } catch (error) {
      setOverviewState({ loading: false, data: null, error: error.message || 'Unavailable.' });
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setUsersState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(userFilters.page));
      params.set('limit', '10');
      if (userFilters.role) params.set('role', userFilters.role);
      if (userFilters.isActive !== '') params.set('isActive', userFilters.isActive);
      if (userFilters.search) params.set('search', userFilters.search);
      const data = await apiRequest(`/api/admin/users?${params.toString()}`);
      setUsersState({
        loading: false,
        items: data.users || [],
        pagination: data.pagination || null,
        error: '',
      });
    } catch (error) {
      setUsersState({ loading: false, items: [], pagination: null, error: error.message });
    }
  }, [userFilters]);

  const loadShelters = useCallback(async () => {
    setSheltersState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(shelterPage));
      params.set('limit', '10');
      if (shelterStatusFilter) params.set('verificationStatus', shelterStatusFilter);
      const data = await apiRequest(`/api/shelters?${params.toString()}`);
      setSheltersState({
        loading: false,
        items: data.shelters || [],
        pagination: data.pagination || null,
        error: '',
      });
    } catch (error) {
      setSheltersState({ loading: false, items: [], pagination: null, error: error.message });
    }
  }, [shelterPage, shelterStatusFilter]);

  const loadOps = useCallback(async () => {
    setOpsState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(opsPage));
      params.set('limit', '10');
      if (opsSearch && ['donations', 'requests'].includes(opsTab)) {
        params.set('search', opsSearch);
      }
      const pathMap = {
        donations: `/api/donations?${params.toString()}`,
        requests: `/api/shelter-requests?${params.toString()}`,
        allocations: `/api/allocations?${params.toString()}`,
        pickups: `/api/pickups?${params.toString()}`,
        deliveries: `/api/deliveries?${params.toString()}`,
      };
      const data = await apiRequest(pathMap[opsTab]);
      const items =
        data.donations || data.requests || data.allocations || data.pickupJobs || data.deliveries || [];
      setOpsState({
        loading: false,
        items,
        pagination: data.pagination || null,
        error: '',
      });
    } catch (error) {
      setOpsState({ loading: false, items: [], pagination: null, error: error.message });
    }
  }, [opsTab, opsPage, opsSearch]);

  const loadAudit = useCallback(async () => {
    setAuditState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(auditFilters.page));
      params.set('limit', '15');
      if (auditFilters.action.trim()) params.set('action', auditFilters.action.trim());
      if (auditFilters.entityType.trim()) params.set('entityType', auditFilters.entityType.trim());
      if (auditFilters.actorId.trim()) params.set('actorId', auditFilters.actorId.trim());
      if (auditFilters.entityId.trim()) params.set('entityId', auditFilters.entityId.trim());
      if (auditFilters.from) params.set('from', auditFilters.from);
      if (auditFilters.to) params.set('to', auditFilters.to);
      const data = await apiRequest(`/api/admin/audit-logs?${params.toString()}`);
      setAuditState({
        loading: false,
        items: data.auditLogs || [],
        pagination: data.pagination || null,
        error: '',
      });
    } catch (error) {
      setAuditState({ loading: false, items: [], pagination: null, error: error.message });
    }
  }, [auditFilters]);

  useEffect(() => {
    if (activeTab === 'overview') loadOverview();
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'shelters') loadShelters();
    if (activeTab === 'operations') loadOps();
    if (activeTab === 'audit') loadAudit();
  }, [activeTab, loadOverview, loadUsers, loadShelters, loadOps, loadAudit]);

  async function runConfirmedAction(reason) {
    if (!confirmState) return;
    setActionError('');
    setSuccessMessage('');
    setConfirmBusy(true);
    try {
      await confirmState.execute(reason);
      setConfirmState(null);
    } catch (error) {
      setActionError(error.message || 'Action failed.');
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  function refreshCurrentTab() {
    setActionError('');
    if (activeTab === 'overview') loadOverview();
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'shelters') loadShelters();
    if (activeTab === 'operations') loadOps();
    if (activeTab === 'audit') loadAudit();
  }

  const ov = overviewState.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Administration
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Admin Console</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Real database-backed operational oversight, user management, shelter verification, and
            append-only audit logs.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={refreshCurrentTab}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {/* Navigation tabs */}
      <div role="tablist" aria-label="Admin sections" className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: 'overview', label: 'Overview', icon: Activity },
          { id: 'users', label: 'Users', icon: Users },
          { id: 'shelters', label: 'Shelter Review', icon: ShieldCheck },
          { id: 'operations', label: 'Operations', icon: Building2 },
          { id: 'audit', label: 'Audit Log', icon: ClipboardList },
        ].map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            role="tab"
            aria-selected={activeTab === id}
            size="sm"
            variant={activeTab === id ? 'primary' : 'secondary'}
            onClick={() => {
              setActiveTab(id);
              setActionError('');
              setSuccessMessage('');
            }}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </Button>
        ))}
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-xs text-forest-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-ember-100 bg-ember-50 px-4 py-3 text-xs text-ember-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {overviewState.loading ? (
            <Card className="flex justify-center py-12">
              <LoadingSpinner label="Loading operational aggregates..." />
            </Card>
          ) : overviewState.error ? (
            <Card className="border-ember-100 bg-ember-50/70">
              <p className="text-sm font-semibold text-ember-700">Overview unavailable</p>
              <p className="mt-1 text-xs text-ink-secondary">{overviewState.error}</p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={loadOverview}>
                Retry
              </Button>
            </Card>
          ) : ov ? (
            <>
              <p className="text-xs text-ink-muted tabular-nums">
                All-time record counts as of {formatDateTime(ov.generatedAt)}
              </p>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                <StatusBreakdownCard
                  title={`Users (${ov.users.active} active)`}
                  total={ov.users.total}
                  byStatus={ov.users.byRole}
                />
                <StatusBreakdownCard
                  title="Shelters"
                  total={ov.shelters.total}
                  byStatus={ov.shelters.byVerificationStatus}
                />
                <StatusBreakdownCard
                  title="Donations"
                  total={ov.donations.total}
                  byStatus={ov.donations.byStatus}
                />
                <StatusBreakdownCard
                  title="Shelter Requests"
                  total={ov.shelterRequests.total}
                  byStatus={ov.shelterRequests.byStatus}
                />
                <StatusBreakdownCard
                  title="Allocations"
                  total={ov.allocations.total}
                  byStatus={ov.allocations.byStatus}
                />
                <StatusBreakdownCard
                  title="Pickup Jobs"
                  total={ov.pickupJobs.total}
                  byStatus={ov.pickupJobs.byStatus}
                />
                <StatusBreakdownCard
                  title="Deliveries"
                  total={ov.deliveries.total}
                  byStatus={ov.deliveries.byStatus}
                />
              </div>

              <Card padding="none">
                <div className="border-b border-border px-5 py-4">
                  <CardHeader
                    title="Recent Audit Events"
                    description="Latest 10 append-only privileged events."
                    action={
                      <Button size="sm" variant="secondary" onClick={() => setActiveTab('audit')}>
                        Open Audit Log
                      </Button>
                    }
                  />
                </div>
                {ov.recentAudit.length === 0 ? (
                  <p className="p-6 text-center text-xs text-ink-muted">No audit events recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="px-5 py-2.5">Action</th>
                          <th className="px-4 py-2.5">Actor</th>
                          <th className="px-4 py-2.5">Entity</th>
                          <th className="px-5 py-2.5 text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {ov.recentAudit.map((entry) => (
                          <tr key={entry.id}>
                            <td className="px-5 py-2.5 font-medium text-ink">{entry.action}</td>
                            <td className="px-4 py-2.5 text-ink-secondary">
                              {entry.actorName} ({entry.actorRole})
                            </td>
                            <td className="px-4 py-2.5 text-ink-muted">{entry.entityType}</td>
                            <td className="px-5 py-2.5 text-right text-ink-muted tabular-nums">
                              {formatDateTime(entry.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          ) : null}
        </div>
      )}

      {/* USERS TAB */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <Card padding="compact">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setUserFilters((p) => ({ ...p, search: userSearchInput.trim(), page: 1 }));
              }}
              className="grid gap-3 md:grid-cols-4 md:items-end"
            >
              <Input
                id="admin-user-search"
                label="Search users"
                placeholder="Name or email..."
                value={userSearchInput}
                onChange={(e) => setUserSearchInput(e.target.value)}
                className="md:col-span-2"
              />
              <Select
                id="admin-user-role-filter"
                label="Role"
                value={userFilters.role}
                onChange={(e) => setUserFilters((p) => ({ ...p, role: e.target.value, page: 1 }))}
                options={[{ value: '', label: 'All roles' }, ...ROLE_OPTIONS]}
              />
              <Select
                id="admin-user-active-filter"
                label="Account status"
                value={userFilters.isActive}
                onChange={(e) =>
                  setUserFilters((p) => ({ ...p, isActive: e.target.value, page: 1 }))
                }
                options={[
                  { value: '', label: 'All accounts' },
                  { value: 'true', label: 'Active' },
                  { value: 'false', label: 'Inactive' },
                ]}
              />
              <div className="flex justify-end md:col-span-4">
                <Button type="submit" size="sm" variant="secondary">
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply
                </Button>
              </div>
            </form>
          </Card>

          {usersState.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label="Loading users..." />
            </Card>
          ) : usersState.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {usersState.error}
            </Card>
          ) : usersState.items.length === 0 ? (
            <EmptyState
              icon={Users}
              badgeLabel="0 users"
              title="No users match your filters"
              description="Try adjusting your search or role filters."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-5 py-3 text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {usersState.items.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      const draftRole = roleDrafts[u.id] ?? u.role;
                      return (
                        <tr key={u.id}>
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-ink">{u.name}</p>
                            <p className="text-xs text-ink-muted">{u.email}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <Badge variant={u.role === 'admin' ? 'ember' : 'forest'}>{u.role}</Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <Badge variant={u.isActive ? 'success' : 'outline'} dot>
                              {u.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-muted tabular-nums">
                            {formatDateTime(u.createdAt)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <select
                                aria-label={`Role for ${u.name}`}
                                value={draftRole}
                                disabled={isSelf}
                                onChange={(e) =>
                                  setRoleDrafts((p) => ({ ...p, [u.id]: e.target.value }))
                                }
                                className="h-8 rounded-lg border border-border-strong bg-surface px-2 text-xs disabled:opacity-50"
                              >
                                {ROLE_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={isSelf || draftRole === u.role}
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Confirm role change',
                                    description: `Change ${u.name} (${u.email}) from "${u.role}" to "${draftRole}"? All existing sessions for this user will be revoked.`,
                                    confirmLabel: 'Change Role',
                                    requireReason: false,
                                    execute: async (reason) => {
                                      await apiRequest(`/api/admin/users/${u.id}/role`, {
                                        method: 'PATCH',
                                        body: { role: draftRole, reason },
                                      });
                                      setSuccessMessage(`Updated role for ${u.name} to "${draftRole}".`);
                                      await loadUsers();
                                    },
                                  })
                                }
                              >
                                Apply
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSelf}
                                onClick={() =>
                                  setConfirmState({
                                    title: u.isActive ? 'Deactivate account' : 'Reactivate account',
                                    description: u.isActive
                                      ? `Deactivate ${u.name}? Active sessions will be revoked immediately. Historical records are preserved.`
                                      : `Reactivate ${u.name}?`,
                                    confirmLabel: u.isActive ? 'Deactivate' : 'Reactivate',
                                    requireReason: u.isActive,
                                    reasonLabel: u.isActive ? 'Reason for deactivation *' : 'Reason (optional)',
                                    execute: async (reason) => {
                                      await apiRequest(`/api/admin/users/${u.id}/status`, {
                                        method: 'PATCH',
                                        body: { isActive: !u.isActive, reason },
                                      });
                                      setSuccessMessage(
                                        `${u.name} is now ${!u.isActive ? 'active' : 'inactive'}.`
                                      );
                                      await loadUsers();
                                    },
                                  })
                                }
                              >
                                {u.isActive ? 'Deactivate' : 'Reactivate'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {usersState.pagination && usersState.pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-ink-muted">
                  <span>
                    Page {usersState.pagination.page} of {usersState.pagination.totalPages} ({usersState.pagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={!usersState.pagination.hasPrevPage} onClick={() => setUserFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}>
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Prev
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!usersState.pagination.hasNextPage} onClick={() => setUserFilters((p) => ({ ...p, page: p.page + 1 }))}>
                      Next
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* SHELTER REVIEW TAB */}
      {activeTab === 'shelters' && (
        <div className="space-y-4">
          <Card padding="compact">
            <Select
              id="admin-review-shelter-filter"
              label="Verification queue filter"
              value={shelterStatusFilter}
              onChange={(e) => {
                setShelterStatusFilter(e.target.value);
                setShelterPage(1);
              }}
              options={[
                { value: 'pending', label: 'Pending Review' },
                { value: '', label: 'All Statuses' },
                { value: 'verified', label: 'Verified' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'suspended', label: 'Suspended' },
              ]}
              className="w-full sm:max-w-xs"
            />
          </Card>

          {sheltersState.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label="Loading shelter review queue..." />
            </Card>
          ) : sheltersState.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {sheltersState.error}
            </Card>
          ) : sheltersState.items.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              badgeLabel="0 shelters"
              title="No shelters in this queue"
              description="Submitted shelter profiles matching the selected status will appear here."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Shelter</th>
                      <th className="px-4 py-3">Address &amp; Contact</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sheltersState.items.map((s) => (
                      <tr key={s.id} className="align-top">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-ink">{s.name}</p>
                          <p className="text-xs text-ink-muted">
                            Reg: {s.registrationCode || '—'} · Capacity: {s.capacity ?? '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-ink-secondary">
                          <p>{s.address}</p>
                          <p className="text-ink-muted">
                            {s.contactEmail || '—'} · {s.contactPhone || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant={STATUS_BADGES[s.verificationStatus] || 'neutral'} dot>
                            {s.verificationStatus}
                          </Badge>
                          {s.verificationNotes && (
                            <p className="mt-1 max-w-xs text-[11px] text-ink-muted">{s.verificationNotes}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right">
                          <div className="inline-flex gap-1.5">
                            {s.verificationStatus !== 'verified' && (
                              <Button
                                size="sm"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Verify shelter',
                                    description: `Approve and verify "${s.name}" so it can submit winter supply requests?`,
                                    confirmLabel: 'Verify Shelter',
                                    requireReason: false,
                                    reasonLabel: 'Verification note (optional)',
                                    execute: async (note) => {
                                      await apiRequest(`/api/shelters/${s.id}/verification`, {
                                        method: 'PATCH',
                                        body: { verificationStatus: 'verified', verificationNotes: note },
                                      });
                                      setSuccessMessage(`Verified "${s.name}".`);
                                      await loadShelters();
                                    },
                                  })
                                }
                              >
                                Verify
                              </Button>
                            )}
                            {s.verificationStatus !== 'rejected' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Reject shelter',
                                    description: `Reject verification for "${s.name}". A clear reason is required.`,
                                    confirmLabel: 'Reject Shelter',
                                    requireReason: true,
                                    reasonLabel: 'Rejection reason *',
                                    execute: async (note) => {
                                      await apiRequest(`/api/shelters/${s.id}/verification`, {
                                        method: 'PATCH',
                                        body: { verificationStatus: 'rejected', verificationNotes: note },
                                      });
                                      setSuccessMessage(`Rejected "${s.name}".`);
                                      await loadShelters();
                                    },
                                  })
                                }
                              >
                                Reject
                              </Button>
                            )}
                            {s.verificationStatus === 'verified' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Suspend shelter',
                                    description: `Suspend "${s.name}"? It will no longer be able to submit new supply requests.`,
                                    confirmLabel: 'Suspend',
                                    requireReason: false,
                                    reasonLabel: 'Suspension note (optional)',
                                    execute: async (note) => {
                                      await apiRequest(`/api/shelters/${s.id}/verification`, {
                                        method: 'PATCH',
                                        body: { verificationStatus: 'suspended', verificationNotes: note },
                                      });
                                      setSuccessMessage(`Suspended "${s.name}".`);
                                      await loadShelters();
                                    },
                                  })
                                }
                              >
                                Suspend
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* READ-ONLY OPERATIONS TAB */}
      {activeTab === 'operations' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {OPS_TABS.map((t) => (
              <Button
                key={t.key}
                size="sm"
                variant={opsTab === t.key ? 'primary' : 'secondary'}
                onClick={() => {
                  setOpsTab(t.key);
                  setOpsPage(1);
                  setOpsSearch('');
                  setOpsSearchInput('');
                }}
              >
                {t.label}
              </Button>
            ))}
          </div>

          {['donations', 'requests'].includes(opsTab) && (
            <Card padding="compact">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setOpsSearch(opsSearchInput.trim());
                  setOpsPage(1);
                }}
                className="flex flex-wrap items-end gap-2"
              >
                <Input
                  id="admin-ops-search"
                  label="Search"
                  placeholder={opsTab === 'donations' ? 'Donor name or notes...' : 'Shelter name or notes...'}
                  value={opsSearchInput}
                  onChange={(e) => setOpsSearchInput(e.target.value)}
                  className="w-full sm:max-w-xs"
                />
                <Button type="submit" size="sm" variant="secondary">
                  Apply
                </Button>
              </form>
            </Card>
          )}

          {opsState.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label={`Loading ${opsTab}...`} />
            </Card>
          ) : opsState.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {opsState.error}
            </Card>
          ) : opsState.items.length === 0 ? (
            <EmptyState
              icon={Building2}
              badgeLabel="0 records"
              title={`No ${opsTab} recorded`}
              description="Operational records are shown read-only without exposing precise donor addresses or coordinates."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Record</th>
                      <th className="px-4 py-3">Quantities</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {opsState.items.map((item) => {
                      const title =
                        opsTab === 'donations'
                          ? `${item.donorName} · ${item.category}`
                          : opsTab === 'requests'
                            ? `${item.shelter?.name || 'Shelter'} · ${item.category}`
                            : opsTab === 'allocations'
                              ? `${item.donation?.donorName || 'Donation'} → ${item.shelter?.name || 'Shelter'}`
                              : opsTab === 'pickups'
                                ? `${item.pickupZone} → ${item.shelter?.name || 'Shelter'}`
                                : `${item.shelter?.name || 'Shelter'} · ${item.donation?.category || ''}`;
                      const qtyText =
                        opsTab === 'donations'
                          ? `${item.remainingQuantity}/${item.quantity} remaining (${item.allocatedQuantity} alloc)`
                          : opsTab === 'requests'
                            ? `${item.quantityDelivered}/${item.quantityRequested} delivered (${item.quantityAllocated} alloc)`
                            : opsTab === 'allocations'
                              ? `${item.quantity} ${item.category}`
                              : opsTab === 'pickups'
                                ? `${item.allocation?.quantity ?? '—'} items`
                                : `${item.deliveredQuantity}/${item.expectedQuantity} delivered`;

                      return (
                        <tr key={item.id}>
                          <td className="px-5 py-3 font-medium text-ink">{title}</td>
                          <td className="px-4 py-3 text-ink-secondary tabular-nums">{qtyText}</td>
                          <td className="px-4 py-3">
                            <Badge variant={STATUS_BADGES[item.status] || 'neutral'} dot>
                              {item.status.replace(/_/g, ' ')}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-right text-ink-muted tabular-nums">
                            {formatDateTime(item.updatedAt || item.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {opsState.pagination && opsState.pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-ink-muted">
                  <span>
                    Page {opsState.pagination.page} of {opsState.pagination.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={!opsState.pagination.hasPrevPage} onClick={() => setOpsPage((p) => Math.max(1, p - 1))}>
                      Prev
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!opsState.pagination.hasNextPage} onClick={() => setOpsPage((p) => p + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* READ-ONLY AUDIT LOG TAB */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <Card padding="compact">
            <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
              <Input
                id="audit-action"
                label="Action"
                placeholder="e.g. shelter.verified"
                value={auditFilters.action}
                onChange={(e) => setAuditFilters((p) => ({ ...p, action: e.target.value, page: 1 }))}
              />
              <Input
                id="audit-entity-type"
                label="Entity type"
                placeholder="User, Shelter..."
                value={auditFilters.entityType}
                onChange={(e) =>
                  setAuditFilters((p) => ({ ...p, entityType: e.target.value, page: 1 }))
                }
              />
              <Input
                id="audit-actor-id"
                label="Actor ID"
                placeholder="ObjectId"
                value={auditFilters.actorId}
                onChange={(e) =>
                  setAuditFilters((p) => ({ ...p, actorId: e.target.value, page: 1 }))
                }
              />
              <Input
                id="audit-entity-id"
                label="Target ID"
                placeholder="ObjectId"
                value={auditFilters.entityId}
                onChange={(e) =>
                  setAuditFilters((p) => ({ ...p, entityId: e.target.value, page: 1 }))
                }
              />
              <Input
                id="audit-from"
                type="date"
                label="From date"
                value={auditFilters.from}
                onChange={(e) => setAuditFilters((p) => ({ ...p, from: e.target.value, page: 1 }))}
              />
              <Input
                id="audit-to"
                type="date"
                label="To date"
                value={auditFilters.to}
                onChange={(e) => setAuditFilters((p) => ({ ...p, to: e.target.value, page: 1 }))}
              />
            </div>
          </Card>

          {auditState.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label="Loading audit log..." />
            </Card>
          ) : auditState.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {auditState.error}
            </Card>
          ) : auditState.items.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              badgeLabel="0 events"
              title="No audit events match your filters"
              description="Audit records are strictly read-only and append-only."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Timestamp</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-5 py-3">Metadata</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {auditState.items.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="whitespace-nowrap px-5 py-3 text-ink-muted tabular-nums">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                          {log.action}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">
                          {log.actorName} ({log.actorRole})
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                          {log.entityType}
                        </td>
                        <td className="px-5 py-3 font-mono text-[11px] text-ink-muted">
                          {JSON.stringify(log.metadata)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {auditState.pagination && auditState.pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-ink-muted">
                  <span>
                    Page {auditState.pagination.page} of {auditState.pagination.totalPages} ({auditState.pagination.total} events)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={!auditState.pagination.hasPrevPage} onClick={() => setAuditFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}>
                      Prev
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!auditState.pagination.hasNextPage} onClick={() => setAuditFilters((p) => ({ ...p, page: p.page + 1 }))}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          requireReason={confirmState.requireReason}
          reasonLabel={confirmState.reasonLabel}
          busy={confirmBusy}
          onCancel={() => setConfirmState(null)}
          onConfirm={runConfirmedAction}
        />
      )}
    </div>
  );
}
