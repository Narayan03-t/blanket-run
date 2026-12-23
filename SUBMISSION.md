# Blanket Run — Winter Hacks 2026 Submission

**Tagline:** Race-safe, privacy-first winter donation logistics connecting community donors, volunteers, and verified shelters.  
**GitHub Repository:** https://github.com/Narayan03-t/blanket-run

---

## 1. Problem & Proposed Solution

Every winter, community groups run blanket and jacket drives using spreadsheets and chat threads. That ad-hoc process causes three real failures:
1. **Double-claimed pickups & wasted trips** when two volunteers grab the same pickup message.
2. **Over-allocated or mismatched stock** when donations are promised without tracking remaining quantities or item categories.
3. **Privacy & accountability gaps** when donor street addresses are shared publicly and deliveries lack verified handoff confirmation.

**Blanket Run** solves this with a full-stack, role-based logistics system backed by real MongoDB persistence:
- Every donation, shelter, supply request, allocation, pickup job, and delivery is stored in MongoDB with strict server-side validation and lifecycle rules.
- Atomic conditional updates prevent double-claiming pickups, over-allocating inventory, double-confirming deliveries, and concurrent removal of the last active administrator.
- Donor addresses, contact info, and coordinates stay hidden from unauthorized roles and are unlocked only for authorized partners during active work.

---

## 2. Target Users & Expected Impact

- **Community Donors:** Log real winter items (`blankets`, `jackets`, `winter_essentials`), choose pickup or drop-off, and track delivery status without exposing their address publicly.
- **Shelters & NGOs (`shelter_manager`):** Onboard via `/register` (**Shelter Manager**), undergo admin verification, post urgent supply requests, and confirm actual delivered quantities (including partial deliveries).
- **Volunteer Drivers (`volunteer`):** View anonymized pickup zones, safely claim eligible runs, and follow clear status transitions with external turn-by-turn navigation links when coordinates exist.
- **Drive Coordinators (`admin`):** Verify shelters and volunteers, match donations to shelter requests, monitor real database-backed aggregates, and audit privileged actions.

---

## 3. Implemented Features (Verified)

- **Authentication & RBAC:** `bcryptjs` password hashing, DB-backed opaque HTTP-only cookie sessions (SHA-256 hashed), in-memory CSRF tokens (`X-CSRF-Token` with `crypto.timingSafeEqual`), rate limiting on login/register, and immediate session revocation on role change or deactivation. Public signup supports `donor` and `shelter_manager` only—`admin` and `volunteer` can never be self-assigned.
- **Donations (`/donations`):** Create, filter, search, paginate, cancel eligible `available` records, track `allocatedQuantity` / `fulfilledQuantity` / remaining quantities, and add optional manual coordinates.
- **Shelters & Requests (`/shelter-requests`):** Shelter Manager onboarding creates a `pending` shelter profile; only verified active shelters can submit requests (`pending_approval` → `open` → `partially_fulfilled` → `fulfilled`). Material edits revert verified shelters to `pending`.
- **Allocations & Volunteer Pickups (`/volunteer-pickups`):** Admin inventory matching with category checks and concurrency guards, cancellation/release, inventory reconciliation (`/api/allocations/reconcile`), volunteer verification, anonymized open pickup jobs, and atomic claim races.
- **Deliveries & Maps (`/deliveries`):** One delivery per allocation, volunteer self-confirmation blocked (`403`), partial delivery support, exception reporting, full reconciliation (`/api/deliveries/reconcile`), and Leaflet + OpenStreetMap map with honest fallback when `ORS_API_KEY` is unset.
- **Admin Console (`/admin`):** Five tabs (**Overview**, **Users**, **Shelter Review**, **Operations**, **Audit Log**) with required rejection reasons, `SystemLock` last-admin concurrency safeguard, stale-actor re-check inside the lock, and append-only audit trail.
- **Operational Dashboard (`/`):** Live MongoDB-derived role-scoped metrics, honest **`Restricted`** card for donors on Pickup Jobs, and live `GET /api/health` readiness reporting (`database.status` + boolean `routing.configured`).

---

## 4. Architecture & Technology Choices

### Production Deployment (AWS EC2)
```text
Browser → HTTP → Nginx (AWS EC2)
                    ├── Static React/Vite build
                    └── /api/ proxy → Node.js/Express (systemd, 127.0.0.1:5000)
                                        └── MongoDB Atlas
```

- **Frontend:** React 18, Vite 6, JavaScript/JSX, Tailwind CSS 3, React Router 7 (route-level `React.lazy` code splitting; previously measured main entry chunk `259.08 kB` before the latest status-UI wording edit), Lucide React, Leaflet + React Leaflet v4.
- **Backend:** Node.js (`>= 20`), Express 4, Mongoose 9, `bcryptjs`, `cookie-parser`, `express-rate-limit`, `dotenv`, `cors`, running as a `systemd` service on Ubuntu EC2 behind Nginx.
- **Database:** **MongoDB Atlas** in production (health check confirmed connected). Local development continues to use an isolated **MongoDB 7** Docker container (`blanket-run-mongo`, loopback port `127.0.0.1:27018`, dedicated volume `blanket_run_mongo_data`).
- **Why atomic guards & `SystemLock`?** Keeps local development lightweight without requiring a replica set, while protecting critical transitions with atomic conditional `findOneAndUpdate`, compensating rollbacks, reconciliation endpoints, and `SystemLock`.

---

## 5. Built on AWS — Actual Deployment Status

- **Currently deployed on AWS:** Blanket Run is **hosted on AWS EC2** (Ubuntu) with **Nginx** serving the built React/Vite frontend and proxying `/api/` requests to the Node.js/Express `systemd` service on `127.0.0.1:5000`, connected to **MongoDB Atlas**. The live site, registration, authentication, dashboard, and API are operational over **HTTP** via the EC2 public IP.
- **Additional AWS services not integrated:** No additional AWS services or AWS open-source tools are currently implemented in application code or infrastructure (specifically, **no** S3, CloudFront, Amplify, ECS, App Runner, SES, or CloudWatch integration exists).
- **Future AWS enhancements (planned, not built):** HTTPS/TLS termination, Amazon S3 (private bucket with presigned URLs) for shelter verification documents, Amazon SES for approval/status emails, and Amazon CloudWatch for centralized logs and alarms.

---

## 6. Testing & Validation Evidence

Clearly separated between **historical local automated tests** and **production smoke checks**:

### Local Automated Tests (Historical — Not Rerun After Docs Update)
Previously executed locally against the isolated **`blanket_run_test`** database (main `blanket_run` data untouched; zero collections or databases dropped):

- **Backend syntax check** (`cd backend && npm run check`): **Exit `0`** across 58 JS source files.
- **Backend sequential integration suite** (`node --test --test-concurrency=1` with `TEST_MONGODB_URI` pointing to `blanket_run_test`):
  - **17 suites, 36 tests: 36 passed, 0 failed, 0 cancelled, 0 skipped** (`52.8s`).
  - Covers auth/CSRF/tampered tokens, Shelter Manager self-registration & pending lock, volunteer/admin escalation blocks, allocation limits & concurrency, pickup claim races & PII redaction, delivery partial fulfillment & self-confirm block, mocked OpenRouteService routing & `503` fallback, admin console RBAC & audit immutability, and simultaneous last-admin demotion/deactivation with `SystemLock`.
  - Post-test verification in `blanket_run_test`: all **11 collections at `0` records**.
- **Frontend production build** (`cd frontend && npm run build`): **Exit `0`** (`1662` modules, zero chunk-size warnings).
- **Git secret scan** across all 116 tracked files (prior check): **0 hits** (`.env` files excluded by `.gitignore`).

### Production Smoke Checks (AWS EC2)
- Verified live website, account registration, authentication, dashboard, and backend API are operational over HTTP through the EC2 public IP.
- Verified `/api/health` confirms backend health and **MongoDB Atlas** database connectivity.
- Verified `/api/health` reports OpenRouteService routing as **not configured**.

---

## 7. Limitations & Future Scope

- **HTTP only in production:** Accessible via the EC2 public IP over HTTP; **HTTPS is not configured** yet.
- **Additional AWS service integrations not implemented** (see Section 5).
- **OpenRouteService routing not configured in production:** The production health endpoint reports routing as not configured (`503 ROUTING_NOT_CONFIGURED`). External OSM/Google Maps links work when real non-`[0, 0]` coordinates exist.
- **No live GPS tracking / Socket.IO** and no email verification / password reset flows yet.
- **No automated frontend E2E tests** (only `npm run build` is scripted for the frontend).
- **Local dev proxy note:** When running the backend locally on port `5055`, the frontend must run with `VITE_API_PROXY_TARGET=http://127.0.0.1:5055` (via `frontend/.env` or inline env var).
