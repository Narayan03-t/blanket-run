# Blanket Run — Winter Hacks 2026

Blanket Run is a social-impact winter donation and shelter logistics platform built for **Winter Hacks 2026** (WeMakeDevs × AWS Builder Center).

<img width="1917" height="860" alt="image" src="https://github.com/user-attachments/assets/dbe2ddba-37fe-47f3-8c7f-c0dabed47223" />

<img width="1917" height="870" alt="image" src="https://github.com/user-attachments/assets/690b5d4c-7f96-424e-a32e-c707f6940246" />


## Problem & Solution

**Problem:** Community winter drives often lose momentum between donation collection and shelter drop-off. Spreadsheets and group chats cause double-claimed pickups, unmatched item categories, over-allocated inventory, exposed donor home addresses, and no audit trail proving items reached shelters.

**Solution:** Blanket Run replaces ad-hoc coordination with a role-based MERN logistics system backed by real MongoDB persistence:
- **Verified inventory & demand:** Donors register real items (`blankets`, `jackets`, `winter_essentials`); only verified shelters can submit approved supply requests.
- **Race-safe coordination:** Atomic conditional updates, compensating rollbacks, reconciliation endpoints, and a MongoDB lease lock prevent double-claiming pickups, over-allocating stock, double-confirming deliveries, and concurrent removal of the last active admin.
- **Privacy by default:** Exact donor addresses, contact details, and private coordinates are redacted from unauthorized roles and only revealed to authorized actors with audit logging.
- **Honest status reporting:** Zero mock data, zero fake GPS routes, and clear unavailable states when MongoDB or optional OpenRouteService routing credentials are not configured.

## Architecture & Component Responsibilities

```text
blanket-run/
  docker-compose.yml     # Dedicated local MongoDB 7 service (blanket-run-mongo)
  .env.example           # Placeholder env vars for Docker Compose
  backend/
    src/
      config/            # env.js, db.js, security.js (opaque tokens, SHA-256, cookies)
      controllers/       # HTTP handlers per module (health, auth, admin, dashboard, donations,
                         # shelters, shelterRequests, allocations, volunteers, pickups, deliveries)
      middleware/        # requireDatabase, requireAuth, requireCsrf, authorizeRoles,
                         # rateLimiter, notFound, errorHandler
      models/            # User, Session, Donation, Shelter, ShelterRequest, Allocation,
                         # VolunteerProfile, PickupJob, Delivery, AuditLog, SystemLock
      routes/            # Express REST routers mounted under /api
      scripts/           # CLI role provisioning (setUserRole.js)
      services/          # allocationService, deliveryService, routingService, systemLock
      utils/             # audit.js (append-only AuditLog helper)
      validators/        # Server-side input, coordinate, query, and lifecycle validators
      app.js
      server.js
    tests/               # Unit + live isolated *_test MongoDB integration suites
    .env.example
    package.json
  frontend/
    src/
      components/
        auth/            # ProtectedRoute, AdminRoute
        layout/          # Sidebar, TopBar
        maps/            # DeliveryMap (Leaflet + OpenStreetMap + ORS route display)
        ui/              # Badge, Button, Card, EmptyState, Input, Select, Textarea, LoadingSpinner
      context/           # AuthContext (cookie session + in-memory CSRF token)
      layouts/           # AppLayout
      lib/               # api.js (credentials: 'include', 401 expiry handler, zero localStorage tokens)
      pages/             # Dashboard, Login, Register, Donations, ShelterRequests,
                         # VolunteerPickups, Deliveries, AdminConsole, NotFound
      routes/            # AppRoutes (route-level React.lazy code splitting) & navigation config
    .env.example
    package.json
    vite.config.js
  .gitignore
  README.md
```

## Implemented Features & User Roles

Four enforced server-side roles:

| Role | Capabilities |
| --- | --- |
| `donor` | Registers via public signup (locked to `donor`), creates and manages own donations, cancels eligible `available` donations, sees own full record; unrelated deliveries/shelters are restricted. |
| `volunteer` | Maintains volunteer profile, views open pickup jobs with redacted PII, atomically claims eligible jobs, updates assigned pickup and delivery transit statuses, reports delivery exceptions, views authorized navigation/routes. Cannot self-confirm delivery handoff. |
| `shelter_manager` | Creates/updates shelter profile (material edits revert verified shelters to `pending`), submits and manages requests for own verified shelter, views shelter-scoped deliveries, reports exceptions, confirms handoffs (full or partial). |
| `admin` | Full operational console (`/admin`): live aggregates, user search/pagination, role and active-status management (self-action & last-admin concurrency safeguards + session revocation), shelter/volunteer verification (rejection requires reason), inventory allocations & cancellations, delivery assignment & reconciliation, read-only append-only AuditLog viewer. |

### Key API Surface (`/api`)

- **Health (MongoDB-independent):** `GET /api/health` (returns API status, uptime, DB state, and boolean `routing.configured`).
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- **Dashboard:** `GET /api/dashboard/summary` (role-scoped live aggregates).
- **Donations:** `GET /api/donations/summary`, `GET /api/donations`, `POST /api/donations`, `GET /api/donations/:id`, `PATCH /api/donations/:id/status`.
- **Shelters & Requests:** `/api/shelters` (`mine`, list, create, get, update, `verification`), `/api/shelter-requests` (`summary`, list, create, get, update, `cancel`, `review`).
- **Allocations:** `GET /api/allocations/reconcile`, `GET/POST /api/allocations`, `GET /api/allocations/:id`, `PATCH /api/allocations/:id/cancel`.
- **Volunteers & Pickups:** `/api/volunteers` (`me`, list, `verification`), `/api/pickups` (list, create, get, `navigation`, `claim`, `assign`, `status`).
- **Deliveries & Maps:** `GET /api/deliveries/reconcile`, `GET/POST /api/deliveries`, `GET /api/deliveries/:id`, `GET /api/deliveries/:id/navigation`, `GET /api/deliveries/:id/route`, `PATCH /api/deliveries/:id/{assign,status,exception,confirm}`.
- **Admin Console:** `GET /api/admin/overview`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/status`, `GET /api/admin/audit-logs`.

All non-health routes require MongoDB (`503` when disconnected) and authentication (`401` when unauthenticated). All state-changing routes require `X-CSRF-Token` verified with `crypto.timingSafeEqual`.

## Prerequisites

- Node.js `>= 20.0.0` (verified on `v22.14.0`) and npm.
- Docker Desktop (for the dedicated `blanket-run-mongo` MongoDB 7 container).

## Environment Variables (Names Only — Never Commit Real Values)

- **Root `.env`** (copy from `.env.example`, used by `docker-compose.yml`):
  - `BLANKET_RUN_MONGO_USER`
  - `BLANKET_RUN_MONGO_PASSWORD`
- **`backend/.env`** (copy from `backend/.env.example`):
  - `PORT` (use `5055` locally if port `5000` is occupied by another service)
  - `NODE_ENV`, `TRUST_PROXY`, `CLIENT_ORIGIN`
  - `MONGODB_URI`, optional `TEST_MONGODB_URI` (database name must end with `_test`)
  - `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `BCRYPT_SALT_ROUNDS`
  - `AUTH_RATE_LIMIT_WINDOW_MS`, `LOGIN_RATE_LIMIT_MAX`, `REGISTER_RATE_LIMIT_MAX`
  - `MAX_DONATION_QUANTITY`
  - Optional backend-only routing: `ORS_API_KEY`, `ORS_BASE_URL`, `ORS_TIMEOUT_MS`, `ROUTE_CACHE_TTL_MINUTES`
- **`frontend/.env`** (optional, copy from `frontend/.env.example`):
  - `VITE_API_BASE_URL`
  - `VITE_API_PROXY_TARGET` (set to `http://127.0.0.1:5055` when backend runs on `5055`)

## Start & Stop the Local Development Setup Safely

### Start

1. **Dedicated MongoDB container** (project-isolated, loopback `127.0.0.1:27018`, volume `blanket_run_mongo_data`):
   ```powershell
   docker compose up -d blanket-run-mongo
   docker compose ps
   ```
2. **Backend API** (terminal 1):
   ```powershell
   cd backend
   npm run dev
   ```
3. **Frontend Vite dev server** (terminal 2):
   ```powershell
   $env:VITE_API_PROXY_TARGET = 'http://127.0.0.1:5055'
   cd frontend
   npm run dev
   ```
   Open `http://localhost:5173`.

### Role Provisioning (No Hardcoded Admin Accounts)

Public signup always creates a `donor` account. To grant an elevated role locally:

```powershell
cd backend
npm run role:set -- --email user@example.com --role admin
```

### Stop Safely (Preserves All Data & Volumes)

- Stop backend and frontend with `Ctrl+C` in their terminals.
- To stop only the project MongoDB container without removing its data volume:
  ```powershell
  docker compose stop blanket-run-mongo
  ```
  Do **not** run `docker compose down -v` unless you explicitly intend to delete the database volume.

## Checks, Tests & Build

### Backend

```powershell
cd backend
npm run check                                   # Syntax check across all 58 source files
# Live sequential integration tests (requires isolated *_test database URI):
$env:TEST_MONGODB_URI = "mongodb://<user>:<pass>@127.0.0.1:27018/blanket_run_test?authSource=admin"
npm test                                        # Runs node --test --test-concurrency=1
```

### Frontend

```powershell
cd frontend
npm run build                                   # Production build into frontend/dist
```

### API Health Checks

```powershell
curl.exe http://127.0.0.1:5055/api/health
# Expect HTTP 200 with:
#   "status": "ok"
#   "database": { "configured": true, "status": "connected", ... }
#   "routing": { "provider": "openrouteservice", "configured": false|true }
```

Unauthenticated admin routes return `401`:
```powershell
curl.exe -i http://127.0.0.1:5055/api/admin/overview
```

## Known Limitations

- **OpenRouteService key not configured:** `ORS_API_KEY` is intentionally unset in local setup. Interactive Leaflet/OpenStreetMap maps render, and external navigation links work when coordinates exist, while `/api/deliveries/:id/route` honestly returns `503 ROUTING_NOT_CONFIGURED`. Mocked tests cover route parsing, timeout, rate-limit, and error paths; live ORS fetching has not been executed yet.
- **No live GPS / Socket.IO:** Continuous background tracking and real-time WebSocket updates are intentionally deferred.
- **Standalone MongoDB:** Multi-document ACID transactions are unavailable on standalone `mongo:7`. Concurrency safety relies on single-document atomic conditional updates, compensating rollbacks, reconciliation endpoints (`/api/allocations/reconcile`, `/api/deliveries/reconcile`), and a short-lived `SystemLock` lease for last-admin membership checks.
- **No automated browser verification in current environment:** Chrome remote debugging (`DevToolsActivePort`) was unavailable during automated checks; UI flows require manual browser inspection (see below).
- **No AWS resources or production deployment:** Email verification, password reset, cloud storage, and deployment remain deferred.

## Hackathon Judge Demo Sequence (5 Minutes)

1. **System Readiness (`/`):** Show live MongoDB connection badge and honest routing indicator (`Key not set` until an ORS key is configured). Point out zero hardcoded metrics.
2. **Auth & Security (`/register`, `/login`):** Register a new `donor` (show public signup ignores role escalation), point out HTTP-only cookie + in-memory CSRF token (zero `localStorage` tokens), and test visiting `/admin` as a non-admin (`403` / blocked).
3. **Donation Intake (`/donations`):** Create a real donation (`blankets`, quantity, pickup address) and confirm persistence after page refresh.
4. **Shelter Verification & Request (`/shelter-requests`):** As `shelter_manager`, show unverified shelter restriction; as `admin`, verify the shelter and approve a matching shelter request.
5. **Allocation & Pickup Race Protection (`/volunteer-pickups`):** As `admin`, allocate inventory to the approved request; as `volunteer`, show redacted donor address prior to claim, claim the job atomically, and transition pickup status.
6. **Delivery Confirmation & Map Fallback (`/deliveries`):** Advance transit status, open the Leaflet/OSM map showing honest routing fallback + external nav links, confirm volunteers cannot self-confirm (`403`), and confirm full or partial delivery as `shelter_manager` or `admin`.
7. **Admin Console & Audit Trail (`/admin`):** Walk through Overview aggregates, User Management (role/status guardrails), Shelter Review (required rejection reason), Operations, and the immutable Audit Log.
