import dotenv from 'dotenv';

dotenv.config();

const parsePositiveInt = (value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
};

const parseBoolean = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return fallback;
};

const parseOrigins = (value, fallback) => {
  if (!value || !value.trim()) {
    return [fallback];
  }
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

export const env = {
  nodeEnv,
  isProduction,
  port: parsePositiveInt(process.env.PORT, 5000, { min: 1, max: 65535 }),
  clientOrigins: parseOrigins(process.env.CLIENT_ORIGIN, 'http://localhost:5173'),
  mongoUri: process.env.MONGODB_URI ? process.env.MONGODB_URI.trim() : '',
  sessionCookieName: process.env.SESSION_COOKIE_NAME?.trim() || 'br_session',
  sessionTtlHours: parsePositiveInt(process.env.SESSION_TTL_HOURS, 24, { min: 1, max: 168 }),
  cookieSecure: parseBoolean(process.env.COOKIE_SECURE, isProduction),
  cookieSameSite: process.env.COOKIE_SAME_SITE?.trim().toLowerCase() || 'lax',
  bcryptSaltRounds: parsePositiveInt(process.env.BCRYPT_SALT_ROUNDS, 12, { min: 10, max: 15 }),
  authRateLimitWindowMs: parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000, {
    min: 1000,
    max: 24 * 60 * 60 * 1000,
  }),
  loginRateLimitMax: parsePositiveInt(process.env.LOGIN_RATE_LIMIT_MAX, 10, { min: 1, max: 200 }),
  registerRateLimitMax: parsePositiveInt(process.env.REGISTER_RATE_LIMIT_MAX, 10, {
    min: 1,
    max: 200,
  }),
  maxDonationQuantity: parsePositiveInt(process.env.MAX_DONATION_QUANTITY, 500, {
    min: 1,
    max: 10000,
  }),
  trustProxy: parseBoolean(process.env.TRUST_PROXY, false),
  orsApiKey: process.env.ORS_API_KEY ? process.env.ORS_API_KEY.trim() : '',
  orsBaseUrl: (process.env.ORS_BASE_URL?.trim() || 'https://api.openrouteservice.org').replace(
    /\/$/,
    ''
  ),
  orsTimeoutMs: parsePositiveInt(process.env.ORS_TIMEOUT_MS, 8000, { min: 1000, max: 30000 }),
  routeCacheTtlMinutes: parsePositiveInt(process.env.ROUTE_CACHE_TTL_MINUTES, 60, {
    min: 1,
    max: 1440,
  }),
};
