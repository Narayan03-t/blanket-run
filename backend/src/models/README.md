# Models

Active Mongoose models:

- `User.js` — Registered users with hashed passwords (`select: false`), normalized unique email index, role enum (`donor`, `volunteer`, `shelter_manager`, `admin`), and timestamps.
- `Session.js` — Server-backed HTTP-only cookie sessions storing only SHA-256 token hashes, per-session CSRF token, and MongoDB TTL expiration.
- `Donation.js` — Winter donation records owned by a `User` (`donor`), with allocation/fulfillment tracking fields, optional verified GeoJSON location, pickup windows, and private vs. redacted serialization.
- `Shelter.js` — Shelter profiles owned by a `shelter_manager`, with verification status (`pending`, `verified`, `rejected`, `suspended`), optional verified GeoJSON coordinates, sparse `2dsphere` index, and private vs. public serialization.
- `ShelterRequest.js` — Item-specific supply requests linked to verified active shelters, with urgency, quantities (`requested`, `allocated`, `delivered`), approval/rejection metadata, and status history.
- `AuditLog.js` — Append-only audit log for privileged verification and approval actions (no PII/secrets stored).
- `Allocation.js` — Inventory allocation records linking real `Donation`, `ShelterRequest`, and `Shelter` records.
- `VolunteerProfile.js` — Volunteer profiles with capacity, vehicle type, availability, and admin verification status.
- `PickupJob.js` — Pickup jobs linked to `volunteer_pickup` allocations with atomic claiming and privacy-scoped donor detail reveal.
- `Delivery.js` — Delivery handoff records linked to allocations, pickup jobs, donations, shelter requests, shelters, and volunteers, with idempotent inventory application.

Interactive maps, external routing, and live GPS tracking are deferred to subsequent approved phases.
