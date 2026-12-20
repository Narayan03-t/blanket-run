const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PUBLIC_REGISTER_ROLES = ['donor', 'shelter_manager'];

export function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 254 && EMAIL_REGEX.test(email);
}

export function validateRegisterInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const name = typeof source.name === 'string' ? source.name.trim() : '';
  const email = normalizeEmail(source.email);
  const password = typeof source.password === 'string' ? source.password : '';

  if (name.length < 2) {
    errors.name = 'Name must be at least 2 characters long.';
  } else if (name.length > 100) {
    errors.name = 'Name must be 100 characters or fewer.';
  }

  if (!email) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (password.length < 8) {
    errors.password = 'Password must be at least 8 characters long.';
  } else if (password.length > 128) {
    errors.password = 'Password must be 128 characters or fewer.';
  } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.password = 'Password must include at least one letter and one number.';
  }

  const hasErrors = Object.keys(errors).length > 0;
  const requestedRole =
    typeof source.role === 'string' ? source.role.trim().toLowerCase() : '';
  // Explicitly allow only public self-registration roles; admin/volunteer/unknown fall back to donor.
  const role = PUBLIC_REGISTER_ROLES.includes(requestedRole) ? requestedRole : 'donor';

  return {
    valid: !hasErrors,
    errors,
    data: {
      name,
      email,
      password,
      role,
    },
  };
}

export function validateLoginInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const email = normalizeEmail(source.email);
  const password = typeof source.password === 'string' ? source.password : '';

  if (!email || !isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Password is required.';
  } else if (password.length > 128) {
    errors.password = 'Password is invalid.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { email, password },
  };
}
