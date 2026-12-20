import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  X,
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

const CATEGORY_OPTIONS = [
  { value: 'blankets', label: 'Blankets' },
  { value: 'jackets', label: 'Jackets' },
  { value: 'winter_essentials', label: 'Other Winter Essentials' },
];

const CONDITION_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'gently_used', label: 'Gently Used' },
  { value: 'good', label: 'Good Condition' },
];

const PREFERENCE_OPTIONS = [
  { value: 'dropoff', label: 'Drop-off' },
  { value: 'pickup', label: 'Pickup Required' },
];

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'available', label: 'Available' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'collected', label: 'Collected' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const CATEGORY_FILTER_OPTIONS = [
  { value: '', label: 'All categories' },
  ...CATEGORY_OPTIONS,
];

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_OPTIONS.map((o) => [o.value, o.label]));
const CONDITION_LABELS = Object.fromEntries(CONDITION_OPTIONS.map((o) => [o.value, o.label]));

const STATUS_BADGE_VARIANTS = {
  available: 'forest',
  reserved: 'ember',
  collected: 'neutral',
  delivered: 'success',
  cancelled: 'outline',
};

const ADMIN_TRANSITIONS = {
  available: ['reserved', 'cancelled'],
  reserved: ['available', 'collected', 'cancelled'],
  collected: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitialFormState(user) {
  return {
    donorName: user?.name || '',
    contactEmail: user?.email || '',
    contactPhone: '',
    category: 'blankets',
    quantity: '1',
    condition: 'gently_used',
    fulfillmentPreference: 'dropoff',
    pickupAddress: '',
    includeCoordinates: false,
    latitude: '',
    longitude: '',
    notes: '',
  };
}

export function DonationsPage() {
  const { user } = useAuth();
  const canCreate = user?.role === 'donor' || user?.role === 'admin';
  const isAdmin = user?.role === 'admin';

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(() => getInitialFormState(user));
  const [formErrors, setFormErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    category: '',
    status: '',
    page: 1,
  });

  const [donationsState, setDonationsState] = useState({
    loading: true,
    items: [],
    pagination: null,
    scope: 'own',
    error: '',
    errorCode: '',
  });

  const [updatingId, setUpdatingId] = useState('');
  const [actionError, setActionError] = useState('');

  const fetchDonations = useCallback(async () => {
    setDonationsState((prev) => ({ ...prev, loading: true, error: '', errorCode: '' }));
    try {
      const params = new URLSearchParams();
      params.set('page', String(filters.page));
      params.set('limit', '10');
      if (filters.category) params.set('category', filters.category);
      if (filters.status) params.set('status', filters.status);
      if (filters.search) params.set('search', filters.search);

      const data = await apiRequest(`/api/donations?${params.toString()}`);
      setDonationsState({
        loading: false,
        items: data.donations || [],
        pagination: data.pagination || null,
        scope: data.scope || 'own',
        error: '',
        errorCode: '',
      });
    } catch (error) {
      setDonationsState({
        loading: false,
        items: [],
        pagination: null,
        scope: 'own',
        error: error.message || 'Unable to load donations.',
        errorCode: error.code || '',
      });
    }
  }, [filters]);

  useEffect(() => {
    fetchDonations();
  }, [fetchDonations]);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      donorName: prev.donorName || user?.name || '',
      contactEmail: prev.contactEmail || user?.email || '',
    }));
  }, [user]);

  function handleFormChange(field, value) {
    setForm((prev) => ({
      ...prev,
      [field]: value,
      ...(field === 'fulfillmentPreference' && value === 'dropoff' ? { pickupAddress: '' } : {}),
    }));
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    setFormError('');
    setFormErrors({});
    setSuccessMessage('');
    setSubmitting(true);

    try {
      const payload = {
        donorName: form.donorName,
        contactEmail: form.contactEmail,
        contactPhone: form.contactPhone,
        category: form.category,
        quantity: Number(form.quantity),
        condition: form.condition,
        fulfillmentPreference: form.fulfillmentPreference,
        pickupAddress: form.fulfillmentPreference === 'pickup' ? form.pickupAddress : '',
        notes: form.notes,
      };

      if (form.fulfillmentPreference === 'pickup' && form.includeCoordinates) {
        payload.location = {
          type: 'Point',
          coordinates: [Number(form.longitude), Number(form.latitude)],
        };
        payload.locationMeta = {
          formattedAddress: form.pickupAddress,
          provider: 'manual',
          precision: 'user_provided',
          verifiedByUser: true,
        };
      }

      const data = await apiRequest('/api/donations', {
        method: 'POST',
        body: payload,
      });

      setSuccessMessage(
        `Donation recorded: ${data.donation.quantity} ${CATEGORY_LABELS[data.donation.category] || data.donation.category} (status: ${data.donation.status}).`
      );
      setForm(getInitialFormState(user));
      setShowForm(false);
      setFilters((prev) => ({ ...prev, page: 1 }));
      await fetchDonations();
    } catch (error) {
      setFormError(error.message || 'Unable to record donation.');
      if (error.details?.fieldErrors) {
        setFormErrors(error.details.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    setFilters((prev) => ({ ...prev, search: searchInput.trim(), page: 1 }));
  }

  function handleResetFilters() {
    setSearchInput('');
    setFilters({ search: '', category: '', status: '', page: 1 });
  }

  async function handleStatusChange(donationId, nextStatus) {
    setActionError('');
    setSuccessMessage('');
    setUpdatingId(donationId);

    try {
      const data = await apiRequest(`/api/donations/${donationId}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setSuccessMessage(`Donation status updated to "${data.donation.status}".`);
      await fetchDonations();
    } catch (error) {
      setActionError(error.message || 'Failed to update donation status.');
    } finally {
      setUpdatingId('');
    }
  }

  const hasActiveFilters = Boolean(filters.search || filters.category || filters.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Supply Intake
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Donations</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Register, filter, and manage real winter donations stored in MongoDB.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={fetchDonations} disabled={donationsState.loading}>
            <RefreshCw
              className={`h-3.5 w-3.5 ${donationsState.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
          {canCreate && (
            <Button
              onClick={() => {
                setShowForm((prev) => !prev);
                setFormError('');
                setFormErrors({});
              }}
            >
              {showForm ? (
                <>
                  <X className="h-4 w-4" aria-hidden="true" />
                  Close Form
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Log Donation
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Role privacy banner */}
      {donationsState.scope === 'redacted' && !donationsState.error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50/70 px-4 py-3 text-xs text-ink">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
          <p>
            You are viewing donations in privacy-redacted mode for your role ({user?.role}). Private
            donor email addresses, phone numbers, and pickup addresses are hidden.
          </p>
        </div>
      )}

      {/* Feedback alerts */}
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

      {/* Donation creation form */}
      {canCreate && showForm && (
        <Card>
          <CardHeader
            title="Register a Winter Donation"
            description="All fields are validated server-side and persisted to MongoDB."
          />

          <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-ember-100 bg-ember-50 px-3 py-2.5 text-xs text-ember-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                id="donation-donor-name"
                label="Donor name *"
                value={form.donorName}
                onChange={(event) => handleFormChange('donorName', event.target.value)}
                error={formErrors.donorName}
                placeholder="Name or community group"
                required
              />

              <Select
                id="donation-category"
                label="Item category *"
                options={CATEGORY_OPTIONS}
                value={form.category}
                onChange={(event) => handleFormChange('category', event.target.value)}
                error={formErrors.category}
              />

              <Input
                id="donation-quantity"
                type="number"
                min="1"
                max="500"
                step="1"
                label="Quantity (items) *"
                value={form.quantity}
                onChange={(event) => handleFormChange('quantity', event.target.value)}
                error={formErrors.quantity}
                required
              />

              <Select
                id="donation-condition"
                label="Condition *"
                options={CONDITION_OPTIONS}
                value={form.condition}
                onChange={(event) => handleFormChange('condition', event.target.value)}
                error={formErrors.condition}
              />

              <Select
                id="donation-preference"
                label="Fulfillment preference *"
                options={PREFERENCE_OPTIONS}
                value={form.fulfillmentPreference}
                onChange={(event) => handleFormChange('fulfillmentPreference', event.target.value)}
                error={formErrors.fulfillmentPreference}
              />

              <Input
                id="donation-phone"
                type="tel"
                label="Contact phone (optional)"
                value={form.contactPhone}
                onChange={(event) => handleFormChange('contactPhone', event.target.value)}
                error={formErrors.contactPhone}
                placeholder="+91 98765 43210"
              />

              <Input
                id="donation-email"
                type="email"
                label="Contact email (optional)"
                value={form.contactEmail}
                onChange={(event) => handleFormChange('contactEmail', event.target.value)}
                error={formErrors.contactEmail}
                placeholder="donor@example.com"
                className="sm:col-span-2"
              />

              {form.fulfillmentPreference === 'pickup' && (
                <>
                  <Input
                    id="donation-address"
                    label="Pickup address *"
                    value={form.pickupAddress}
                    onChange={(event) => handleFormChange('pickupAddress', event.target.value)}
                    error={formErrors.pickupAddress}
                    hint="Stored privately; never sent to public geocoding services automatically."
                    placeholder="Street, neighborhood, landmark"
                    className="sm:col-span-2"
                    required
                  />
                  <div className="space-y-3 rounded-lg border border-border bg-canvas/60 p-3 sm:col-span-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={form.includeCoordinates}
                        onChange={(event) =>
                          handleFormChange('includeCoordinates', event.target.checked)
                        }
                      />
                      Include verified pickup coordinates (optional — real values only; [0, 0] is rejected)
                    </label>
                    {form.includeCoordinates && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          id="donation-lat"
                          type="number"
                          step="any"
                          min="-90"
                          max="90"
                          label="Latitude (-90 to 90)"
                          value={form.latitude}
                          onChange={(event) => handleFormChange('latitude', event.target.value)}
                          error={formErrors.location}
                        />
                        <Input
                          id="donation-lng"
                          type="number"
                          step="any"
                          min="-180"
                          max="180"
                          label="Longitude (-180 to 180)"
                          value={form.longitude}
                          onChange={(event) => handleFormChange('longitude', event.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              <Textarea
                id="donation-notes"
                label="Notes (optional)"
                value={form.notes}
                onChange={(event) => handleFormChange('notes', event.target.value)}
                error={formErrors.notes}
                placeholder="Sizes, packing notes, preferred pickup hours..."
                className="sm:col-span-2"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setFormError('');
                  setFormErrors({});
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving donation...' : 'Submit Donation'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Search & filters */}
      <Card padding="compact">
        <form onSubmit={handleSearchSubmit} className="grid gap-3 md:grid-cols-4 md:items-end">
          <div className="md:col-span-2">
            <Input
              id="donations-search"
              label="Search donations"
              placeholder="Search donor name or notes..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <Select
            id="donations-category-filter"
            label="Category"
            options={CATEGORY_FILTER_OPTIONS}
            value={filters.category}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, category: event.target.value, page: 1 }))
            }
          />

          <Select
            id="donations-status-filter"
            label="Status"
            options={STATUS_FILTER_OPTIONS}
            value={filters.status}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, status: event.target.value, page: 1 }))
            }
          />

          <div className="flex items-center gap-2 md:col-span-4 md:justify-end">
            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
                Clear filters
              </Button>
            )}
            <Button type="submit" variant="secondary" size="sm">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Apply search
            </Button>
          </div>
        </form>
      </Card>

      {/* Donations list / states */}
      {donationsState.loading ? (
        <Card className="flex items-center justify-center py-12">
          <LoadingSpinner label="Loading donations from database..." />
        </Card>
      ) : donationsState.error ? (
        <Card className="border-ember-100 bg-ember-50/70">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-ember-600" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">
                {donationsState.errorCode === 'DATABASE_UNAVAILABLE'
                  ? 'Database unavailable'
                  : 'Unable to load donations'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                {donationsState.error}
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={fetchDonations}>
                Try again
              </Button>
            </div>
          </div>
        </Card>
      ) : donationsState.items.length === 0 ? (
        <EmptyState
          icon={Package}
          badgeLabel="0 matching records"
          title={hasActiveFilters ? 'No donations match your filters' : 'No donations recorded yet'}
          description={
            hasActiveFilters
              ? 'Try clearing or adjusting your search, category, or status filters.'
              : canCreate
                ? 'Submit your first blanket or jacket donation to persist it in the database.'
                : 'No donations are currently stored in the database.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={handleResetFilters}>
                Clear filters
              </Button>
            ) : (
              canCreate && (
                <Button onClick={() => setShowForm(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Log Donation
                </Button>
              )
            )
          }
        />
      ) : (
        <Card padding="none">
          <div className="border-b border-border px-5 py-4 sm:px-6">
            <CardHeader
              title="Recorded Donations"
              description={`Showing ${donationsState.items.length} of ${donationsState.pagination?.total ?? donationsState.items.length} persisted record(s).`}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="px-5 py-3 sm:px-6">Donor / Category</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Condition</th>
                  <th className="px-4 py-3">Fulfillment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Recorded</th>
                  <th className="px-5 py-3 text-right sm:px-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {donationsState.items.map((donation) => {
                  const isBusy = updatingId === donation.id;
                  const canDonorCancel =
                    user?.role === 'donor' &&
                    donation.donorId === user.id &&
                    donation.status === 'available';
                  const adminOptions = isAdmin ? ADMIN_TRANSITIONS[donation.status] || [] : [];

                  return (
                    <tr key={donation.id} className="align-top transition-colors hover:bg-canvas/40">
                      <td className="px-5 py-3.5 sm:px-6">
                        <p className="font-medium text-ink">{donation.donorName}</p>
                        <p className="mt-0.5 text-xs text-ink-secondary">
                          {CATEGORY_LABELS[donation.category] || donation.category}
                        </p>
                        {!donation.privacyRedacted && donation.pickupAddress && (
                          <p className="mt-1 text-[11px] text-ink-muted">
                            Pickup: {donation.pickupAddress}
                          </p>
                        )}
                        {donation.notes && (
                          <p className="mt-1 max-w-xs text-[11px] text-ink-muted">
                            {donation.notes}
                          </p>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-ink tabular-nums">
                        {donation.quantity}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-secondary">
                        {CONDITION_LABELS[donation.condition] || donation.condition}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-xs capitalize text-ink-secondary">
                        {donation.fulfillmentPreference === 'dropoff' ? 'Drop-off' : 'Pickup'}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Badge variant={STATUS_BADGE_VARIANTS[donation.status] || 'neutral'} dot>
                          {donation.status}
                        </Badge>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-muted tabular-nums">
                        {formatDate(donation.createdAt)}
                      </td>

                      <td className="whitespace-nowrap px-5 py-3.5 text-right sm:px-6">
                        {canDonorCancel ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(donation.id, 'cancelled')}
                          >
                            {isBusy ? 'Updating...' : 'Cancel'}
                          </Button>
                        ) : adminOptions.length > 0 ? (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {adminOptions.map((nextStatus) => (
                              <Button
                                key={nextStatus}
                                variant="secondary"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => handleStatusChange(donation.id, nextStatus)}
                              >
                                Mark {nextStatus}
                              </Button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {donationsState.pagination && donationsState.pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 sm:px-6">
              <p className="text-xs text-ink-muted tabular-nums">
                Page {donationsState.pagination.page} of {donationsState.pagination.totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!donationsState.pagination.hasPrevPage}
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))
                  }
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!donationsState.pagination.hasNextPage}
                  onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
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
  );
}
