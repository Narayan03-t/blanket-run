# Blanket Run — Winter Hacks 2026

**Repository:** https://github.com/Narayan03-t/blanket-run

<<<<<<< HEAD
Blanket Run is a role-based winter donation and shelter logistics platform built for **Winter Hacks 2026** (WeMakeDevs × AWS Builder Center). It helps community volunteer groups coordinate donated blankets, jackets, and winter essentials with verified shelters—replacing fragile spreadsheets and group chats with real persistence, atomic pickup claiming, privacy-by-default redaction, and an auditable handoff trail.
=======
<img width="1917" height="860" alt="image" src="https://github.com/user-attachments/assets/dbe2ddba-37fe-47f3-8c7f-c0dabed47223" />

<img width="1917" height="870" alt="image" src="https://github.com/user-attachments/assets/690b5d4c-7f96-424e-a32e-c707f6940246" />


## Problem & Solution
>>>>>>> 1121a21e12487c9f9d347efd309326945d06abcb

> **Production deployment status:** Blanket Run is deployed and operational on **AWS EC2** (HTTP via the EC2 public IP; HTTPS is not configured yet). Nginx serves the built React/Vite frontend and proxies `/api/` to the Node.js/Express systemd service (`127.0.0.1:5000`), connected to **MongoDB Atlas**. Additional AWS service integrations (S3, CloudFront, Amplify, ECS, App Runner, SES, CloudWatch) are **not** implemented. See [SUBMISSION.md](SUBMISSION.md) for full details.

---

## Problem Statement & Target Users

During winter drives, community groups collect blankets and jackets faster than they can track them. Unstructured coordination creates:
- **Double-claimed pickups** and wasted volunteer trips.
- **Over-allocated or mismatched inventory** (e.g., promising blankets that are already reserved or sending jackets when blankets are needed).
- **Exposed personal data**, such as donor home addresses shared in public chat threads.
- **No proof of delivery** confirming how many items reached a shelter.

**Target users:**
- **Donors** offering blankets, jackets, or winter essentials for pickup or drop-off.
- **Shelter Managers** registering shelter locations, requesting needed quantities, and confirming deliveries.
- **Volunteers** claiming eligible pickups safely and moving goods from collection to shelter.
- **Coordinators / Administrators** verifying shelters and volunteers, matching supply to demand, managing roles, and reviewing the audit trail.

---

## Implemented Features & User Roles

| Role | Access & Capabilities |
| --- | --- |
| `donor` | Public signup (`/register`, default). Logs donations (`blankets`, `jackets`, `winter_essentials`), tracks own status and minimal delivery progress, cancels own eligible `available` donations. Cannot see other donors' records, pickup jobs, or `/admin`. |
| `shelter_manager` | Public signup (`/register`, **Shelter Manager** option) creates account + `pending` shelter profile. Once verified by an admin, submits requests (`pending_approval`), views shelter-scoped deliveries, reports exceptions, and **confirms delivery handoffs** (full or partial). |
| `volunteer` | Assigned by an admin. Saves vehicle/capacity profile, sees anonymized open pickup jobs (generalized zone only) once verified, **atomically claims** open jobs (unlocking donor pickup details while active), advances pickup/delivery statuses, views authorized navigation/routes. Cannot self-confirm delivery handoff (`403`). |
| `admin` | Provisioned locally via CLI (`npm run role:set`) — **no default admin account or hardcoded password exists**. Full `/admin` console (`Overview`, `Users`, `Shelter Review`, `Operations`, `Audit Log`), shelter/volunteer verification (required rejection reason), request approvals, inventory allocations & cancellations, delivery creation/assignment, reconciliation, and last-admin concurrency protection. |

### Core Security & Reliability Highlights
- **Authentication & CSRF:** `bcryptjs` password hashing (`select: false`), opaque 32-byte session tokens stored only as SHA-256 hashes in MongoDB (`br_session` `HttpOnly` cookie, `SameSite=Lax`), per-session CSRF token held strictly **in memory** on the frontend (`X-CSRF-Token` verified with `crypto.timingSafeEqual`), rate limiting on login/register, and immediate session revocation on role change or deactivation.
- **Race-safe standalone MongoDB design:** Atomic conditional `findOneAndUpdate` guards prevent double-claiming pickups, over-allocating inventory, and double-confirming deliveries. Compensating rollbacks, reconciliation endpoints (`/api/allocations/reconcile`, `/api/deliveries/reconcile`), and a short-lived `SystemLock` lease serialize concurrent admin membership updates.
- **Privacy by default:** Donor emails, phones, street addresses, and coordinates are redacted for unauthorized roles and revealed only to authorized active actors.
- **Honest status reporting:** Zero mock data, zero fake GPS pins, and zero invented ETAs. Missing `ORS_API_KEY` reports `503 ROUTING_NOT_CONFIGURED` honestly and keeps core workflows working.

---

## Production Architecture (AWS EC2)

```text
Browser
  └── HTTP → Nginx (AWS EC2)
        ├── Static React/Vite build (frontend/dist)
        └── /api/ reverse proxy → Node.js/Express (systemd service on 127.0.0.1:5000)
                                    └── MongoDB Atlas
```

- **Verified operational components:** AWS EC2 host, Nginx serving built static assets and proxying `/api/` to `127.0.0.1:5000`, Node.js/Express running as a `systemd` service on Ubuntu EC2, and MongoDB Atlas (production `/api/health` confirmed database connectivity).
- **Current protocol:** Accessible over **HTTP** via the EC2 public IP. **HTTPS is not configured.**
- **Additional AWS services not integrated:** S3, CloudFront, Amplify, ECS, App Runner, SES, and CloudWatch are **not** implemented in code or infrastructure.
- **Production routing status:** `/api/health` reports OpenRouteService routing as **not configured**.
- **Live GPS / Socket.IO:** Not implemented.

---

## Technology Stack

- **Frontend:** React 18, Vite 6, JavaScript/JSX, Tailwind CSS 3, React Router 7 (with route-level `React.lazy` code splitting), Lucide React, Leaflet + React Leaflet v4 (OpenStreetMap tiles).
- **Backend:** Node.js (`>= 20`), Express 4, Mongoose 9, `bcryptjs`, `cookie-parser`, `express-rate-limit`, `dotenv`, `cors`.
- **Database:** **MongoDB Atlas** in production; **MongoDB 7** via isolated Docker Compose service (`blanket-run-mongo`, loopback port `127.0.0.1:27018`, named volume `blanket_run_mongo_data`) for local development.
- **Optional External Routing:** OpenRouteService (backend only; reported as not configured in production).

```text
blanket-run/
  docker-compose.yml       # Isolated local MongoDB 7 (127.0.0.1:27018)
  .env.example             # Docker Compose placeholder vars
  SUBMISSION.md            # Winter Hacks 2026 project write-up
  DEMO_SCRIPT.md           # Timed <3-min recorded demo script
  DEMO_CHECKLIST.md        # Pre-recording & submission checklist
  backend/
    src/
      config/              # env.js, db.js, security.js
      controllers/         # REST controllers (11 modules)
      middleware/          # requireDatabase, requireAuth, requireCsrf, authorizeRoles, rateLimiter, errorHandler
      models/              # 11 Mongoose models (incl. SystemLock & AuditLog)
      routes/              # /api/* Express routers
      scripts/             # setUserRole.js (secure local role provisioning)
      services/            # allocationService, deliveryService, routingService, systemLock
      utils/               # audit.js
      validators/          # Server-side input, coordinate, query & lifecycle validators
    tests/                 # 17 unit & live isolated *_test integration suites
    .env.example
  frontend/
    src/
      components/          # auth/, layout/, map/DeliveryMap.jsx, ui/
      context/             # AuthContext.jsx
      layouts/             # AppLayout.jsx
      lib/                 # api.js (credentials: 'include', in-memory CSRF)
      pages/               # Dashboard, Login, Register, Donations, ShelterRequests,
                           # VolunteerPickups, Deliveries, AdminConsole, NotFound
      routes/              # AppRoutes.jsx (lazy-loaded chunks) & navigation.js
    .env.example
    vite.config.js
```

---

## Local Development Setup (Windows & Ubuntu WSL)

> These steps are for **local development only**. The production deployment runs on AWS EC2 with MongoDB Atlas (see [Production Architecture](#production-architecture-aws-ec2) above).

### Prerequisites
- Node.js `>= 20` and npm
- Docker Desktop (running)

### 1. Environment files (copy from examples — never commit `.env`)

Use the safe placeholder templates:
- Root `.env.example` → `.env` (`BLANKET_RUN_MONGO_USER`, `BLANKET_RUN_MONGO_PASSWORD`)
- `backend/.env.example` → `backend/.env` (`PORT=5055` recommended if port `5000` is occupied locally, `MONGODB_URI`, `CLIENT_ORIGIN=http://localhost:5173`, optional `ORS_API_KEY`)
- `frontend/.env.example` → `frontend/.env` (**Important:** set `VITE_API_PROXY_TARGET=http://127.0.0.1:5055` when the backend uses port `5055`! Without it, Vite defaults to `http://localhost:5000` and `/api/auth/login` will fail to reach the Blanket Run API.)

### 2. Start MongoDB (isolated container)

```bash
docker compose up -d blanket-run-mongo
docker compose ps
```

### 3. Start Backend & Frontend

**Option A — Ubuntu on WSL (Bash):**
```bash
# Terminal 1: Backend
cd /mnt/e/Projects/blanket-run/backend
npm run dev

# Terminal 2: Frontend
cd /mnt/e/Projects/blanket-run/frontend
VITE_API_PROXY_TARGET=http://127.0.0.1:5055 npm run dev
```

**Option B — Windows PowerShell:**
```powershell
# Terminal 1: Backend
cd E:\Projects\blanket-run\backend
npm run dev

# Terminal 2: Frontend
cd E:\Projects\blanket-run\frontend
$env:VITE_API_PROXY_TARGET = 'http://127.0.0.1:5055'
npm run dev
```

URLs:
- Frontend: `http://localhost:5173`
- Backend health check: `http://127.0.0.1:5055/api/health`

### 4. Provision an Admin Account (No Default Password)

Register an account at `http://localhost:5173/register`, then promote it locally:

```bash
cd backend
npm run role:set -- --email <your-account@example.com> --role admin
```

### 5. Stop Safely (Preserves All Data)

Press `Ctrl+C` in the backend and frontend terminals. To stop MongoDB without deleting data:
```bash
docker compose stop blanket-run-mongo
```
Do **not** run `docker compose down -v` unless you intentionally want to wipe the volume.

---

## Testing & Build Commands

```bash
# Backend syntax check (58 JS files)
cd backend
npm run check

# Backend sequential integration tests (requires isolated *_test database URI)
TEST_MONGODB_URI="mongodb://<user>:<pass>@127.0.0.1:27018/blanket_run_test?authSource=admin" npm test

# Frontend production build
cd frontend
npm run build
```

Note: There is currently no automated frontend unit/E2E test script in `frontend/package.json`.

---

## Current Limitations & Future Improvements

- **Hosting & HTTPS:** Deployed over **HTTP** on AWS EC2 via the public IP. HTTPS/TLS termination (e.g., domain + Certbot or load balancer) is not configured yet.
- **Additional AWS services not integrated:** Beyond EC2 hosting, services such as S3 (verification document storage), CloudFront/Amplify, ECS/App Runner, SES (email notifications), and CloudWatch (centralized logs/alarms) are not implemented and remain future work.
- **OpenRouteService routing not configured in production:** The production health endpoint reports routing as not configured, so `/api/deliveries/:id/route` honestly returns `503 ROUTING_NOT_CONFIGURED`. External OSM/Google Maps links work when real non-`[0, 0]` coordinates are supplied.
- **No live GPS / WebSockets:** Continuous background tracking and Socket.IO updates are not implemented.
- **Standalone MongoDB in local dev:** Local Dockerized MongoDB 7 lacks multi-document ACID transactions; concurrency uses atomic conditional updates, compensation rollbacks, reconciliation endpoints, and `SystemLock`.
- **Minor UI caveats:** Rejecting a shelter from `/shelter-requests` → **Shelter Verification** reads the top note input directly (prefer `/admin` → **Shelter Review**, which enforces a required-reason dialog). Creating a `Delivery` *after* pickup claiming auto-copies the assigned volunteer; creating it earlier requires manually clicking **Assign** on `/deliveries`.
- **No password reset / email verification** yet.

---

## Submission Documents

- [SUBMISSION.md](SUBMISSION.md) — Concise Winter Hacks 2026 write-up.
- [DEMO_SCRIPT.md](DEMO_SCRIPT.md) — Timed ~2:40 video narration & screen plan.
- [DEMO_CHECKLIST.md](DEMO_CHECKLIST.md) — Pre-recording and final submission checklist.
