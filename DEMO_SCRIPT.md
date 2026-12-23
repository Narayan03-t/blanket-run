# Blanket Run — Demo Video Script (Target: 2 min 40 sec)

> **Goal:** Stay safely **under the 3-minute hard cap** (aim for 2:35–2:45).
> Pre-open tabs before recording, zoom browser to ~110% for crisp text, and avoid typing long passwords on camera.

---

## 0:00 – 0:20 | Hook & Problem (20s)

- **Screen:** Dashboard (`http://[CURRENT_EC2_PUBLIC_IP]/`) — clean, warm neutral UI showing live **System Readiness** (`Backend API: Healthy`, `MongoDB Atlas: Connected`, `Maps & Routing: Not configured`, `Live GPS Tracking: Coming soon`). *(For local rehearsals, substitute `http://localhost:5173/`.)*
- **Narration:**
  > "Every winter, volunteer groups collect blankets and jackets faster than spreadsheets can coordinate them. Pickups get double-claimed, donor home addresses leak in group chats, and no one knows whether items reached a shelter. **Blanket Run** is a role-based logistics platform built to coordinate real winter donations from offer to verified shelter handoff."

---

## 0:20 – 0:40 | Auth, Security & Role Onboarding (20s)

- **Screen:** Click **Create account** (`/register`). Toggle **Donor** ↔ **Shelter Manager** (briefly show shelter profile fields + pending-verification note; highlight that Admin/Volunteer cannot be self-registered).
- **Narration:**
  > "Security starts at onboarding. Public signup allows only Donor or Shelter Manager—never Admin or Volunteer. Passwords use bcrypt hashing, sessions live in HTTP-only cookies backed by MongoDB, and CSRF tokens stay in memory only—nothing sensitive touches localStorage. Every new shelter starts strictly pending verification."

---

## 0:40 – 1:05 | Donor Offer & Privacy-First Dashboard (25s)

- **Screen:** Switch to signed-in **Donor** session → `/` (point out **`Restricted`** on Pickup Jobs with `Role scoped` badge—no confusing dash or leaked data!) → `/donations` (show a persisted donation with category, quantity, `available` status, and Pickup preference).
- **Narration:**
  > "As a donor, I log blankets, jackets, or winter essentials with pickup or drop-off details. Notice the dashboard stays honest and role-scoped: donors only see their own inventory and deliveries, while Pickup Jobs are explicitly restricted. Submitting a Pickup donation doesn't spam volunteers—it awaits matching with a verified shelter need."

---

## 1:05 – 1:35 | Shelter Verification, Request & Admin Allocation (30s)

- **Screen:** Switch to **Admin** session → `/admin` (briefly show the 5 tabs: **Overview**, **Users**, **Shelter Review**, **Operations**, **Audit Log**) → **Shelter Review** (verify a pending shelter) → `/shelter-requests` (approve a matching shelter request) → `/volunteer-pickups` → **Allocations** (show **Create Allocation** reserving exact inventory + **Publish Pickup**).
- **Narration:**
  > "Only administrators verify shelters and approve supply requests. In the Admin Console, live aggregates replace mock numbers, and every privileged action lands in an append-only audit log. When I allocate a donation to an approved request, atomic conditional updates prevent over-allocation, and publishing a pickup creates an anonymized job—showing only the neighborhood zone."

---

## 1:35 – 2:00 | Volunteer Pickup Race Safety & Delivery Confirmation (25s)

- **Screen:** Show **Volunteer** view (`/volunteer-pickups` → **Pickup Jobs**: **Claim Job** → **Start Pickup** → **Mark Picked Up**) → **Deliveries** (`/deliveries` → **Details**, show Leaflet/OpenStreetMap map + honest routing fallback message + external navigation links; confirm handoff button visible only to shelter manager/admin).
- **Narration:**
  > "A verified volunteer claims the job atomically so two volunteers can never grab the same pickup. Donor contact info unlocks only during an active assignment. On Deliveries, the Leaflet map uses real OpenStreetMap tiles, never draws fake routes when an external routing key isn't configured, and blocks volunteers from self-confirming handoffs—only the shelter manager or admin confirms the actual quantity delivered."

---

## 2:00 – 2:25 | Engineering Rigor & AWS EC2 Architecture (25s)

- **Screen:** Quick terminal frame showing prior local test output (`npm run check` with `0` errors and `npm test` with `36/36 passed` against `blanket_run_test`), plus GitHub repo tab `https://github.com/Narayan03-t/blanket-run`.
- **Narration:**
  > "Behind the UI are 36 sequential local integration tests covering RBAC, CSRF, pickup claim races, partial fulfillment, routing fallbacks, and concurrent last-admin protection. Blanket Run is deployed on AWS EC2, where Nginx serves the React frontend and proxies API traffic to our Express systemd service connected to MongoDB Atlas. Additional AWS services like S3, SES, and CloudWatch remain planned future work."

---

## 2:25 – 2:40 | Closing Impact (15s)

- **Screen:** Return cleanly to Dashboard (`/`) or GitHub README banner.
- **Narration:**
  > "Blanket Run keeps winter drives honest, private, and accountable—so every donated blanket can be traced safely to a shelter that actually needs it. Thank you for watching!"
