import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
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

const CATEGORY_OPTIONS = [
  { value: 'blankets', label: 'Blankets' },
  { value: 'jackets', label: 'Jackets' },
  { value: 'winter_essentials', label: 'Other Winter Essentials' },
];

const URGENCY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending_approval', label: 'Pending Approval' },
  { value: 'open', label: 'Open' },
  { value: 'partially_fulfilled', label: 'Partially Fulfilled' },
  { value: 'fulfilled', label: 'Fulfilled' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
];

const PUBLIC_STATUS_FILTER_OPTIONS = [
  { value: '', label: 'Active (Open / Partial)' },
  { value: 'open', label: 'Open' },
  { value: 'partially_fulfilled', label: 'Partially Fulfilled' },
];

const VERIFICATION_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'verified', label: 'Verified' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
];

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_OPTIONS.map((o) => [o.value, o.label]));
const URGENCY_LABELS = Object.fromEntries(URGENCY_OPTIONS.map((o) => [o.value, o.label]));

const VERIFICATION_BADGES = {
  pending: 'ember',
  verified: 'forest',
  rejected: 'outline',
  suspended: 'warning',
};

const REQUEST_STATUS_BADGES = {
  pending_approval: 'ember',
  open: 'forest',
  partially_fulfilled: 'forest',
  fulfilled: 'success',
  rejected: 'outline',
  cancelled: 'outline',
};

const URGENCY_BADGES = {
  low: 'outline',
  normal: 'neutral',
  high: 'ember',
  critical: 'warning',
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function emptyShelterForm() {
  return {
    name: '',
    registrationCode: '',
    contactEmail: '',
    contactPhone: '',
    address: '',
    operatingHours: '',
    dropOffInstructions: '',
    capacity: '',
    includeCoordinates: false,
    latitude: '',
    longitude: '',
  };
}

function shelterToForm(shelter) {
  if (!shelter) return emptyShelterForm();
  const hasCoords =
    shelter.location?.type === 'Point' && Array.isArray(shelter.location.coordinates);
  return {
    name: shelter.name || '',
    registrationCode: shelter.registrationCode || '',
    contactEmail: shelter.contactEmail || '',
    contactPhone: shelter.contactPhone || '',
    address: shelter.address || '',
    operatingHours: shelter.operatingHours || '',
    dropOffInstructions: shelter.dropOffInstructions || '',
    capacity: shelter.capacity ?? '',
    includeCoordinates: hasCoords,
    longitude: hasCoords ? String(shelter.location.coordinates[0]) : '',
    latitude: hasCoords ? String(shelter.location.coordinates[1]) : '',
  };
}

function emptyRequestForm() {
  return {
    shelterId: '',
    category: 'blankets',
    quantityRequested: '10',
    urgency: 'normal',
    neededBy: '',
    notes: '',
  };
}

export function ShelterRequestsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const isAdmin = user?.role === 'admin';
  const isManager = user?.role === 'shelter_manager';

  const initialTab = isAdmin
    ? 'shelters'
    : isManager && location.state?.openProfileTab
      ? 'profile'
      : 'requests';

  const [activeTab, setActiveTab] = useState(initialTab);
  const [successMessage, setSuccessMessage] = useState(
    location.state?.onboardingMessage || ''
  );
  const [actionError, setActionError] = useState(
    location.state?.onboardingError || ''
  );

  // Manager shelter profile state
  const [myShelter, setMyShelter] = useState({ loading: isManager, data: null, error: '' });
  const [editingShelter, setEditingShelter] = useState(false);
  const [shelterForm, setShelterForm] = useState(emptyShelterForm);
  const [shelterErrors, setShelterErrors] = useState({});
  const [shelterSaving, setShelterSaving] = useState(false);

  // Admin shelter directory state
  const [adminShelters, setAdminShelters] = useState({
    loading: false,
    items: [],
    pagination: null,
    error: '',
  });
  const [shelterFilter, setShelterFilter] = useState({ status: '', search: '', page: 1 });
  const [shelterSearchInput, setShelterSearchInput] = useState('');
  const [verifyingId, setVerifyingId] = useState('');
  const [verificationNote, setVerificationNote] = useState('');

  // Requests state
  const [requestsState, setRequestsState] = useState({
    loading: true,
    items: [],
    pagination: null,
    scope: 'public_active',
    error: '',
    errorCode: '',
  });
  const [requestSearchInput, setRequestSearchInput] = useState('');
  const [requestFilters, setRequestFilters] = useState({
    search: '',
    category: '',
    status: '',
    urgency: '',
    page: 1,
  });
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [editingRequestId, setEditingRequestId] = useState('');
  const [requestForm, setRequestForm] = useState(emptyRequestForm);
  const [requestErrors, setRequestErrors] = useState({});
  const [requestSaving, setRequestSaving] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState('');
  const [reviewNote, setReviewNote] = useState('');

  const fetchMyShelter = useCallback(async () => {
    if (!isManager) return;
    setMyShelter((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const data = await apiRequest('/api/shelters/mine');
      setMyShelter({ loading: false, data: data.shelter, error: '' });
      setShelterForm(shelterToForm(data.shelter));
    } catch (error) {
      setMyShelter({
        loading: false,
        data: null,
        error: error.message || 'Unable to load shelter profile.',
      });
    }
  }, [isManager]);

  const fetchAdminShelters = useCallback(async () => {
    if (!isAdmin) return;
    setAdminShelters((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(shelterFilter.page));
      params.set('limit', '10');
      if (shelterFilter.status) params.set('verificationStatus', shelterFilter.status);
      if (shelterFilter.search) params.set('search', shelterFilter.search);
      const data = await apiRequest(`/api/shelters?${params.toString()}`);
      setAdminShelters({
        loading: false,
        items: data.shelters || [],
        pagination: data.pagination || null,
        error: '',
      });
    } catch (error) {
      setAdminShelters({
        loading: false,
        items: [],
        pagination: null,
        error: error.message || 'Unable to load shelters.',
      });
    }
  }, [isAdmin, shelterFilter]);

  const fetchRequests = useCallback(async () => {
    setRequestsState((prev) => ({ ...prev, loading: true, error: '', errorCode: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(requestFilters.page));
      params.set('limit', '10');
      if (requestFilters.category) params.set('category', requestFilters.category);
      if (requestFilters.status) params.set('status', requestFilters.status);
      if (requestFilters.urgency) params.set('urgency', requestFilters.urgency);
      if (requestFilters.search) params.set('search', requestFilters.search);

      const data = await apiRequest(`/api/shelter-requests?${params.toString()}`);
      setRequestsState({
        loading: false,
        items: data.requests || [],
        pagination: data.pagination || null,
        scope: data.scope || 'public_active',
        error: '',
        errorCode: '',
      });
    } catch (error) {
      setRequestsState({
        loading: false,
        items: [],
        pagination: null,
        scope: 'public_active',
        error: error.message || 'Unable to load shelter requests.',
        errorCode: error.code || '',
      });
    }
  }, [requestFilters]);

  useEffect(() => {
    fetchMyShelter();
  }, [fetchMyShelter]);

  useEffect(() => {
    fetchAdminShelters();
  }, [fetchAdminShelters]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const managerCanSubmitRequest =
    isManager &&
    myShelter.data &&
    myShelter.data.verificationStatus === 'verified' &&
    myShelter.data.isActive;

  async function handleSaveShelter(event) {
    event.preventDefault();
    setShelterErrors({});
    setActionError('');
    setSuccessMessage('');
    setShelterSaving(true);

    try {
      const payload = {
        name: shelterForm.name,
        registrationCode: shelterForm.registrationCode,
        contactEmail: shelterForm.contactEmail,
        contactPhone: shelterForm.contactPhone,
        address: shelterForm.address,
        operatingHours: shelterForm.operatingHours,
        dropOffInstructions: shelterForm.dropOffInstructions,
        capacity: shelterForm.capacity === '' ? undefined : Number(shelterForm.capacity),
      };

      if (shelterForm.includeCoordinates) {
        const lng = Number(shelterForm.longitude);
        const lat = Number(shelterForm.latitude);
        payload.location = { type: 'Point', coordinates: [lng, lat] };
        payload.locationMeta = {
          formattedAddress: shelterForm.address,
          provider: 'manual',
          precision: 'user_provided',
          verifiedByUser: true,
        };
      } else if (myShelter.data?.hasVerifiedLocation) {
        payload.location = null;
      }

      const isUpdate = Boolean(myShelter.data?.id);
      const data = await apiRequest(
        isUpdate ? `/api/shelters/${myShelter.data.id}` : '/api/shelters',
        {
          method: isUpdate ? 'PATCH' : 'POST',
          body: payload,
        }
      );

      setMyShelter({ loading: false, data: data.shelter, error: '' });
      setShelterForm(shelterToForm(data.shelter));
      setEditingShelter(false);
      setSuccessMessage(
        data.reverificationRequired
          ? 'Shelter updated. Because name, address, or coordinates changed, status reverted to pending admin re-verification.'
          : isUpdate
            ? 'Shelter profile updated.'
            : 'Shelter profile submitted and awaiting admin verification.'
      );
    } catch (error) {
      setActionError(error.message || 'Unable to save shelter profile.');
      if (error.details?.fieldErrors) {
        setShelterErrors(error.details.fieldErrors);
      }
    } finally {
      setShelterSaving(false);
    }
  }

  async function handleVerifyShelter(shelterId, verificationStatus) {
    setActionError('');
    setSuccessMessage('');
    setVerifyingId(shelterId);
    try {
      await apiRequest(`/api/shelters/${shelterId}/verification`, {
        method: 'PATCH',
        body: { verificationStatus, verificationNotes: verificationNote.trim() },
      });
      setVerificationNote('');
      setSuccessMessage(`Shelter marked as "${verificationStatus}".`);
      await fetchAdminShelters();
    } catch (error) {
      setActionError(error.message || 'Unable to update shelter verification.');
    } finally {
      setVerifyingId('');
    }
  }

  function startEditRequest(reqItem) {
    setEditingRequestId(reqItem.id);
    setRequestForm({
      shelterId: reqItem.shelterId,
      category: reqItem.category,
      quantityRequested: String(reqItem.quantityRequested),
      urgency: reqItem.urgency,
      neededBy: reqItem.neededBy ? String(reqItem.neededBy).slice(0, 10) : '',
      notes: reqItem.notes || '',
    });
    setRequestErrors({});
    setShowRequestForm(true);
  }

  async function handleSaveRequest(event) {
    event.preventDefault();
    setRequestErrors({});
    setActionError('');
    setSuccessMessage('');
    setRequestSaving(true);

    try {
      const payload = {
        category: requestForm.category,
        quantityRequested: Number(requestForm.quantityRequested),
        urgency: requestForm.urgency,
        neededBy: requestForm.neededBy || null,
        notes: requestForm.notes,
      };
      if (isAdmin && !editingRequestId && requestForm.shelterId) {
        payload.shelterId = requestForm.shelterId;
      }

      if (editingRequestId) {
        await apiRequest(`/api/shelter-requests/${editingRequestId}`, {
          method: 'PATCH',
          body: payload,
        });
        setSuccessMessage('Supply request updated.');
      } else {
        await apiRequest('/api/shelter-requests', {
          method: 'POST',
          body: payload,
        });
        setSuccessMessage('Supply request submitted for admin approval.');
      }

      setShowRequestForm(false);
      setEditingRequestId('');
      setRequestForm(emptyRequestForm());
      setRequestFilters((prev) => ({ ...prev, page: 1 }));
      await fetchRequests();
    } catch (error) {
      setActionError(error.message || 'Unable to save supply request.');
      if (error.details?.fieldErrors) {
        setRequestErrors(error.details.fieldErrors);
      }
    } finally {
      setRequestSaving(false);
    }
  }

  async function handleReviewRequest(requestId, decision) {
    setActionError('');
    setSuccessMessage('');
    setBusyRequestId(requestId);
    try {
      await apiRequest(`/api/shelter-requests/${requestId}/review`, {
        method: 'PATCH',
        body: { decision, note: reviewNote.trim() },
      });
      setReviewNote('');
      setSuccessMessage(decision === 'approve' ? 'Request approved and opened.' : 'Request rejected.');
      await fetchRequests();
    } catch (error) {
      setActionError(error.message || 'Unable to review request.');
    } finally {
      setBusyRequestId('');
    }
  }

  async function handleCancelRequest(requestId) {
    setActionError('');
    setSuccessMessage('');
    setBusyRequestId(requestId);
    try {
      await apiRequest(`/api/shelter-requests/${requestId}/cancel`, {
        method: 'PATCH',
        body: { note: 'Cancelled from dashboard.' },
      });
      setSuccessMessage('Supply request cancelled.');
      await fetchRequests();
    } catch (error) {
      setActionError(error.message || 'Unable to cancel request.');
    } finally {
      setBusyRequestId('');
    }
  }

  const verifiedShelterOptions = adminShelters.items
    .filter((s) => s.verificationStatus === 'verified' && s.isActive)
    .map((s) => ({ value: s.id, label: s.name }));

  const hasRequestFilters = Boolean(
    requestFilters.search || requestFilters.category || requestFilters.status || requestFilters.urgency
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Demand Registry
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Shelter Requests
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {isAdmin
              ? 'Verify shelter profiles and approve or manage winter supply requests.'
              : isManager
                ? 'Manage your shelter profile and submit verified winter supply needs.'
                : 'View active winter supply requests from verified shelters.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              fetchMyShelter();
              fetchAdminShelters();
              fetchRequests();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {(managerCanSubmitRequest || (isAdmin && verifiedShelterOptions.length > 0)) && (
            <Button
              onClick={() => {
                setActiveTab('requests');
                setEditingRequestId('');
                setRequestForm({
                  ...emptyRequestForm(),
                  shelterId: verifiedShelterOptions[0]?.value || '',
                });
                setRequestErrors({});
                setShowRequestForm((prev) => !prev);
              }}
            >
              {showRequestForm ? (
                <>
                  <X className="h-4 w-4" aria-hidden="true" />
                  Close Form
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Request
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Role tabs for admin and shelter_manager */}
      {(isAdmin || isManager) && (
        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {isAdmin && (
            <Button
              size="sm"
              variant={activeTab === 'shelters' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('shelters')}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Shelter Verification
            </Button>
          )}
          <Button
            size="sm"
            variant={activeTab === 'requests' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('requests')}
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            Supply Requests
          </Button>
          {isManager && (
            <Button
              size="sm"
              variant={activeTab === 'profile' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('profile')}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              My Shelter Profile
            </Button>
          )}
        </div>
      )}

      {!isAdmin && !isManager && (
        <div className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50/70 px-4 py-3 text-xs text-ink">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
          <p>
            Showing active requests from verified shelters only. Shelter contact details, exact
            street addresses, and coordinates are hidden for privacy.
          </p>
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

      {/* Shelter Manager Profile View */}
      {isManager && activeTab === 'profile' && (
        <Card>
          <CardHeader
            title={myShelter.data ? myShelter.data.name : 'Set Up Your Shelter Profile'}
            description="Only verified, active shelters may submit supply requests. Updating name, address, or coordinates on a verified shelter triggers re-verification."
            action={
              myShelter.data && (
                <div className="flex items-center gap-2">
                  <Badge variant={VERIFICATION_BADGES[myShelter.data.verificationStatus] || 'neutral'} dot>
                    {myShelter.data.verificationStatus}
                  </Badge>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditingShelter((prev) => !prev);
                      setShelterForm(shelterToForm(myShelter.data));
                      setShelterErrors({});
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    {editingShelter ? 'Cancel Edit' : 'Edit Profile'}
                  </Button>
                </div>
              )
            }
          />

          {myShelter.loading ? (
            <div className="py-8">
              <LoadingSpinner label="Loading shelter profile..." />
            </div>
          ) : myShelter.error ? (
            <p className="mt-4 text-xs text-ember-700">{myShelter.error}</p>
          ) : myShelter.data && !editingShelter ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 text-sm">
              <div>
                <p className="text-xs text-ink-muted">Physical address</p>
                <p className="mt-0.5 text-ink">{myShelter.data.address}</p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Contact</p>
                <p className="mt-0.5 text-ink">
                  {myShelter.data.contactEmail || '—'} · {myShelter.data.contactPhone || '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Operating hours</p>
                <p className="mt-0.5 text-ink">{myShelter.data.operatingHours || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Capacity / Coordinates</p>
                <p className="mt-0.5 text-ink tabular-nums">
                  {myShelter.data.capacity ?? '—'} ·{' '}
                  {myShelter.data.hasVerifiedLocation
                    ? `${myShelter.data.location.coordinates[1]}, ${myShelter.data.location.coordinates[0]}`
                    : 'Not provided'}
                </p>
              </div>
              {myShelter.data.verificationNotes && (
                <div className="rounded-lg border border-border bg-canvas px-3 py-2 sm:col-span-2">
                  <p className="text-xs font-medium text-ink-secondary">Verification note</p>
                  <p className="mt-0.5 text-xs text-ink">{myShelter.data.verificationNotes}</p>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveShelter} className="mt-5 space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  id="shelter-name"
                  label="Shelter name *"
                  value={shelterForm.name}
                  onChange={(e) => setShelterForm((p) => ({ ...p, name: e.target.value }))}
                  error={shelterErrors.name}
                  required
                />
                <Input
                  id="shelter-reg-code"
                  label="Registration code (optional)"
                  value={shelterForm.registrationCode}
                  onChange={(e) =>
                    setShelterForm((p) => ({ ...p, registrationCode: e.target.value }))
                  }
                  error={shelterErrors.registrationCode}
                />
                <Input
                  id="shelter-email"
                  type="email"
                  label="Contact email (private)"
                  value={shelterForm.contactEmail}
                  onChange={(e) => setShelterForm((p) => ({ ...p, contactEmail: e.target.value }))}
                  error={shelterErrors.contactEmail}
                />
                <Input
                  id="shelter-phone"
                  type="tel"
                  label="Contact phone (private)"
                  value={shelterForm.contactPhone}
                  onChange={(e) => setShelterForm((p) => ({ ...p, contactPhone: e.target.value }))}
                  error={shelterErrors.contactPhone}
                />
                <Input
                  id="shelter-address"
                  label="Physical address (private) *"
                  value={shelterForm.address}
                  onChange={(e) => setShelterForm((p) => ({ ...p, address: e.target.value }))}
                  error={shelterErrors.address}
                  className="sm:col-span-2"
                  required
                />
                <Input
                  id="shelter-hours"
                  label="Operating hours (optional)"
                  value={shelterForm.operatingHours}
                  onChange={(e) =>
                    setShelterForm((p) => ({ ...p, operatingHours: e.target.value }))
                  }
                  error={shelterErrors.operatingHours}
                />
                <Input
                  id="shelter-capacity"
                  type="number"
                  min="1"
                  max="10000"
                  step="1"
                  label="Capacity (optional)"
                  value={shelterForm.capacity}
                  onChange={(e) => setShelterForm((p) => ({ ...p, capacity: e.target.value }))}
                  error={shelterErrors.capacity}
                />
                <Textarea
                  id="shelter-instructions"
                  label="Drop-off instructions (private, optional)"
                  value={shelterForm.dropOffInstructions}
                  onChange={(e) =>
                    setShelterForm((p) => ({ ...p, dropOffInstructions: e.target.value }))
                  }
                  error={shelterErrors.dropOffInstructions}
                  className="sm:col-span-2"
                />

                <div className="space-y-3 rounded-lg border border-border bg-canvas/60 p-3 sm:col-span-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={shelterForm.includeCoordinates}
                      onChange={(e) =>
                        setShelterForm((p) => ({ ...p, includeCoordinates: e.target.checked }))
                      }
                    />
                    Include verified geographic coordinates (optional — enter real values only)
                  </label>
                  {shelterForm.includeCoordinates && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        id="shelter-lat"
                        type="number"
                        step="any"
                        min="-90"
                        max="90"
                        label="Latitude (-90 to 90)"
                        value={shelterForm.latitude}
                        onChange={(e) =>
                          setShelterForm((p) => ({ ...p, latitude: e.target.value }))
                        }
                        error={shelterErrors.location}
                      />
                      <Input
                        id="shelter-lng"
                        type="number"
                        step="any"
                        min="-180"
                        max="180"
                        label="Longitude (-180 to 180)"
                        value={shelterForm.longitude}
                        onChange={(e) =>
                          setShelterForm((p) => ({ ...p, longitude: e.target.value }))
                        }
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <Button type="submit" disabled={shelterSaving}>
                  {shelterSaving
                    ? 'Saving...'
                    : myShelter.data
                      ? 'Save Shelter Profile'
                      : 'Submit for Verification'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* Admin Shelter Verification Tab */}
      {isAdmin && activeTab === 'shelters' && (
        <div className="space-y-4">
          <Card padding="compact">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShelterFilter((p) => ({ ...p, search: shelterSearchInput.trim(), page: 1 }));
              }}
              className="grid gap-3 md:grid-cols-4 md:items-end"
            >
              <Input
                id="admin-shelter-search"
                label="Search shelters"
                placeholder="Shelter name or address..."
                value={shelterSearchInput}
                onChange={(e) => setShelterSearchInput(e.target.value)}
                className="md:col-span-2"
              />
              <Select
                id="admin-shelter-status"
                label="Verification status"
                options={VERIFICATION_FILTER_OPTIONS}
                value={shelterFilter.status}
                onChange={(e) =>
                  setShelterFilter((p) => ({ ...p, status: e.target.value, page: 1 }))
                }
              />
              <Input
                id="admin-verify-note"
                label="Action note (optional)"
                placeholder="Note for verify/reject..."
                value={verificationNote}
                onChange={(e) => setVerificationNote(e.target.value)}
              />
            </form>
          </Card>

          {adminShelters.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label="Loading shelters..." />
            </Card>
          ) : adminShelters.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {adminShelters.error}
            </Card>
          ) : adminShelters.items.length === 0 ? (
            <EmptyState
              icon={Building2}
              badgeLabel="0 shelters"
              title="No shelters registered yet"
              description="Shelter profiles submitted by shelter managers will appear here for verification."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Shelter</th>
                      <th className="px-4 py-3">Address &amp; Contact</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Verification Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {adminShelters.items.map((shelter) => {
                      const busy = verifyingId === shelter.id;
                      return (
                        <tr key={shelter.id} className="align-top">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-ink">{shelter.name}</p>
                            <p className="text-xs text-ink-muted">
                              Capacity: {shelter.capacity ?? '—'} ·{' '}
                              {shelter.hasVerifiedLocation ? 'Coords stored' : 'No coords'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-ink-secondary">
                            <p>{shelter.address}</p>
                            <p className="mt-0.5 text-ink-muted">
                              {shelter.contactEmail || '—'} · {shelter.contactPhone || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge variant={VERIFICATION_BADGES[shelter.verificationStatus] || 'neutral'} dot>
                              {shelter.verificationStatus}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {shelter.verificationStatus !== 'verified' && (
                                <Button
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => handleVerifyShelter(shelter.id, 'verified')}
                                >
                                  Verify
                                </Button>
                              )}
                              {shelter.verificationStatus !== 'rejected' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => handleVerifyShelter(shelter.id, 'rejected')}
                                >
                                  Reject
                                </Button>
                              )}
                              {shelter.verificationStatus === 'verified' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => handleVerifyShelter(shelter.id, 'suspended')}
                                >
                                  Suspend
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Supply Requests Tab / Default View */}
      {(activeTab === 'requests' || (!isAdmin && !isManager)) && (
        <div className="space-y-4">
          {isManager && !managerCanSubmitRequest && (
            <div className="flex items-start gap-2.5 rounded-xl border border-ember-100 bg-ember-50/70 px-4 py-3 text-xs text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-ember-600" aria-hidden="true" />
              <div>
                <p className="font-medium">
                  {myShelter.data
                    ? `Shelter status: ${myShelter.data.verificationStatus}`
                    : 'No shelter profile yet'}
                </p>
                <p className="mt-0.5 text-ink-secondary">
                  Only verified, active shelters can submit supply requests.{' '}
                  <button
                    type="button"
                    className="font-medium text-forest-800 underline"
                    onClick={() => setActiveTab('profile')}
                  >
                    Open My Shelter Profile
                  </button>
                </p>
              </div>
            </div>
          )}

          {showRequestForm && (isManager || isAdmin) && (
            <Card>
              <CardHeader
                title={editingRequestId ? 'Edit Supply Request' : 'Create Supply Request'}
                description="Requests require admin approval before opening for fulfillment."
              />
              <form onSubmit={handleSaveRequest} className="mt-5 space-y-4" noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                  {isAdmin && !editingRequestId && (
                    <Select
                      id="req-shelter"
                      label="Verified shelter *"
                      options={verifiedShelterOptions}
                      value={requestForm.shelterId}
                      onChange={(e) =>
                        setRequestForm((p) => ({ ...p, shelterId: e.target.value }))
                      }
                      className="sm:col-span-2"
                    />
                  )}
                  <Select
                    id="req-category"
                    label="Category *"
                    options={CATEGORY_OPTIONS}
                    value={requestForm.category}
                    onChange={(e) => setRequestForm((p) => ({ ...p, category: e.target.value }))}
                    error={requestErrors.category}
                  />
                  <Input
                    id="req-qty"
                    type="number"
                    min="1"
                    max="5000"
                    step="1"
                    label="Quantity requested *"
                    value={requestForm.quantityRequested}
                    onChange={(e) =>
                      setRequestForm((p) => ({ ...p, quantityRequested: e.target.value }))
                    }
                    error={requestErrors.quantityRequested}
                    required
                  />
                  <Select
                    id="req-urgency"
                    label="Urgency *"
                    options={URGENCY_OPTIONS}
                    value={requestForm.urgency}
                    onChange={(e) => setRequestForm((p) => ({ ...p, urgency: e.target.value }))}
                    error={requestErrors.urgency}
                  />
                  <Input
                    id="req-needed-by"
                    type="date"
                    label="Needed by (optional)"
                    value={requestForm.neededBy}
                    onChange={(e) => setRequestForm((p) => ({ ...p, neededBy: e.target.value }))}
                    error={requestErrors.neededBy}
                  />
                  <Textarea
                    id="req-notes"
                    label="Notes (optional)"
                    value={requestForm.notes}
                    onChange={(e) => setRequestForm((p) => ({ ...p, notes: e.target.value }))}
                    error={requestErrors.notes}
                    className="sm:col-span-2"
                  />
                </div>
                <div className="flex justify-end gap-2 border-t border-border pt-4">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setShowRequestForm(false);
                      setEditingRequestId('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={requestSaving}>
                    {requestSaving
                      ? 'Saving...'
                      : editingRequestId
                        ? 'Save Changes'
                        : 'Submit Request'}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {/* Filters */}
          <Card padding="compact">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setRequestFilters((p) => ({ ...p, search: requestSearchInput.trim(), page: 1 }));
              }}
              className="grid gap-3 md:grid-cols-4 md:items-end"
            >
              <Input
                id="req-search"
                label="Search requests"
                placeholder="Notes or shelter name..."
                value={requestSearchInput}
                onChange={(e) => setRequestSearchInput(e.target.value)}
              />
              <Select
                id="req-cat-filter"
                label="Category"
                options={[{ value: '', label: 'All categories' }, ...CATEGORY_OPTIONS]}
                value={requestFilters.category}
                onChange={(e) =>
                  setRequestFilters((p) => ({ ...p, category: e.target.value, page: 1 }))
                }
              />
              <Select
                id="req-urgency-filter"
                label="Urgency"
                options={[{ value: '', label: 'All urgencies' }, ...URGENCY_OPTIONS]}
                value={requestFilters.urgency}
                onChange={(e) =>
                  setRequestFilters((p) => ({ ...p, urgency: e.target.value, page: 1 }))
                }
              />
              <Select
                id="req-status-filter"
                label="Status"
                options={isAdmin || isManager ? STATUS_FILTER_OPTIONS : PUBLIC_STATUS_FILTER_OPTIONS}
                value={requestFilters.status}
                onChange={(e) =>
                  setRequestFilters((p) => ({ ...p, status: e.target.value, page: 1 }))
                }
              />
              {isAdmin && (
                <Input
                  id="req-review-note"
                  label="Admin review note (optional)"
                  placeholder="Optional reason for approve/reject..."
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  className="md:col-span-2"
                />
              )}
              <div className="flex items-center gap-2 md:col-start-4 md:justify-end">
                {hasRequestFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRequestSearchInput('');
                      setRequestFilters({ search: '', category: '', status: '', urgency: '', page: 1 });
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Button type="submit" variant="secondary" size="sm">
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply
                </Button>
              </div>
            </form>
          </Card>

          {requestsState.loading ? (
            <Card className="flex justify-center py-12">
              <LoadingSpinner label="Loading shelter requests..." />
            </Card>
          ) : requestsState.error ? (
            <Card className="border-ember-100 bg-ember-50/70">
              <div className="flex items-start gap-2.5 text-xs text-ember-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    {requestsState.errorCode === 'DATABASE_UNAVAILABLE'
                      ? 'Database unavailable'
                      : 'Unable to load requests'}
                  </p>
                  <p className="mt-0.5">{requestsState.error}</p>
                </div>
              </div>
            </Card>
          ) : requestsState.items.length === 0 ? (
            <EmptyState
              icon={Building2}
              badgeLabel={hasRequestFilters ? '0 matching requests' : '0 requests'}
              title={
                hasRequestFilters
                  ? 'No shelter requests match your filters'
                  : 'No shelter requests recorded yet'
              }
              description={
                hasRequestFilters
                  ? 'Try adjusting or clearing your search, category, urgency, or status filters.'
                  : isManager
                    ? managerCanSubmitRequest
                      ? 'Submit a supply request for your verified shelter to begin coordination.'
                      : 'Complete and verify your shelter profile before submitting supply requests.'
                    : isAdmin
                      ? 'Approved and pending shelter supply requests will appear here once submitted.'
                      : 'Approved supply requests from verified shelters will appear here.'
              }
              action={
                hasRequestFilters ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setRequestSearchInput('');
                      setRequestFilters({
                        search: '',
                        category: '',
                        status: '',
                        urgency: '',
                        page: 1,
                      });
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null
              }
            />
          ) : (
            <Card padding="none">
              <div className="border-b border-border px-5 py-4">
                <CardHeader
                  title="Supply Requests"
                  description={`Showing ${requestsState.items.length} of ${requestsState.pagination?.total ?? requestsState.items.length} persisted request(s).`}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Shelter / Category</th>
                      <th className="px-4 py-3">Fulfillment</th>
                      <th className="px-4 py-3">Urgency</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Needed By</th>
                      {(isAdmin || isManager) && <th className="px-5 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {requestsState.items.map((reqItem) => {
                      const deliveredPct = reqItem.quantityRequested
                        ? Math.min(100, Math.round((reqItem.quantityDelivered / reqItem.quantityRequested) * 100))
                        : 0;
                      const busy = busyRequestId === reqItem.id;
                      const canEdit =
                        (isAdmin || isManager) &&
                        !['fulfilled', 'rejected', 'cancelled'].includes(reqItem.status);
                      const canCancel =
                        (isAdmin || isManager) &&
                        ['pending_approval', 'open', 'partially_fulfilled'].includes(reqItem.status) &&
                        reqItem.quantityAllocated === 0;

                      return (
                        <tr key={reqItem.id} className="align-top">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-ink">{reqItem.shelter?.name || 'Shelter'}</p>
                            <p className="text-xs text-ink-secondary">
                              {CATEGORY_LABELS[reqItem.category] || reqItem.category}
                            </p>
                            {reqItem.notes && (
                              <p className="mt-1 max-w-xs text-[11px] text-ink-muted">{reqItem.notes}</p>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="text-xs font-medium text-ink tabular-nums">
                              {reqItem.quantityDelivered} / {reqItem.quantityRequested} delivered
                            </p>
                            <p className="text-[11px] text-ink-muted tabular-nums">
                              {reqItem.quantityAllocated} allocated
                            </p>
                            <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-forest-700"
                                style={{ width: `${deliveredPct}%` }}
                              />
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <Badge variant={URGENCY_BADGES[reqItem.urgency] || 'neutral'}>
                              {URGENCY_LABELS[reqItem.urgency] || reqItem.urgency}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <Badge variant={REQUEST_STATUS_BADGES[reqItem.status] || 'neutral'} dot>
                              {reqItem.status.replace('_', ' ')}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-muted tabular-nums">
                            {formatDate(reqItem.neededBy)}
                          </td>
                          {(isAdmin || isManager) && (
                            <td className="whitespace-nowrap px-5 py-3.5 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {isAdmin && reqItem.status === 'pending_approval' && (
                                  <>
                                    <Button
                                      size="sm"
                                      disabled={busy}
                                      onClick={() => handleReviewRequest(reqItem.id, 'approve')}
                                    >
                                      Approve
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      disabled={busy}
                                      onClick={() => handleReviewRequest(reqItem.id, 'reject')}
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                                {canEdit && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => startEditRequest(reqItem)}
                                  >
                                    Edit
                                  </Button>
                                )}
                                {canCancel && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => handleCancelRequest(reqItem.id)}
                                  >
                                    Cancel
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {requestsState.pagination && requestsState.pagination.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
                  <p className="text-xs text-ink-muted tabular-nums">
                    Page {requestsState.pagination.page} of {requestsState.pagination.totalPages}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!requestsState.pagination.hasPrevPage}
                      onClick={() =>
                        setRequestFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))
                      }
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!requestsState.pagination.hasNextPage}
                      onClick={() => setRequestFilters((p) => ({ ...p, page: p.page + 1 }))}
                    >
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
    </div>
  );
}
