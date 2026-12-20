import {
  AlertCircle,
  CheckCircle2,
  Lock,
  PackageCheck,
  RefreshCw,
  Route,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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

const VEHICLE_OPTIONS = [
  { value: 'none', label: 'No vehicle / on foot' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'motorbike', label: 'Motorbike' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Van' },
];

const MODE_OPTIONS = [
  { value: 'volunteer_pickup', label: 'Volunteer Pickup' },
  { value: 'donor_dropoff', label: 'Donor Drop-off' },
];

const STATUS_BADGES = {
  open: 'forest',
  accepted: 'ember',
  assigned: 'ember',
  en_route_pickup: 'warning',
  picked_up: 'success',
  cancelled: 'outline',
  active: 'forest',
  in_transit: 'ember',
  completed: 'success',
  pending: 'ember',
  verified: 'forest',
  rejected: 'outline',
  suspended: 'warning',
};

export function VolunteerPickupsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isVolunteer = user?.role === 'volunteer';
  const isManager = user?.role === 'shelter_manager';
  const isDonor = user?.role === 'donor';

  const [activeTab, setActiveTab] = useState(isAdmin ? 'allocations' : 'jobs');
  const [successMessage, setSuccessMessage] = useState('');
  const [actionError, setActionError] = useState('');

  // Shared jobs state
  const [jobsState, setJobsState] = useState({ loading: false, items: [], message: '', error: '' });
  const [busyId, setBusyId] = useState('');

  // Volunteer profile state
  const [profileState, setProfileState] = useState({ loading: false, data: null, error: '' });
  const [profileForm, setProfileForm] = useState({
    phone: '',
    preferredContactMethod: 'email',
    vehicleType: 'none',
    maxItemCapacity: '20',
    serviceArea: '',
    availabilityNotes: '',
    isAvailable: true,
  });
  const [profileSaving, setProfileSaving] = useState(false);

  // Admin state
  const [allocationsState, setAllocationsState] = useState({ loading: false, items: [], error: '' });
  const [availableDonations, setAvailableDonations] = useState([]);
  const [openRequests, setOpenRequests] = useState([]);
  const [volunteersState, setVolunteersState] = useState({ loading: false, items: [], error: '' });
  const [allocForm, setAllocForm] = useState({
    donationId: '',
    shelterRequestId: '',
    quantity: '1',
    fulfillmentMode: 'volunteer_pickup',
    note: '',
  });
  const [allocSaving, setAllocSaving] = useState(false);
  const [reconciliation, setReconciliation] = useState(null);
  const [pickupZoneInput, setPickupZoneInput] = useState('Local pickup area');
  const [assignSelections, setAssignSelections] = useState({});

  const loadJobs = useCallback(async () => {
    if (isDonor) return;
    setJobsState((p) => ({ ...p, loading: true, error: '', message: '' }));
    try {
      const data = await apiRequest('/api/pickups?limit=30');
      setJobsState({
        loading: false,
        items: data.pickupJobs || [],
        message: data.message || '',
        error: '',
      });
    } catch (error) {
      setJobsState({ loading: false, items: [], message: '', error: error.message });
    }
  }, [isDonor]);

  const loadVolunteerProfile = useCallback(async () => {
    if (!isVolunteer) return;
    setProfileState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const data = await apiRequest('/api/volunteers/me');
      setProfileState({ loading: false, data: data.profile, error: '' });
      if (data.profile) {
        setProfileForm({
          phone: data.profile.phone || '',
          preferredContactMethod: data.profile.preferredContactMethod || 'email',
          vehicleType: data.profile.vehicleType || 'none',
          maxItemCapacity: String(data.profile.maxItemCapacity ?? 20),
          serviceArea: data.profile.serviceArea || '',
          availabilityNotes: data.profile.availabilityNotes || '',
          isAvailable: Boolean(data.profile.isAvailable),
        });
      }
    } catch (error) {
      setProfileState({ loading: false, data: null, error: error.message });
    }
  }, [isVolunteer]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setAllocationsState((p) => ({ ...p, loading: true, error: '' }));
    setVolunteersState((p) => ({ ...p, loading: true, error: '' }));

    try {
      const [allocRes, donRes, reqRes, volRes] = await Promise.all([
        apiRequest('/api/allocations?limit=30'),
        apiRequest('/api/donations?limit=50'),
        apiRequest('/api/shelter-requests?limit=50'),
        apiRequest('/api/volunteers'),
      ]);

      setAllocationsState({ loading: false, items: allocRes.allocations || [], error: '' });
      const eligibleDonations = (donRes.donations || []).filter(
        (d) => ['available', 'reserved'].includes(d.status) && d.remainingQuantity > 0
      );
      const eligibleRequests = (reqRes.requests || []).filter(
        (r) => ['open', 'partially_fulfilled'].includes(r.status) && r.quantityRemaining > 0
      );
      setAvailableDonations(eligibleDonations);
      setOpenRequests(eligibleRequests);
      setVolunteersState({ loading: false, items: volRes.volunteers || [], error: '' });
    } catch (error) {
      setAllocationsState({ loading: false, items: [], error: error.message });
      setVolunteersState({ loading: false, items: [], error: error.message });
    }
  }, [isAdmin]);

  useEffect(() => {
    loadJobs();
    loadVolunteerProfile();
    loadAdminData();
  }, [loadJobs, loadVolunteerProfile, loadAdminData]);

  async function handleSaveVolunteerProfile(event) {
    event.preventDefault();
    setActionError('');
    setSuccessMessage('');
    setProfileSaving(true);
    try {
      const data = await apiRequest('/api/volunteers/me', {
        method: 'PUT',
        body: {
          ...profileForm,
          maxItemCapacity: Number(profileForm.maxItemCapacity),
        },
      });
      setProfileState({ loading: false, data: data.profile, error: '' });
      setSuccessMessage('Volunteer profile saved.');
      await loadJobs();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleVerifyVolunteer(profileId, verificationStatus) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(profileId);
    try {
      await apiRequest(`/api/volunteers/${profileId}/verification`, {
        method: 'PATCH',
        body: { verificationStatus },
      });
      setSuccessMessage(`Volunteer marked as "${verificationStatus}".`);
      await loadAdminData();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleCreateAllocation(event) {
    event.preventDefault();
    setActionError('');
    setSuccessMessage('');
    setAllocSaving(true);
    try {
      await apiRequest('/api/allocations', {
        method: 'POST',
        body: {
          donationId: allocForm.donationId,
          shelterRequestId: allocForm.shelterRequestId,
          quantity: Number(allocForm.quantity),
          fulfillmentMode: allocForm.fulfillmentMode,
          note: allocForm.note,
        },
      });
      setAllocForm({
        donationId: '',
        shelterRequestId: '',
        quantity: '1',
        fulfillmentMode: 'volunteer_pickup',
        note: '',
      });
      setSuccessMessage('Inventory allocated successfully.');
      await loadAdminData();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setAllocSaving(false);
    }
  }

  async function handleCancelAllocation(allocationId) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(allocationId);
    try {
      await apiRequest(`/api/allocations/${allocationId}/cancel`, {
        method: 'PATCH',
        body: { reason: 'Cancelled by admin.' },
      });
      setSuccessMessage('Allocation cancelled and quantities released.');
      await Promise.all([loadAdminData(), loadJobs()]);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handlePublishPickup(allocationId) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(allocationId);
    try {
      await apiRequest('/api/pickups', {
        method: 'POST',
        body: {
          allocationId,
          pickupZone: pickupZoneInput.trim() || 'Local pickup area',
        },
      });
      setSuccessMessage('Pickup job published for verified volunteers.');
      await Promise.all([loadAdminData(), loadJobs()]);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleReconcile() {
    setActionError('');
    try {
      const data = await apiRequest('/api/allocations/reconcile');
      setReconciliation(data.reconciliation);
    } catch (error) {
      setActionError(error.message);
    }
  }

  async function handleClaimJob(jobId) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(jobId);
    try {
      await apiRequest(`/api/pickups/${jobId}/claim`, { method: 'POST' });
      setSuccessMessage('Pickup job claimed! Authorized donor pickup details are now visible.');
      await loadJobs();
    } catch (error) {
      setActionError(error.message);
      await loadJobs();
    } finally {
      setBusyId('');
    }
  }

  async function handleAssignJob(jobId) {
    const volunteerUserId = assignSelections[jobId];
    if (!volunteerUserId) {
      setActionError('Select a verified volunteer before assigning.');
      return;
    }
    setActionError('');
    setSuccessMessage('');
    setBusyId(jobId);
    try {
      await apiRequest(`/api/pickups/${jobId}/assign`, {
        method: 'PATCH',
        body: { volunteerUserId },
      });
      setSuccessMessage('Pickup job assigned.');
      await loadJobs();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  async function handlePickupStatus(jobId, status) {
    setActionError('');
    setSuccessMessage('');
    setBusyId(jobId);
    try {
      await apiRequest(`/api/pickups/${jobId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setSuccessMessage(`Pickup job updated to "${status}".`);
      await Promise.all([loadJobs(), loadAdminData()]);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId('');
    }
  }

  if (isDonor) {
    return (
      <EmptyState
        icon={Route}
        badgeLabel="Restricted"
        title="Pickup jobs are managed by volunteers and administrators"
        description="Donors can track their own donation status and quantities on the Donations page."
        action={
          <Link to="/donations">
            <Button>Go to Donations</Button>
          </Link>
        }
      />
    );
  }

  const verifiedVolunteers = volunteersState.items.filter(
    (v) => v.verificationStatus === 'verified'
  );
  const selectedDonation = availableDonations.find((d) => d.id === allocForm.donationId);
  const matchingRequests = selectedDonation
    ? openRequests.filter((r) => r.category === selectedDonation.category)
    : openRequests;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Dispatch &amp; Allocation
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Volunteer Pickups
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {isAdmin
              ? 'Allocate real donations to approved shelter requests, verify volunteers, and dispatch pickups.'
              : isVolunteer
                ? 'Manage your volunteer profile, claim open pickups safely, and track collection status.'
                : 'View pickup progress for donations allocated to your shelter.'}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            loadJobs();
            loadVolunteerProfile();
            loadAdminData();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {(isAdmin || isVolunteer) && (
        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {isAdmin && (
            <>
              <Button
                size="sm"
                variant={activeTab === 'allocations' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('allocations')}
              >
                <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Allocations
              </Button>
              <Button
                size="sm"
                variant={activeTab === 'volunteers' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('volunteers')}
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Volunteers
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant={activeTab === 'jobs' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('jobs')}
          >
            <Route className="h-3.5 w-3.5" aria-hidden="true" />
            Pickup Jobs
          </Button>
          {isVolunteer && (
            <Button
              size="sm"
              variant={activeTab === 'profile' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('profile')}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              My Profile
            </Button>
          )}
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

      {/* ADMIN: ALLOCATIONS TAB */}
      {isAdmin && activeTab === 'allocations' && (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Create Inventory Allocation"
              description="Matches real available donations to approved shelter requests with matching categories."
              action={
                <Button variant="secondary" size="sm" onClick={handleReconcile}>
                  Check Inventory Sync
                </Button>
              }
            />

            {reconciliation && (
              <div
                className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs ${
                  reconciliation.inSync
                    ? 'border-forest-200 bg-forest-50 text-forest-800'
                    : 'border-ember-100 bg-ember-50 text-ember-700'
                }`}
              >
                {reconciliation.inSync
                  ? 'Reconciliation passed: all Donation and ShelterRequest counts match active allocations.'
                  : `Drift detected: ${reconciliation.donationMismatches.length} donation mismatch(es), ${reconciliation.requestMismatches.length} request mismatch(es).`}
              </div>
            )}

            <form onSubmit={handleCreateAllocation} className="mt-5 grid gap-4 md:grid-cols-2">
              <Select
                id="alloc-donation"
                label="Available donation *"
                value={allocForm.donationId}
                onChange={(e) =>
                  setAllocForm((p) => ({ ...p, donationId: e.target.value, shelterRequestId: '' }))
                }
                options={[
                  { value: '', label: 'Select a donation...' },
                  ...availableDonations.map((d) => ({
                    value: d.id,
                    label: `${d.donorName} — ${d.category} (${d.remainingQuantity}/${d.quantity} remaining)`,
                  })),
                ]}
              />

              <Select
                id="alloc-request"
                label="Approved shelter request *"
                value={allocForm.shelterRequestId}
                onChange={(e) => setAllocForm((p) => ({ ...p, shelterRequestId: e.target.value }))}
                options={[
                  { value: '', label: 'Select an open request...' },
                  ...matchingRequests.map((r) => ({
                    value: r.id,
                    label: `${r.shelter?.name || 'Shelter'} — ${r.category} (${r.quantityRemaining}/${r.quantityRequested} remaining)`,
                  })),
                ]}
              />

              <Input
                id="alloc-qty"
                type="number"
                min="1"
                step="1"
                label="Quantity to allocate *"
                value={allocForm.quantity}
                onChange={(e) => setAllocForm((p) => ({ ...p, quantity: e.target.value }))}
                required
              />

              <Select
                id="alloc-mode"
                label="Fulfillment mode *"
                value={allocForm.fulfillmentMode}
                onChange={(e) => setAllocForm((p) => ({ ...p, fulfillmentMode: e.target.value }))}
                options={MODE_OPTIONS}
              />

              <Input
                id="alloc-zone"
                label="Pickup zone label (used when publishing pickup job)"
                value={pickupZoneInput}
                onChange={(e) => setPickupZoneInput(e.target.value)}
                placeholder="Generalized neighborhood (no street address)"
              />

              <Input
                id="alloc-note"
                label="Note (optional)"
                value={allocForm.note}
                onChange={(e) => setAllocForm((p) => ({ ...p, note: e.target.value }))}
              />

              <div className="flex justify-end md:col-span-2">
                <Button type="submit" disabled={allocSaving || !allocForm.donationId || !allocForm.shelterRequestId}>
                  {allocSaving ? 'Allocating...' : 'Create Allocation'}
                </Button>
              </div>
            </form>
          </Card>

          {allocationsState.loading ? (
            <Card className="flex justify-center py-10">
              <LoadingSpinner label="Loading allocations..." />
            </Card>
          ) : allocationsState.items.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              badgeLabel="0 allocations"
              title="No allocations recorded yet"
              description="Allocate an available donation to an approved shelter request above."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Donation → Shelter</th>
                      <th className="px-4 py-3">Quantity</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {allocationsState.items.map((a) => {
                      const hasJob = jobsState.items.some((j) => j.allocationId === a.id);
                      const busy = busyId === a.id;
                      return (
                        <tr key={a.id} className="align-top">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-ink">
                              {a.donation?.donorName || 'Donation'} → {a.shelter?.name || 'Shelter'}
                            </p>
                            <p className="text-xs text-ink-muted">{a.category}</p>
                          </td>
                          <td className="px-4 py-3.5 font-medium tabular-nums">{a.quantity}</td>
                          <td className="px-4 py-3.5 text-xs text-ink-secondary">
                            {a.fulfillmentMode === 'volunteer_pickup' ? 'Volunteer Pickup' : 'Donor Drop-off'}
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge variant={STATUS_BADGES[a.status] || 'neutral'} dot>
                              {a.status}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {a.status === 'active' &&
                                a.fulfillmentMode === 'volunteer_pickup' &&
                                !hasJob && (
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => handlePublishPickup(a.id)}
                                  >
                                    Publish Pickup
                                  </Button>
                                )}
                              {a.status === 'active' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => handleCancelAllocation(a.id)}
                                >
                                  Cancel &amp; Release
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

      {/* ADMIN: VOLUNTEERS TAB */}
      {isAdmin && activeTab === 'volunteers' && (
        <Card padding="none">
          <div className="border-b border-border px-5 py-4">
            <CardHeader
              title="Volunteer Profiles"
              description="Verify volunteers before they can view or claim open pickup jobs."
            />
          </div>
          {volunteersState.loading ? (
            <div className="flex justify-center py-10">
              <LoadingSpinner label="Loading volunteers..." />
            </div>
          ) : volunteersState.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-muted">
              No volunteer profiles submitted yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="px-5 py-3">Volunteer</th>
                    <th className="px-4 py-3">Capacity / Area</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {volunteersState.items.map((v) => {
                    const busy = busyId === v.id;
                    return (
                      <tr key={v.id}>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-ink">{v.user?.name || 'Volunteer'}</p>
                          <p className="text-xs text-ink-muted">{v.user?.email}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-ink-secondary">
                          <p>
                            {v.vehicleType} · max {v.maxItemCapacity} items
                          </p>
                          <p className="text-ink-muted">{v.serviceArea || '—'}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant={STATUS_BADGES[v.verificationStatus] || 'neutral'} dot>
                            {v.verificationStatus}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right">
                          <div className="inline-flex gap-1.5">
                            {v.verificationStatus !== 'verified' && (
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => handleVerifyVolunteer(v.id, 'verified')}
                              >
                                Verify
                              </Button>
                            )}
                            {v.verificationStatus === 'verified' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => handleVerifyVolunteer(v.id, 'suspended')}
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
          )}
        </Card>
      )}

      {/* VOLUNTEER: MY PROFILE TAB */}
      {isVolunteer && activeTab === 'profile' && (
        <Card>
          <CardHeader
            title="Volunteer Profile"
            description="Your profile must be verified by an administrator before claiming pickup jobs."
            action={
              profileState.data && (
                <Badge variant={STATUS_BADGES[profileState.data.verificationStatus] || 'neutral'} dot>
                  {profileState.data.verificationStatus}
                </Badge>
              )
            }
          />
          {profileState.loading ? (
            <div className="py-8">
              <LoadingSpinner label="Loading profile..." />
            </div>
          ) : (
            <form onSubmit={handleSaveVolunteerProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
              <Input
                id="vol-phone"
                type="tel"
                label="Phone (optional)"
                value={profileForm.phone}
                onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
              />
              <Select
                id="vol-contact"
                label="Preferred contact"
                value={profileForm.preferredContactMethod}
                onChange={(e) =>
                  setProfileForm((p) => ({ ...p, preferredContactMethod: e.target.value }))
                }
                options={[
                  { value: 'email', label: 'Email' },
                  { value: 'phone', label: 'Phone' },
                ]}
              />
              <Select
                id="vol-vehicle"
                label="Vehicle type"
                value={profileForm.vehicleType}
                onChange={(e) => setProfileForm((p) => ({ ...p, vehicleType: e.target.value }))}
                options={VEHICLE_OPTIONS}
              />
              <Input
                id="vol-capacity"
                type="number"
                min="1"
                max="500"
                step="1"
                label="Max item capacity"
                value={profileForm.maxItemCapacity}
                onChange={(e) => setProfileForm((p) => ({ ...p, maxItemCapacity: e.target.value }))}
              />
              <Input
                id="vol-area"
                label="Service area (general zone)"
                value={profileForm.serviceArea}
                onChange={(e) => setProfileForm((p) => ({ ...p, serviceArea: e.target.value }))}
                className="sm:col-span-2"
              />
              <Textarea
                id="vol-notes"
                label="Availability notes (optional)"
                value={profileForm.availabilityNotes}
                onChange={(e) =>
                  setProfileForm((p) => ({ ...p, availabilityNotes: e.target.value }))
                }
                className="sm:col-span-2"
              />
              <label className="flex items-center gap-2 text-xs font-medium text-ink sm:col-span-2">
                <input
                  type="checkbox"
                  checked={profileForm.isAvailable}
                  onChange={(e) => setProfileForm((p) => ({ ...p, isAvailable: e.target.checked }))}
                />
                Available to accept pickup jobs
              </label>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" disabled={profileSaving}>
                  {profileSaving ? 'Saving...' : 'Save Volunteer Profile'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* PICKUP JOBS TAB */}
      {(activeTab === 'jobs' || isManager) && (
        <div className="space-y-4">
          {isVolunteer && jobsState.message && (
            <div className="flex items-start gap-2.5 rounded-xl border border-ember-100 bg-ember-50/70 px-4 py-3 text-xs text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-ember-600" aria-hidden="true" />
              <p>{jobsState.message}</p>
            </div>
          )}

          {isVolunteer && !jobsState.message && (
            <div className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50/70 px-4 py-3 text-xs text-ink">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
              <p>
                Open jobs show only the generalized pickup zone and quantity. Donor contact details
                and street addresses are unlocked only while you are actively assigned to a job.
              </p>
            </div>
          )}

          {jobsState.loading ? (
            <Card className="flex justify-center py-12">
              <LoadingSpinner label="Loading pickup jobs..." />
            </Card>
          ) : jobsState.error ? (
            <Card className="border-ember-100 bg-ember-50/70 text-xs text-ember-700">
              {jobsState.error}
            </Card>
          ) : jobsState.items.length === 0 ? (
            <EmptyState
              icon={Route}
              badgeLabel="0 pickup jobs"
              title="No pickup jobs available"
              description={
                isManager
                  ? 'No pickup jobs are currently linked to your shelter.'
                  : isVolunteer
                    ? 'No eligible pickup jobs are open right now. Verified volunteers see claimable jobs here once published.'
                    : 'No pickup jobs are stored yet. Publish one from an active allocation on the Allocations tab.'
              }
              action={
                isAdmin ? (
                  <Button variant="secondary" onClick={() => setActiveTab('allocations')}>
                    View Allocations
                  </Button>
                ) : null
              }
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-5 py-3">Pickup Zone / Destination</th>
                      <th className="px-4 py-3">Items</th>
                      <th className="px-4 py-3">Volunteer</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {jobsState.items.map((job) => {
                      const busy = busyId === job.id;
                      const isMine = job.assignedVolunteerId === user?.id;
                      return (
                        <tr key={job.id} className="align-top">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-ink">
                              {job.pickupZone} → {job.shelter?.name || 'Shelter'}
                            </p>
                            {!job.privacyRedacted && job.pickupDetails && (
                              <div className="mt-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] text-ink-secondary">
                                <p className="font-medium text-ink">{job.pickupDetails.donorName}</p>
                                <p>{job.pickupDetails.pickupAddress || 'No address provided'}</p>
                                <p>
                                  {job.pickupDetails.contactPhone || '—'} ·{' '}
                                  {job.pickupDetails.contactEmail || '—'}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs tabular-nums">
                            <p className="font-medium text-ink">{job.allocation?.quantity ?? '—'}</p>
                            <p className="text-ink-muted">{job.allocation?.category}</p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-ink-secondary">
                            {job.assignedVolunteer?.name || 'Unassigned'}
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge variant={STATUS_BADGES[job.status] || 'neutral'} dot>
                              {job.status.replace('_', ' ')}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {isVolunteer && job.status === 'open' && (
                                <Button size="sm" disabled={busy} onClick={() => handleClaimJob(job.id)}>
                                  Claim Job
                                </Button>
                              )}
                              {isVolunteer && isMine && ['accepted', 'assigned'].includes(job.status) && (
                                <>
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => handlePickupStatus(job.id, 'en_route_pickup')}
                                  >
                                    Start Pickup
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => handlePickupStatus(job.id, 'open')}
                                  >
                                    Release
                                  </Button>
                                </>
                              )}
                              {isVolunteer && isMine && job.status === 'en_route_pickup' && (
                                <Button
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => handlePickupStatus(job.id, 'picked_up')}
                                >
                                  Mark Picked Up
                                </Button>
                              )}
                              {isAdmin && !['picked_up', 'cancelled'].includes(job.status) && (
                                <div className="inline-flex items-center gap-1.5">
                                  <select
                                    aria-label="Assign verified volunteer"
                                    value={assignSelections[job.id] || ''}
                                    onChange={(e) =>
                                      setAssignSelections((p) => ({ ...p, [job.id]: e.target.value }))
                                    }
                                    className="h-8 rounded-lg border border-border-strong bg-surface px-2 text-xs"
                                  >
                                    <option value="">Assign volunteer...</option>
                                    {verifiedVolunteers.map((v) => (
                                      <option key={v.id} value={v.userId}>
                                        {v.user?.name} (max {v.maxItemCapacity})
                                      </option>
                                    ))}
                                  </select>
                                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => handleAssignJob(job.id)}>
                                    Assign
                                  </Button>
                                </div>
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
    </div>
  );
}
