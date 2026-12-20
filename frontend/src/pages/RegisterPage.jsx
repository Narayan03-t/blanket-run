import { AlertCircle, Building2, Info, Package, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, Card, Input, LoadingSpinner, Textarea } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../lib/api.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[0-9+\-()\s]{7,25}$/;

export function RegisterPage() {
  const { register, isAuthenticated, loading: authLoading, serviceError } = useAuth();
  const navigate = useNavigate();
  const onboardingInProgressRef = useRef(false);

  const [role, setRole] = useState('donor');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Shelter profile fields (used when role === 'shelter_manager')
  const [shelterName, setShelterName] = useState('');
  const [registrationCode, setRegistrationCode] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [shelterAddress, setShelterAddress] = useState('');
  const [operatingHours, setOperatingHours] = useState('');
  const [capacity, setCapacity] = useState('');
  const [dropOffInstructions, setDropOffInstructions] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const isShelterManager = role === 'shelter_manager';

  if (authLoading) {
    return (
      <Card className="mx-auto max-w-md py-12 text-center">
        <LoadingSpinner label="Restoring session..." />
      </Card>
    );
  }

  if (isAuthenticated && !onboardingInProgressRef.current) {
    return (
      <Navigate
        to={isShelterManager ? '/shelter-requests' : '/donations'}
        replace
      />
    );
  }

  function clearFieldError(field) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  }

  function validateForm() {
    const nextErrors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      nextErrors.name = 'Name must be at least 2 characters long.';
    } else if (trimmedName.length > 100) {
      nextErrors.name = 'Name must be 100 characters or fewer.';
    }

    if (!trimmedEmail) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }

    if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters long.';
    } else if (password.length > 128) {
      nextErrors.password = 'Password must be 128 characters or fewer.';
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      nextErrors.password = 'Password must include at least one letter and one number.';
    }

    if (isShelterManager) {
      const trimmedShelterName = shelterName.trim();
      const trimmedAddress = shelterAddress.trim();
      const trimmedContactEmail = contactEmail.trim().toLowerCase();
      const trimmedContactPhone = contactPhone.trim();

      if (trimmedShelterName.length < 2) {
        nextErrors.shelterName = 'Shelter name must be at least 2 characters long.';
      } else if (trimmedShelterName.length > 140) {
        nextErrors.shelterName = 'Shelter name must be 140 characters or fewer.';
      }

      if (trimmedAddress.length < 5) {
        nextErrors.shelterAddress = 'Physical address must be at least 5 characters long.';
      } else if (trimmedAddress.length > 240) {
        nextErrors.shelterAddress = 'Physical address must be 240 characters or fewer.';
      }

      if (registrationCode.trim().length > 60) {
        nextErrors.registrationCode = 'Registration code must be 60 characters or fewer.';
      }

      if (trimmedContactEmail && !EMAIL_REGEX.test(trimmedContactEmail)) {
        nextErrors.contactEmail = 'Enter a valid contact email address.';
      }

      if (trimmedContactPhone && !PHONE_REGEX.test(trimmedContactPhone)) {
        nextErrors.contactPhone = 'Enter a valid contact phone number.';
      }

      if (operatingHours.trim().length > 200) {
        nextErrors.operatingHours = 'Operating hours must be 200 characters or fewer.';
      }

      if (dropOffInstructions.trim().length > 500) {
        nextErrors.dropOffInstructions = 'Drop-off instructions must be 500 characters or fewer.';
      }

      if (capacity.trim() !== '') {
        const parsedCapacity = Number(capacity);
        if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 10000) {
          nextErrors.capacity = 'Capacity must be a whole number between 1 and 10,000.';
        }
      }
    }

    return nextErrors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setFieldErrors({});

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setError('Please review the highlighted fields before continuing.');
      return;
    }

    setSubmitting(true);
    onboardingInProgressRef.current = isShelterManager;

    try {
      await register({ name: name.trim(), email: email.trim(), password, role });

      if (!isShelterManager) {
        navigate('/donations', { replace: true });
        return;
      }

      // Reuse the existing authenticated shelter creation endpoint (CSRF + pending status + AuditLog).
      const shelterPayload = {
        name: shelterName.trim(),
        address: shelterAddress.trim(),
        registrationCode: registrationCode.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        operatingHours: operatingHours.trim(),
        dropOffInstructions: dropOffInstructions.trim(),
        ...(capacity.trim() !== '' ? { capacity: Number(capacity) } : {}),
      };

      try {
        await apiRequest('/api/shelters', {
          method: 'POST',
          body: shelterPayload,
        });
        onboardingInProgressRef.current = false;
        navigate('/shelter-requests', {
          replace: true,
          state: {
            openProfileTab: true,
            onboardingMessage:
              'Account and shelter profile submitted. Your shelter is pending administrator verification before you can submit supply requests.',
          },
        });
      } catch (shelterErr) {
        onboardingInProgressRef.current = false;
        navigate('/shelter-requests', {
          replace: true,
          state: {
            openProfileTab: true,
            onboardingError: `Your Shelter Manager account was created, but the shelter profile could not be saved: ${shelterErr.message || 'Please complete it below and submit for verification.'}`,
          },
        });
      }
    } catch (err) {
      onboardingInProgressRef.current = false;
      setError(err.message || 'Unable to create your account right now.');
      if (err.details?.fieldErrors) {
        setFieldErrors(err.details.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`mx-auto py-4 sm:py-8 ${isShelterManager ? 'max-w-xl' : 'max-w-md'}`}>
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
          Account Registration
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Create account</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Register as a Donor or Shelter Manager. Administrator and Volunteer accounts are assigned
          by administrators only.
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

      <Card>
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-ember-100 bg-ember-50 px-3 py-2.5 text-xs text-ember-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Public role selector (never offers admin or volunteer) */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-ink">Account type *</legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                  !isShelterManager
                    ? 'border-forest-700 bg-forest-50/70'
                    : 'border-border bg-surface hover:bg-canvas'
                }`}
              >
                <input
                  type="radio"
                  name="account-role"
                  value="donor"
                  checked={!isShelterManager}
                  onChange={() => {
                    setRole('donor');
                    setError('');
                    setFieldErrors({});
                  }}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Package className="h-3.5 w-3.5 text-forest-800" aria-hidden="true" />
                    Donor
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-ink-muted">
                    Log blankets, jackets, and winter essentials for pickup or drop-off.
                  </span>
                </span>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                  isShelterManager
                    ? 'border-forest-700 bg-forest-50/70'
                    : 'border-border bg-surface hover:bg-canvas'
                }`}
              >
                <input
                  type="radio"
                  name="account-role"
                  value="shelter_manager"
                  checked={isShelterManager}
                  onChange={() => {
                    setRole('shelter_manager');
                    setError('');
                    setFieldErrors({});
                  }}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Building2 className="h-3.5 w-3.5 text-forest-800" aria-hidden="true" />
                    Shelter Manager
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-ink-muted">
                    Register a shelter profile and request supplies once verified.
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {/* Account credentials */}
          <div className="space-y-4">
            <Input
              id="register-name"
              type="text"
              label="Full name *"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearFieldError('name');
              }}
              error={fieldErrors.name}
              required
            />

            <Input
              id="register-email"
              type="email"
              label="Email address *"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                clearFieldError('email');
              }}
              error={fieldErrors.email}
              required
            />

            <Input
              id="register-password"
              type="password"
              label="Password *"
              autoComplete="new-password"
              placeholder="At least 8 characters with a letter and number"
              hint="Use a unique password of 8–128 characters including letters and numbers."
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                clearFieldError('password');
              }}
              error={fieldErrors.password}
              required
            />
          </div>

          {/* Shelter profile fields when Shelter Manager is selected */}
          {isShelterManager && (
            <div className="space-y-4 border-t border-border pt-5">
              <div className="flex items-start gap-2.5 rounded-lg border border-forest-200 bg-forest-50/70 px-3.5 py-2.5 text-xs text-ink">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
                <p>
                  New shelter profiles start as <strong>pending verification</strong>. Supply
                  requests can only be submitted after an administrator verifies your shelter.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  id="register-shelter-name"
                  type="text"
                  label="Shelter name *"
                  placeholder="Community Winter Shelter"
                  value={shelterName}
                  onChange={(event) => {
                    setShelterName(event.target.value);
                    clearFieldError('shelterName');
                  }}
                  error={fieldErrors.shelterName}
                  required
                />

                <Input
                  id="register-shelter-code"
                  type="text"
                  label="Registration code (optional)"
                  placeholder="NGO / shelter ID"
                  value={registrationCode}
                  onChange={(event) => {
                    setRegistrationCode(event.target.value);
                    clearFieldError('registrationCode');
                  }}
                  error={fieldErrors.registrationCode}
                />

                <Input
                  id="register-shelter-address"
                  type="text"
                  label="Physical address (private) *"
                  placeholder="Street address, city"
                  hint="Hidden from public views and unauthorized roles."
                  value={shelterAddress}
                  onChange={(event) => {
                    setShelterAddress(event.target.value);
                    clearFieldError('shelterAddress');
                  }}
                  error={fieldErrors.shelterAddress}
                  className="sm:col-span-2"
                  required
                />

                <Input
                  id="register-shelter-email"
                  type="email"
                  label="Shelter contact email (private)"
                  placeholder="shelter@example.org"
                  value={contactEmail}
                  onChange={(event) => {
                    setContactEmail(event.target.value);
                    clearFieldError('contactEmail');
                  }}
                  error={fieldErrors.contactEmail}
                />

                <Input
                  id="register-shelter-phone"
                  type="tel"
                  label="Shelter contact phone (private)"
                  placeholder="+91 98765 43210"
                  value={contactPhone}
                  onChange={(event) => {
                    setContactPhone(event.target.value);
                    clearFieldError('contactPhone');
                  }}
                  error={fieldErrors.contactPhone}
                />

                <Input
                  id="register-shelter-hours"
                  type="text"
                  label="Operating hours (optional)"
                  placeholder="e.g., Daily 9:00 AM – 8:00 PM"
                  value={operatingHours}
                  onChange={(event) => {
                    setOperatingHours(event.target.value);
                    clearFieldError('operatingHours');
                  }}
                  error={fieldErrors.operatingHours}
                />

                <Input
                  id="register-shelter-capacity"
                  type="number"
                  min="1"
                  max="10000"
                  step="1"
                  label="Capacity (optional)"
                  placeholder="e.g., 80"
                  value={capacity}
                  onChange={(event) => {
                    setCapacity(event.target.value);
                    clearFieldError('capacity');
                  }}
                  error={fieldErrors.capacity}
                />

                <Textarea
                  id="register-shelter-instructions"
                  label="Drop-off instructions (private, optional)"
                  placeholder="Gate or loading-area instructions for verified deliveries"
                  value={dropOffInstructions}
                  onChange={(event) => {
                    setDropOffInstructions(event.target.value);
                    clearFieldError('dropOffInstructions');
                  }}
                  error={fieldErrors.dropOffInstructions}
                  className="sm:col-span-2"
                />
              </div>
            </div>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {submitting
              ? isShelterManager
                ? 'Creating account & shelter...'
                : 'Creating account...'
              : isShelterManager
                ? 'Create Shelter Manager account'
                : 'Create donor account'}
          </Button>
        </form>

        <p className="mt-5 border-t border-border pt-4 text-center text-xs text-ink-secondary">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-forest-800 hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
