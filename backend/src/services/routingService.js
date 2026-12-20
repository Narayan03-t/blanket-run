import { env } from '../config/env.js';

const routeCache = new Map();
const MAX_CACHE_ENTRIES = 200;

export function isValidLngLat(coords) {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  if (
    typeof lng !== 'number' ||
    typeof lat !== 'number' ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat)
  ) {
    return false;
  }
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return false;
  // Explicitly reject Null Island [0, 0] placeholder coordinates
  if (lng === 0 && lat === 0) return false;
  return true;
}

export function clearRouteCache() {
  routeCache.clear();
}

function buildCacheKey(origin, destination) {
  const round = (n) => Number(n).toFixed(5);
  return `${round(origin[0])},${round(origin[1])}->${round(destination[0])},${round(destination[1])}`;
}

export function buildExternalNavigationLinks({ origin = null, destination = null } = {}) {
  const validOrigin = origin && isValidLngLat(origin);
  const validDest = destination && isValidLngLat(destination);

  const links = {
    destinationOsm: null,
    destinationGoogleMaps: null,
    routeOsm: null,
    routeGoogleMaps: null,
  };

  if (validDest) {
    const [dLng, dLat] = destination;
    links.destinationOsm = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(dLat)}&mlon=${encodeURIComponent(dLng)}#map=16/${encodeURIComponent(dLat)}/${encodeURIComponent(dLng)}`;
    links.destinationGoogleMaps = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dLat},${dLng}`)}`;
  }

  if (validOrigin && validDest) {
    const [oLng, oLat] = origin;
    const [dLng, dLat] = destination;
    links.routeOsm = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${encodeURIComponent(`${oLat},${oLng};${dLat},${dLng}`)}`;
    links.routeGoogleMaps = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${oLat},${oLng}`)}&destination=${encodeURIComponent(`${dLat},${dLng}`)}&travelmode=driving`;
  }

  return links;
}

export function validateOrsGeoJsonResponse(payload) {
  if (!payload || typeof payload !== 'object' || payload.type !== 'FeatureCollection') {
    return { valid: false, reason: 'Provider did not return a valid GeoJSON FeatureCollection.' };
  }

  const feature = Array.isArray(payload.features) ? payload.features[0] : null;
  if (!feature || typeof feature !== 'object') {
    return { valid: false, reason: 'Provider response did not include any route feature.' };
  }

  const geometry = feature.geometry;
  if (
    !geometry ||
    geometry.type !== 'LineString' ||
    !Array.isArray(geometry.coordinates) ||
    geometry.coordinates.length < 2
  ) {
    return { valid: false, reason: 'Provider response did not include valid LineString geometry.' };
  }

  const validCoords = geometry.coordinates.every(
    (pair) =>
      Array.isArray(pair) &&
      pair.length >= 2 &&
      typeof pair[0] === 'number' &&
      typeof pair[1] === 'number' &&
      Number.isFinite(pair[0]) &&
      Number.isFinite(pair[1]) &&
      pair[0] >= -180 &&
      pair[0] <= 180 &&
      pair[1] >= -90 &&
      pair[1] <= 90
  );
  if (!validCoords) {
    return { valid: false, reason: 'Provider route geometry contained invalid coordinates.' };
  }

  const summary = feature.properties?.summary;
  const distanceMeters = summary?.distance;
  const durationSeconds = summary?.duration;

  if (
    typeof distanceMeters !== 'number' ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0 ||
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 0
  ) {
    return { valid: false, reason: 'Provider response lacked valid distance or duration values.' };
  }

  return {
    valid: true,
    route: {
      distanceMeters,
      durationSeconds,
      geometry: {
        type: 'LineString',
        coordinates: geometry.coordinates.map(([lng, lat]) => [lng, lat]),
      },
    },
  };
}

export class RoutingError extends Error {
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'RoutingError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
  }
}

/**
 * Fetches a real driving route from OpenRouteService (HeiGIT) v2 GeoJSON endpoint.
 * Never fabricates straight-line routes, distances, or ETAs on error.
 */
export async function fetchDrivingRoute({
  origin,
  destination,
  apiKey = env.orsApiKey,
  baseUrl = env.orsBaseUrl,
  timeoutMs = env.orsTimeoutMs,
  cacheTtlMinutes = env.routeCacheTtlMinutes,
  fetchImpl = fetch,
  skipCache = false,
}) {
  if (!isValidLngLat(origin) || !isValidLngLat(destination)) {
    throw new RoutingError(
      'Valid non-[0, 0] origin and destination coordinates are required for routing.',
      422,
      'MISSING_COORDINATES'
    );
  }

  if (!apiKey || !apiKey.trim()) {
    throw new RoutingError(
      'Road routing is unavailable because ORS_API_KEY is not configured in backend/.env.',
      503,
      'ROUTING_NOT_CONFIGURED'
    );
  }

  const cacheKey = buildCacheKey(origin, destination);
  const now = Date.now();
  if (!skipCache) {
    const cached = routeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return {
        ...cached.value,
        cached: true,
      };
    }
    if (cached) {
      routeCache.delete(cacheKey);
    }
  }

  const endpoint = `${baseUrl.replace(/\/$/, '')}/v2/directions/driving-car/geojson`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/geo+json, application/json',
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: apiKey.trim(),
      },
      body: JSON.stringify({
        coordinates: [origin, destination],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new RoutingError(
        'Road routing provider timed out. Please try again later.',
        504,
        'ROUTING_TIMEOUT'
      );
    }
    // Never include API key or internal header values in error messages
    throw new RoutingError(
      'Unable to reach the road routing provider right now.',
      502,
      'ROUTING_UPSTREAM_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new RoutingError(
      'Road routing provider rate limit reached. Please wait before retrying.',
      429,
      'ROUTING_RATE_LIMITED'
    );
  }

  if (!response.ok) {
    throw new RoutingError(
      `Road routing provider returned an error (HTTP ${response.status}).`,
      502,
      'ROUTING_UPSTREAM_ERROR'
    );
  }

  let json;
  try {
    json = await response.json();
  } catch {
    throw new RoutingError(
      'Road routing provider returned unreadable JSON.',
      502,
      'ROUTING_INVALID_RESPONSE'
    );
  }

  const validated = validateOrsGeoJsonResponse(json);
  if (!validated.valid) {
    throw new RoutingError(validated.reason, 502, 'ROUTING_INVALID_RESPONSE');
  }

  const value = {
    provider: 'openrouteservice',
    profile: 'driving-car',
    isEstimate: true,
    distanceMeters: validated.route.distanceMeters,
    durationSeconds: validated.route.durationSeconds,
    geometry: validated.route.geometry,
    fetchedAt: new Date().toISOString(),
  };

  if (!skipCache) {
    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = routeCache.keys().next().value;
      if (oldestKey !== undefined) routeCache.delete(oldestKey);
    }
    routeCache.set(cacheKey, {
      value,
      expiresAt: now + cacheTtlMinutes * 60 * 1000,
    });
  }

  return {
    ...value,
    cached: false,
  };
}
