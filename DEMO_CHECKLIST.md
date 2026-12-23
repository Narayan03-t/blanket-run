# Blanket Run — Demo & Submission Checklist

> **Never put real passwords, MongoDB URIs, API keys, or session tokens in this file or on screen during recording.**

## 1A. Production Smoke-Test Checklist (AWS EC2)

- [ ] Open the current deployed EC2 URL: `http://[CURRENT_EC2_PUBLIC_IP]/` *(HTTP only; HTTPS is not configured).*
- [ ] Verify the Dashboard loads cleanly with the **AWS Deployment Active** banner once `/api/health` confirms connectivity.
- [ ] Verify `http://[CURRENT_EC2_PUBLIC_IP]/api/health` returns HTTP `200` with `status: "ok"`.
- [ ] Verify **MongoDB Atlas** reports **`Connected`** in **System Readiness**.
- [ ] Check sign-in and dashboard functionality without entering or recording real credentials on camera.
- [ ] Confirm **Maps & Routing** shows **`Not configured`** and **Live GPS Tracking** shows **`Coming soon`**.
- [ ] Confirm `.env` values, MongoDB URIs, API keys, and cookies are never exposed in screenshots or recordings.

## 1B. Local Development Pre-Check (Optional Local Rehearsal)

- [ ] Confirm local Docker MongoDB container is healthy: `docker compose ps` (`blanket-run-mongo` → `healthy`, `127.0.0.1:27018`).
- [ ] Start backend in Ubuntu WSL (Node 20+) or PowerShell on port `5055` (`cd backend && npm run dev`).
- [ ] Start frontend with explicit proxy target:
  - WSL: `cd frontend && VITE_API_PROXY_TARGET=http://127.0.0.1:5055 npm run dev`
  - PowerShell: `cd frontend; $env:VITE_API_PROXY_TARGET='http://127.0.0.1:5055'; npm run dev`
- [ ] Verify local health probe returns HTTP `200` with `database.status: "connected"`:
  `curl.exe http://127.0.0.1:5055/api/health`
- [ ] Confirm `http://localhost:5173` loads with zero console errors.
- [ ] Note: Production `/api/health` reports routing as not configured; explain the honest fallback rather than expecting a drawn road line.

## 2. Accounts / Roles Prepared (Use Separate Browser Profiles or Incognito)

- [ ] **Admin account** *(provisioned locally via `npm run role:set -- --email <email> --role admin` — none exists by default)*
- [ ] **Donor account** (existing or registered on `/register` → **Donor**)
- [ ] **Shelter Manager account** (existing or registered on `/register` → **Shelter Manager**, creates `pending` shelter)
- [ ] **Volunteer account** (registered on `/register`, promoted to `volunteer` in `/admin` → **Users**, profile saved & verified on `/volunteer-pickups`)

## 3. Screens & Features to Show

- [ ] `/` — Dashboard with **System Readiness** (`Backend API: Healthy`, `MongoDB Atlas: Connected`, `Maps & Routing: Not configured`, `Live GPS Tracking: Coming soon`), **AWS EC2 Deployment** sidebar card, and donor **`Restricted`** Pickup Jobs card.
- [ ] `/register` — Toggle **Donor** vs **Shelter Manager** (show shelter profile fields & note that Admin/Volunteer cannot be self-registered).
- [ ] `/donations` — Real persisted donation list (category, quantity, status, Pickup preference).
- [ ] `/admin` — **Overview**, **Users**, **Shelter Review** (verify/reject with required reason), **Operations**, and **Audit Log**.
- [ ] `/shelter-requests` — Shelter profile verification status, **New Request**, and admin **Approve**.
- [ ] `/volunteer-pickups` — **Allocations** (**Create Allocation**, **Publish Pickup**), **Volunteers**, **My Profile**, and **Pickup Jobs** (**Claim Job**).
- [ ] `/deliveries` — Delivery detail view, Leaflet + OpenStreetMap attribution, honest routing fallback notice, external nav links, and **Confirm Delivery Handoff** (full/partial).
- [ ] Terminal proof (optional, clearly labelled as local test results) — `npm run check`, `npm test` (`36/36 passed` against isolated `blanket_run_test`), and `npm run build` output.

## 4. Recording Checks

- [ ] Resolution `1080p` (1920×1080), browser zoom ~110% for readable tables.
- [ ] Hide bookmarks bar, close unrelated notifications/tabs, mute system popups.
- [ ] Do **not** open `.env`, `backend/.env`, DevTools cookies, or terminal commands containing secrets.
- [ ] Clear microphone audio; steady pace.
- [ ] **Final video duration is strictly under 3:00** (target `2:35–2:45`).
- [ ] Play back the exported video once from start to finish (check audio, blur/cropping, no clipped text).

## 5. Final Submission Checks

- [ ] Review `git status` and `git diff` — confirm `.env` and `backend/.env` are **not** staged or tracked.
- [ ] Commit and push updated docs (`README.md`, `SUBMISSION.md`, `DEMO_SCRIPT.md`, `DEMO_CHECKLIST.md`, `backend/src/models/README.md`) to `https://github.com/Narayan03-t/blanket-run` (you do this explicitly).
- [ ] Verify the GitHub repository link is public/accessible to judges.
- [ ] Upload demo video (YouTube Unlisted / Drive / required platform) and verify sharing permissions.
- [ ] Copy write-up from `SUBMISSION.md` into the hackathon submission form (keeping the **AWS** section strictly accurate to the EC2 + MongoDB Atlas deployment).
- [ ] Confirm the portal submission is recorded properly *(note: the Winter Hacks 2026 deadline of December 20, 2026, midnight IST has passed if reviewing after that time)*.
