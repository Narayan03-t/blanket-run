import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertCircle, ExternalLink, MapPin, Navigation } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GeoJSON, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import { Badge, LoadingSpinner } from '../ui/index.js';

function createMarkerIcon(label, bgHex) {
  return L.divIcon({
    className: 'blanket-run-marker',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bgHex};border:2px solid #FFFFFF;color:#FFFFFF;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(27,34,30,0.35);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

const PICKUP_ICON = createMarkerIcon('P', '#C45D2C');
const DEST_ICON = createMarkerIcon('D', '#1D3E2E');

function FitBounds({ pickup, destination, routeGeometry }) {
  const map = useMap();

  useEffect(() => {
    const points = [];
    if (routeGeometry?.type === 'LineString' && Array.isArray(routeGeometry.coordinates)) {
      for (const [lng, lat] of routeGeometry.coordinates) {
        points.push([lat, lng]);
      }
    } else {
      if (pickup?.coordinates) {
        points.push([pickup.coordinates[1], pickup.coordinates[0]]);
      }
      if (destination?.coordinates) {
        points.push([destination.coordinates[1], destination.coordinates[0]]);
      }
    }

    if (points.length === 1) {
      map.setView(points[0], 14, { animate: false });
    } else if (points.length >= 2) {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15, animate: false });
    }
  }, [map, pickup, destination, routeGeometry]);

  return null;
}

function formatDistance(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function DeliveryMap({
  navigation,
  loadingNavigation,
  navigationError,
  route,
  loadingRoute,
  routeError,
  routeErrorCode,
  canRequestRoute,
  deliveryStatus,
}) {
  const [tileError, setTileError] = useState(false);

  const pickup = navigation?.pickup || null;
  const destination = navigation?.destination || null;
  const links = navigation?.externalLinks || {};

  const initialCenter = useMemo(() => {
    if (pickup?.coordinates) return [pickup.coordinates[1], pickup.coordinates[0]];
    if (destination?.coordinates) return [destination.coordinates[1], destination.coordinates[0]];
    return null;
  }, [pickup, destination]);

  const routeFeature = useMemo(() => {
    if (route?.geometry?.type !== 'LineString') return null;
    return {
      type: 'Feature',
      properties: {},
      geometry: route.geometry,
    };
  }, [route]);

  if (loadingNavigation) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-border bg-canvas/60 py-10">
        <LoadingSpinner label="Loading authorized map coordinates..." size="sm" />
      </div>
    );
  }

  if (navigationError) {
    return (
      <div className="rounded-lg border border-ember-100 bg-ember-50/70 p-3 text-xs text-ember-700">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{navigationError}</span>
        </div>
      </div>
    );
  }

  if (!initialCenter) {
    return (
      <div className="rounded-lg border border-dashed border-border-strong bg-canvas/50 p-4 text-center text-xs text-ink-muted">
        <MapPin className="mx-auto mb-1.5 h-4 w-4 text-ink-muted" aria-hidden="true" />
        <p className="font-medium text-ink-secondary">Verified coordinates unavailable</p>
        <p className="mt-1">
          {deliveryStatus === 'delivered' || deliveryStatus === 'cancelled'
            ? 'Private location coordinates are hidden after delivery completion or cancellation.'
            : 'Provide verified non-[0, 0] pickup and shelter coordinates to display the map. No fake pins or routes are generated.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg border border-border">
        <MapContainer
          key={`${initialCenter[0]}-${initialCenter[1]}-${route?.fetchedAt || 'no-route'}`}
          center={initialCenter}
          zoom={13}
          scrollWheelZoom={false}
          style={{ height: '240px', width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            eventHandlers={{
              tileerror: () => setTileError(true),
              load: () => setTileError(false),
            }}
          />

          <FitBounds
            pickup={pickup}
            destination={destination}
            routeGeometry={route?.geometry || null}
          />

          {pickup?.coordinates && (
            <Marker
              position={[pickup.coordinates[1], pickup.coordinates[0]]}
              icon={PICKUP_ICON}
            >
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">Pickup: {pickup.label}</p>
                  {pickup.address && <p>{pickup.address}</p>}
                  <p className="text-gray-500">
                    {pickup.verifiedByUser ? 'User-verified coordinates' : 'Stored coordinates'}
                  </p>
                </div>
              </Popup>
            </Marker>
          )}

          {destination?.coordinates && (
            <Marker
              position={[destination.coordinates[1], destination.coordinates[0]]}
              icon={DEST_ICON}
            >
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">Shelter: {destination.label}</p>
                  {destination.address && <p>{destination.address}</p>}
                  <p className="text-gray-500">
                    {destination.verifiedByUser ? 'User-verified coordinates' : 'Stored coordinates'}
                  </p>
                </div>
              </Popup>
            </Marker>
          )}

          {routeFeature && (
            <GeoJSON
              data={routeFeature}
              style={{
                color: '#1D3E2E',
                weight: 4,
                opacity: 0.9,
              }}
            />
          )}
        </MapContainer>
      </div>

      {tileError && (
        <p className="text-[11px] text-ember-700">
          Map tiles could not be loaded from OpenStreetMap. Check your internet connection or use the
          navigation links below.
        </p>
      )}

      {/* Route estimate status */}
      {canRequestRoute && (
        <div className="rounded-lg border border-border bg-canvas/60 p-3 text-xs">
          {loadingRoute ? (
            <LoadingSpinner label="Fetching driving route from OpenRouteService..." size="sm" />
          ) : route ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink">Estimated driving route</span>
                <Badge variant="forest">{route.cached ? 'Cached' : 'Live ORS'}</Badge>
              </div>
              <p className="text-ink-secondary tabular-nums">
                Distance: <strong className="text-ink">{formatDistance(route.distanceMeters)}</strong>{' '}
                · Est. drive time:{' '}
                <strong className="text-ink">{formatDuration(route.durationSeconds)}</strong>
              </p>
              <p className="text-[11px] text-ink-muted">
                Route estimate via OpenRouteService ({route.profile}). Does not reflect live GPS
                progress or real-time traffic.
              </p>
            </div>
          ) : routeError ? (
            <div className="space-y-1">
              <p className="font-medium text-ember-700">
                {routeErrorCode === 'ROUTING_NOT_CONFIGURED'
                  ? 'Road routing unavailable (API key not configured)'
                  : routeErrorCode === 'MISSING_COORDINATES'
                    ? 'Route requires verified pickup and destination coordinates'
                    : 'Road route could not be fetched'}
              </p>
              <p className="text-[11px] text-ink-secondary">{routeError}</p>
              <p className="text-[11px] text-ink-muted">
                No straight-line fallback or estimated ETA is displayed.
              </p>
            </div>
          ) : null}
        </div>
      )}

      {/* External turn-by-turn navigation links */}
      {(links.routeOsm || links.destinationOsm || links.pickupOsm) && (
        <div className="flex flex-wrap gap-2">
          {links.routeOsm && (
            <a
              href={links.routeOsm}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
            >
              <Navigation className="h-3.5 w-3.5 text-forest-800" aria-hidden="true" />
              Route (OSM)
              <ExternalLink className="h-3 w-3 text-ink-muted" aria-hidden="true" />
            </a>
          )}
          {links.routeGoogleMaps && (
            <a
              href={links.routeGoogleMaps}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
            >
              Google Maps Route
              <ExternalLink className="h-3 w-3 text-ink-muted" aria-hidden="true" />
            </a>
          )}
          {!links.routeOsm && links.destinationGoogleMaps && (
            <a
              href={links.destinationGoogleMaps}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-forest-800 bg-forest-800 px-3 text-xs font-medium text-white hover:bg-forest-900"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              Navigate to Shelter
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
          {!links.routeOsm && links.pickupGoogleMaps && (
            <a
              href={links.pickupGoogleMaps}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
            >
              Navigate to Pickup
              <ExternalLink className="h-3 w-3 text-ink-muted" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
