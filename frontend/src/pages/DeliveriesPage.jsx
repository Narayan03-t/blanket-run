import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DeliveryMap } from '../components/map/DeliveryMap.jsx';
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

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'awaiting_pickup', label: 'Awaiting Pickup' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'arrived', label: 'Arrived' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'exception', label: 'Exception' },
  { value: 'cancelled', label: 'Cancelled' },
];

const EXCEPTION_REASON_OPTIONS = [
  { value: 'recipient_unavailable', label: 'Recipient unavailable' },
  { value: 'damaged_items', label: 'Damaged items' },
  { value: 'failed_handoff', label: 'Failed handoff' },
  { value: 'shelter_closed', label: 'Shelter closed' },
  { value: 'quantity_shortage', label: 'Quantity shortage' },
  { value: 'other', label: 'Other' },
];

const STATUS_BADGES = {
  awaiting_pickup: 'neutral',
  in_transit: 'ember',
  arrived: 'forest',
  delivered: 'success',
  exception: 'warning',
  cancelled: 'outline',
};

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DeliveriesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isVolunteer = user?.role === 'volunteer';
  const isManager = user?.role === 'shelter_manager';
  const isDonor = user?.role === 'donor';

  const [state, setState] = useState({
    loading: true,
    items: [],
    pagination: null,
    error: '',
    errorCode: '',
  });
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [actionError, setActionError] = useState('');

  // Admin create / assign / reconcile state
  const [eligibleAllocations, setEligibleAllocations] = useState([]);
  const [verifiedVolunteers, setVerifiedVolunteers] = useState([]);
  const [newAllocationId, setNewAllocationId] = useState('');
  const [assignVolId, setAssignVolId] = useState('');
  const [reconciliation, setReconciliation] = useState(null);

  // Confirm handoff & exception inputs
  const [confirmForm, setConfirmForm] = useState({
    deliveredQuantity: '',
    recipientName: '',
    confirmationNote: '',
  });
  const [exceptionForm, setExceptionForm] = useState({
    reason: 'recipient_unavailable',
    notes: '',
  });

  // Map navigation & ORS route state (no live GPS / no fake routes)
  const [navState, setNavState] = useState({ loading: false, data: null, error: '' });
  const [routeState, setRouteState] = useState({
    loading: false,
    data: null,
    error: '',
    code: '',
  });

  const loadDeliveries = useCallback(async () => {
    setState((p) => ({ ...p, loading: true, error: '', errorCode: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '10');
      if (statusFilter) params.set('status', statusFilter);

      const data = await apiRequest(`/api/deliveries?${params.toString()}`);
      setState({
        loading: false,
        items: data.deliveries || [],
        pagination: data.pagination || null,
        error: '',
        errorCode: '',
      });
    } catch (error) {
      setState({
        loading: false,
        items: [],
        pagination: null,
        error: error.message || 'Unable to load deliveries.',
        errorCode: error.code || '',
      });
    }
  }, [page, statusFilter]);

  const loadAdminOptions = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [allocRes, volRes] = await Promise.all([
        apiRequest('/api/allocations?limit=50'),
        apiRequest('/api/volunteers?verificationStatus=verified'),
      ]);
      const allocs = (allocRes.allocations || []).filter((a) =>
        ['active', 'in_transit'].includes(a.status)
      );
      setEligibleAllocations(allocs);
      setVerifiedVolunteers(volRes.volunteers || []);
    } catch {
      // Errors surfaced via main load
    }
  }, [isAdmin]);

  useEffect(() => {
    loadDeliveries();
    loadAdminOptions();
  }, [loadDeliveries, loadAdminOptions]);

  const selectedDelivery = state.items.find((d) => d.id === selectedId) || null;

  useEffect(() => {
    if (selectedDelivery) {
      setConfirmForm({
        deliveredQuantity: String(selectedDelivery.expectedQuantity),
        recipientName: '',
        confirmationNote: '',
      });
    }
  }, [selectedDelivery?.id, selectedDelivery?.expectedQuantity]);

  useEffect(() => {
    if (!selectedDelivery) {
      setNavState({ loading: false, data: null, error: '' });
      setRouteState({ loading: false, data: null, error: '', code: '' });
      return;
    }

    let cancelled = false;
    const isActive = ['awaiting_pickup', 'in_transit', 'arrived', 'exception'].includes(
      selectedDelivery.status
    );
    const canFetchRoute =
      isAdmin || (isVolunteer && isActive && selectedDelivery.assignedVolunteerId === user?.id);

    setNavState({ loading: true, data: null, error: '' });
    setRouteState({ loading: false, data: null, error: '', code: '' });

    apiRequest(`/api/deliveries/${selectedDelivery.id}/navigation`)
      .then((res) => {
        if (cancelled) return;
        setNavState({ loading: false, data: res.navigation, error: '' });

        if (
          canFetchRoute &&
          res.navigation?.hasPickupCoordinates &&
          res.navigation?.hasDestinationCoordinates
        ) {
          setRouteState({ loading: true, data: null, error: '', code: '' });
          return apiRequest(`/api/deliveries/${selectedDelivery.id}/route`)
            .then((routeRes) => {
              if (!cancelled) {
                setRouteState({ loading: false, data: routeRes.route, error: '', code: '' });
              }
            })
            .catch((err) => {
              if (!cancelled) {
                setRouteState({
                  loading: false,
                  data: null,
                  error: err.message || 'Unable to fetch route.',
                  code: err.code || '',
                });
              }
            });
        }
        return null;
      })
      .catch((err) => {
        if (!cancelled) {
          setNavState({ loading: false, data: null, error: err.message || 'Unable to load map data.' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDelivery?.id, selectedDelivery?.status, isAdmin, isVolunteer, user?.id]);

  async function handleCreateDelivery(event) {
    event.preventDefault();
    if (!newAllocationId) return;
    setActionError('');
    setSuccessMessage('');
    setBusyId('create');
    try {
      const res = await apiRequest('/api/deliveries', {
        method: 'POST',
        body: { allocationId: newAllocationId },
      });
      setNewAllocationId('');
      setSelectedId(res.delivery.id);
      setSuccessMessage('Delivery record created from allocation.');
      await Promise.all([loadDeliveries(), loadAdminOptions()]);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleStatusTransition(deliveryId, status) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(deliveryId);
    try {
      await apiRequest(`/api/deliveries/${deliveryId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setSuccessMessage(`Delivery updated to "${status}".`);
      await loadDeliveries();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleAssignVolunteer(deliveryId) {
    if (!assignVolId) {
      setActionError('Select a verified volunteer first.');
      return;
    }
    setActionError('');
    setSuccessMessage('');
    setBusyId(deliveryId);
    try {
      await apiRequest(`/api/deliveries/${deliveryId}/assign`, {
        method: 'PATCH',
        body: { volunteerUserId: assignVolId },
      });
      setSuccessMessage('Delivery volunteer updated.');
      await loadDeliveries();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleConfirm(event) {
    event.preventDefault();
    if (!selectedDelivery) return;
    setActionError('');
    setSuccessMessage('');
    setBusyId(selectedDelivery.id);
    try {
      await apiRequest(`/api/deliveries/${selectedDelivery.id}/confirm`, {
        method: 'PATCH',
        body: {
          deliveredQuantity: Number(confirmForm.deliveredQuantity),
          recipientName: confirmForm.recipientName,
          confirmationNote: confirmForm.confirmationNote,
        },
      });
      setSuccessMessage('Delivery handoff confirmed and quantities updated.');
      await loadDeliveries();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleReportException(event) {
    event.preventDefault();
    if (!selectedDelivery) return;
    setActionError('');
    setSuccessMessage('');
    setBusyId(selectedDelivery.id);
    try {
      await apiRequest(`/api/deliveries/${selectedDelivery.id}/exception`, {
        method: 'PATCH',
        body: exceptionForm,
      });
      setSuccessMessage('Delivery exception recorded.');
      await loadDeliveries();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleReconcile() {
    setActionError('');
    try {
      const data = await apiRequest('/api/deliveries/reconcile');
      setReconciliation(data.reconciliation);
    } catch (error) {
      setActionError(error.message);
    }
  }

  const canConfirmSelected =
    selectedDelivery &&
    (isAdmin || isManager) &&
    ['arrived', 'exception'].includes(selectedDelivery.status);

  const canReportExceptionSelected =
    selectedDelivery &&
    (isAdmin || isManager || isVolunteer) &&
    ['in_transit', 'arrived'].includes(selectedDelivery.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Handoff Log
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Deliveries</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Track verified collection-to-shelter handoffs, partial deliveries, and exceptions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <Button variant="secondary" size="sm" onClick={handleReconcile}>
              Reconcile Inventory
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={loadDeliveries}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {reconciliation && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            reconciliation.inSync
              ? 'border-forest-200 bg-forest-50 text-forest-800'
              : 'border-ember-100 bg-ember-50 text-ember-700'
          }`}
        >
          {reconciliation.inSync
            ? 'Full reconciliation passed: allocation and delivery quantities match stored Donation and ShelterRequest records.'
            : `Drift detected — donation fulfillment mismatches: ${reconciliation.donationFulfillmentMismatches.length}, request delivery mismatches: ${reconciliation.requestFulfillmentMismatches.length}.`}
        </div>
      )}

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

      {!isAdmin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50/70 px-4 py-3 text-xs text-ink">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
          <p>
            No live GPS or background tracking is enabled. Private addresses and coordinates are
            visible only to authorized partners during active deliveries.
          </p>
        </div>
      )}

      {isAdmin && (
        <Card padding="compact">
          <form onSubmit={handleCreateDelivery} className="flex flex-wrap items-end gap-3">
            <Select
              id="delivery-alloc-select"
              label="Create delivery from active/in-transit allocation"
              value={newAllocationId}
              onChange={(e) => setNewAllocationId(e.target.value)}
              options={[
                { value: '', label: 'Select allocation...' },
                ...eligibleAllocations.map((a) => ({
                  value: a.id,
                  label: `${a.donation?.donorName || 'Donation'} → ${a.shelter?.name || 'Shelter'} (${a.quantity} ${a.category}, ${a.status})`,
                })),
              ]}
              className="w-full min-w-0 flex-1 sm:min-w-[280px]"
            />
            <Button type="submit" disabled={!newAllocationId || busyId === 'create'}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {busyId === 'create' ? 'Creating...' : 'Create Delivery'}
            </Button>
          </form>
        </Card>
      )}

      <Card padding="compact">
        <div className="flex flex-wrap items-end gap-3">
          <Select
            id="delivery-status-filter"
            label="Filter by status"
            options={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full sm:max-w-xs"
          />
          {statusFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatusFilter('');
                setPage(1);
              }}
            >
              Clear filter
            </Button>
          )}
        </div>
      </Card>

      {state.loading ? (
        <Card className="flex justify-center py-12">
          <LoadingSpinner label="Loading deliveries..." />
        </Card>
      ) : state.error ? (
        <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
          <p className="font-semibold">
            {state.errorCode === 'DATABASE_UNAVAILABLE'
              ? 'Database unavailable'
              : 'Unable to load deliveries'}
          </p>
          <p className="mt-1">{state.error}</p>
        </Card>
      ) : state.items.length === 0 ? (
        <EmptyState
          icon={Truck}
          badgeLabel={statusFilter ? '0 matching deliveries' : '0 deliveries'}
          title={statusFilter ? 'No deliveries match this filter' : 'No deliveries recorded'}
          description={
            statusFilter
              ? 'Try selecting a different status or clearing the status filter.'
              : isDonor
                ? 'Deliveries created from your allocated donations will appear here.'
                : isVolunteer
                  ? 'Deliveries assigned to your account will appear here.'
                  : isManager
                    ? 'Incoming deliveries linked to your shelter will appear here.'
                    : 'Deliveries linked to real allocations and pickup jobs will appear here.'
          }
          action={
            statusFilter ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setStatusFilter('');
                  setPage(1);
                }}
              >
                Clear filter
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card padding="none" className="lg:col-span-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="px-5 py-3">Destination / Item</th>
                    <th className="px-4 py-3">Qty</th>
                    <th className="px-4 py-3">Volunteer</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.items.map((delivery) => {
                    const isSelected = delivery.id === selectedId;
                    return (
                      <tr
                        key={delivery.id}
                        className={`transition-colors ${isSelected ? 'bg-forest-50/50' : 'hover:bg-canvas/40'}`}
                      >
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-ink">{delivery.shelter?.name || 'Shelter'}</p>
                          <p className="text-xs text-ink-muted">{delivery.donation?.category || '—'}</p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums">
                          <span className="font-medium text-ink">{delivery.deliveredQuantity}</span>
                          <span className="text-ink-muted"> / {delivery.expectedQuantity}</span>
                          {delivery.partialDelivery && (
                            <p className="text-[10px] text-ember-600">Partial</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-secondary">
                          {delivery.assignedVolunteer?.name || 'Unassigned'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <Badge variant={STATUS_BADGES[delivery.status] || 'neutral'} dot>
                            {delivery.status.replace('_', ' ')}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right">
                          <Button
                            size="sm"
                            variant={isSelected ? 'primary' : 'secondary'}
                            onClick={() => setSelectedId(delivery.id)}
                          >
                            Details
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {state.pagination && state.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-5 py-3">
                <p className="text-xs text-ink-muted tabular-nums">
                  Page {state.pagination.page} of {state.pagination.totalPages}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!state.pagination.hasPrevPage}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Prev
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!state.pagination.hasNextPage}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card>
            {!selectedDelivery ? (
              <p className="py-8 text-center text-xs text-ink-muted">
                Select a delivery row to view its timeline and authorized actions.
              </p>
            ) : (
              <div className="space-y-4">
                <CardHeader
                  title={selectedDelivery.shelter?.name || 'Delivery'}
                  description={`Expected ${selectedDelivery.expectedQuantity} · Delivered ${selectedDelivery.deliveredQuantity}`}
                  action={
                    <Badge variant={STATUS_BADGES[selectedDelivery.status] || 'neutral'} dot>
                      {selectedDelivery.status.replace('_', ' ')}
                    </Badge>
                  }
                />

                <div className="space-y-1 rounded-lg border border-border bg-canvas/60 p-3 text-xs text-ink-secondary">
                  <p>
                    <span className="font-medium text-ink">Pickup zone:</span>{' '}
                    {selectedDelivery.pickupZone || 'Donor drop-off'}
                  </p>
                  {!selectedDelivery.privacyRedacted && selectedDelivery.shelter?.address && (
                    <>
                      <p>
                        <span className="font-medium text-ink">Destination:</span>{' '}
                        {selectedDelivery.shelter.address}
                      </p>
                      {selectedDelivery.shelter.dropOffInstructions && (
                        <p>
                          <span className="font-medium text-ink">Instructions:</span>{' '}
                          {selectedDelivery.shelter.dropOffInstructions}
                        </p>
                      )}
                    </>
                  )}
                  <p>
                    <span className="font-medium text-ink">Volunteer:</span>{' '}
                    {selectedDelivery.assignedVolunteer?.name || 'Unassigned'}
                  </p>
                </div>

                <DeliveryMap
                  navigation={navState.data}
                  loadingNavigation={navState.loading}
                  navigationError={navState.error}
                  route={routeState.data}
                  loadingRoute={routeState.loading}
                  routeError={routeState.error}
                  routeErrorCode={routeState.code}
                  canRequestRoute={
                    isAdmin ||
                    (isVolunteer &&
                      ['awaiting_pickup', 'in_transit', 'arrived', 'exception'].includes(
                        selectedDelivery.status
                      ))
                  }
                  deliveryStatus={selectedDelivery.status}
                />

                {selectedDelivery.status === 'exception' && selectedDelivery.exceptionReason && (
                  <div className="flex items-start gap-2 rounded-lg border border-ember-100 bg-ember-50 p-3 text-xs text-ember-700">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">
                        Exception: {selectedDelivery.exceptionReason.replace('_', ' ')}
                      </p>
                      {selectedDelivery.exceptionNotes && <p>{selectedDelivery.exceptionNotes}</p>}
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap gap-2">
                  {(isAdmin || isVolunteer) &&
                    selectedDelivery.status === 'awaiting_pickup' && (
                      <Button
                        size="sm"
                        disabled={busyId === selectedDelivery.id}
                        onClick={() => handleStatusTransition(selectedDelivery.id, 'in_transit')}
                      >
                        Start Transit
                      </Button>
                    )}
                  {(isAdmin || isVolunteer) && selectedDelivery.status === 'in_transit' && (
                    <Button
                      size="sm"
                      disabled={busyId === selectedDelivery.id}
                      onClick={() => handleStatusTransition(selectedDelivery.id, 'arrived')}
                    >
                      Mark Arrived
                    </Button>
                  )}
                  {isAdmin && selectedDelivery.status === 'exception' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyId === selectedDelivery.id}
                      onClick={() => handleStatusTransition(selectedDelivery.id, 'in_transit')}
                    >
                      Resume Transit
                    </Button>
                  )}
                  {isAdmin &&
                    !['delivered', 'cancelled'].includes(selectedDelivery.status) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === selectedDelivery.id}
                        onClick={() => handleStatusTransition(selectedDelivery.id, 'cancelled')}
                      >
                        Cancel Delivery
                      </Button>
                    )}
                </div>

                {isAdmin && !['delivered', 'cancelled'].includes(selectedDelivery.status) && (
                  <div className="flex items-end gap-2 border-t border-border pt-3">
                    <Select
                      id="assign-del-vol"
                      label="Assign verified volunteer"
                      value={assignVolId}
                      onChange={(e) => setAssignVolId(e.target.value)}
                      options={[
                        { value: '', label: 'Select...' },
                        ...verifiedVolunteers.map((v) => ({
                          value: v.userId,
                          label: v.user?.name || 'Volunteer',
                        })),
                      ]}
                      className="flex-1"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleAssignVolunteer(selectedDelivery.id)}
                      disabled={busyId === selectedDelivery.id}
                    >
                      Assign
                    </Button>
                  </div>
                )}

                {canConfirmSelected && (
                  <form onSubmit={handleConfirm} className="space-y-3 border-t border-border pt-3">
                    <p className="text-xs font-semibold text-ink">Confirm Delivery Handoff</p>
                    <Input
                      id="confirm-qty"
                      type="number"
                      min="1"
                      max={selectedDelivery.expectedQuantity}
                      step="1"
                      label={`Delivered quantity (max ${selectedDelivery.expectedQuantity})`}
                      value={confirmForm.deliveredQuantity}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, deliveredQuantity: e.target.value }))
                      }
                      required
                    />
                    <Input
                      id="confirm-recipient"
                      label="Recipient name (optional)"
                      value={confirmForm.recipientName}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, recipientName: e.target.value }))
                      }
                    />
                    <Input
                      id="confirm-note"
                      label="Note (optional)"
                      value={confirmForm.confirmationNote}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, confirmationNote: e.target.value }))
                      }
                    />
                    <Button type="submit" size="sm" disabled={busyId === selectedDelivery.id}>
                      Confirm Delivered
                    </Button>
                  </form>
                )}

                {canReportExceptionSelected && (
                  <form
                    onSubmit={handleReportException}
                    className="space-y-3 border-t border-border pt-3"
                  >
                    <p className="text-xs font-semibold text-ink">Report Exception</p>
                    <Select
                      id="exc-reason"
                      label="Reason"
                      options={EXCEPTION_REASON_OPTIONS}
                      value={exceptionForm.reason}
                      onChange={(e) =>
                        setExceptionForm((p) => ({ ...p, reason: e.target.value }))
                      }
                    />
                    <Textarea
                      id="exc-notes"
                      label="Details (optional)"
                      rows={2}
                      value={exceptionForm.notes}
                      onChange={(e) =>
                        setExceptionForm((p) => ({ ...p, notes: e.target.value }))
                      }
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      disabled={busyId === selectedDelivery.id}
                    >
                      Submit Exception
                    </Button>
                  </form>
                )}

                {selectedDelivery.statusHistory && selectedDelivery.statusHistory.length > 0 && (
                  <div className="border-t border-border pt-3">
                    <p className="mb-2 text-xs font-semibold text-ink">Progress Timeline</p>
                    <ol className="space-y-2 text-xs">
                      {selectedDelivery.statusHistory.map((entry, idx) => (
                        <li key={`${entry.status}-${idx}`} className="border-l-2 border-forest-200 pl-3">
                          <p className="font-medium capitalize text-ink">
                            {entry.status.replace('_', ' ')}
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            {formatDateTime(entry.changedAt)}
                            {entry.note ? ` · ${entry.note}` : ''}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
