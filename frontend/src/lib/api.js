const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

// Keep CSRF token strictly in memory — never persist tokens in localStorage or sessionStorage.
let inMemoryCsrfToken = '';
let unauthorizedHandler = null;

const AUTH_EXEMPT_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
]);

export function setCsrfToken(token) {
  inMemoryCsrfToken = typeof token === 'string' ? token : '';
}

export function clearCsrfToken() {
  inMemoryCsrfToken = '';
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', details = undefined } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, headers = {}, signal } = options;
  const upperMethod = method.toUpperCase();

  const requestHeaders = { ...headers };

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  if (STATE_CHANGING_METHODS.has(upperMethod) && inMemoryCsrfToken) {
    requestHeaders['X-CSRF-Token'] = inMemoryCsrfToken;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: upperMethod,
      credentials: 'include',
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError('Unable to reach the backend API. Confirm the server is running.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const apiError = data?.error;
    const errorObj = new ApiError(apiError?.message || `Request failed with HTTP ${response.status}.`, {
      status: response.status,
      code: apiError?.code || 'REQUEST_FAILED',
      details: apiError?.details,
    });

    const normalizedPath = path.split('?')[0];
    if (
      response.status === 401 &&
      unauthorizedHandler &&
      !AUTH_EXEMPT_PATHS.has(normalizedPath)
    ) {
      unauthorizedHandler(errorObj);
    }

    throw errorObj;
  }

  return data;
}
