# वार्डप्रवाह / WardPravah

A Marathi-first civic grievance and field work-order workflow application for Mumbai's municipal wards, built for Complaint Officers, Field Engineers, and Ward Officers — with instant `मराठी / EN` switching, spatial clustering, tamper-evident audit logging, and human-in-the-loop AI assistance at every step.

---

## 1. The Problem & Who It Affects

Every day, residents across Mumbai's 26 municipal wards report potholes, water pipe bursts, choked stormwater drains, broken streetlights, and uncollected waste through helplines, walk-in counters, and mobile portals. Under municipal service charters and the Maharashtra Right to Public Services (RTS) Act, urgent repairs carry **24–72 hour** deadlines.

On the ground, however, complaints routinely take **weeks** to resolve because of four bottlenecks:

1. **Fragmented intake & misrouting:** Citizen reports arrive in free-text Marathi, Hinglish, or English with rough locations. Citizen Facilitation Centre (CFC) clerks manually guess the department, miss duplicate reports from the same street, and route non-municipal issues (e.g., Western Railway or MMRDA roads) to BMC engineers—causing multi-day bounces.
2. **Paper-heavy field inspections:** Junior and Sub-Engineers work on phones outdoors in sunlight and poor connectivity, then re-type shorthand site notes into formal Marathi inspection reports, checklists, and registers.
3. **Bottlenecked Ward Officer review:** Assistant Commissioners (Ward Officers) must review photos, cost estimates, statutory rules, and conflicting field notes across dozens of cases before issuing a formal Marathi order—often without knowing whether a street is a chronic repeat hotspot or whether a "work done" photo is genuine.
4. **Weak closure & SLA visibility:** Overdue cases bury under newer arrivals, and closed cases lack an auditable trail tying citizen evidence, field inspection, official orders, and after-work photos together.

**Who WardPravah serves:**
- **Citizens** — file geo-pinned photo complaints in Marathi or English in under a minute without knowing municipal department codes.
- **Complaint Officers (CFC Clerks)** — triage incoming & walk-in complaints, spot emergencies/duplicates/other-agency issues, confirm priority and SLA, and route to the right field officer.
- **Field Officers (Junior / Sub-Engineers)** — manage prioritized mobile queues, complete site checklists, capture evidence, draft formal Marathi inspection reports, and upload completion proof.
- **Ward Officers (Assistant Commissioners)** — review dossiers, approve/return/reject with formal Marathi orders, verify flagged completion photos, inspect repeat-spot maps, and query ward performance in plain Marathi or English.
- **Administrators & Auditors** — manage staff accounts and verify the tamper-evident audit chain.

---

## 2. How the Workflow Works

WardPravah models the end-to-end municipal complaint lifecycle across five clear stages, with the **human officer always making the final call**:

```text
Citizen / Walk-in Intake
        │
        ▼
[1] Complaint Officer (Triage & Routing)
        │  Assign (normal or urgent half-deadline) │ Hold │ Flag for Ward Officer │ Refer Emergency (1916)
        ▼
[2] Field Officer (Site Inspection)
        │  Checklist + Site Photos + Severity + Cost Estimate + Marathi Report  (or Return misrouted case)
        ▼
[3] Ward Officer (Statutory Review & Decision)
        │  Approve with Marathi Order │ Return to Field Officer │ Reject with Reason & Order
        ▼
[4] Field Officer (Work Completion & Photo Proof)
        │  Upload 1–3 after-work photos (+ night-photo guidance for streetlights)
        ├── Clean photo & verified improvement ──► Closed
        └── Flagged authenticity / no improvement ──► [5] Ward Officer Completion Review (Accept & Close / Return)
```

### Role-by-Role Walkthrough
- **Citizen Filing (`/report`):** Passwordless mobile sign-in, 1–3 photos, optional Marathi/English description, automatic phone GPS with OpenStreetMap pin fallback, automatic PostGIS ward detection, and a tracking number (`WP-YYYY-NNNNNN`).
- **Complaint Officer (`/complaint-officer`, `/complaint-officer/new`):** Swipeable mobile-friendly priority deck (overdue first, then urgency score and repeat/duplicate counts). Officers confirm complaint type, department, severity, and normal vs. urgent half-deadline; override priority with a reason; attach or curate verbatim municipal rules; put cases on hold; log `1916` emergency referrals; flag duplicates/other-agency cases for the Ward Officer; or register walk-in/telephone complaints. Complaint Officers cannot close cases.
- **Field Officer (`/field-officer`, `/field-officer/[id]`):** Four focused tabs (`To inspect`, `To complete`, `Submitted`, `Closed`). On site, officers review citizen photos and map pins, fill type-specific checklists, capture photos via in-app camera + GPS (or file upload), estimate repair cost, save drafts, submit inspection reports, or return wrongly routed cases. Approved cases move to `To complete` with the Ward Officer's order and after-work photo upload.
- **Ward Officer (`/ward-officer`, `/ward-officer/[id]`, `/ward-officer/spots`, `/ward-officer/ask`):** Four case tabs (`To review`, `Flagged`, `Completion review`, `Decided`) plus two oversight screens:
  - **Case Review:** Inspects citizen + field photos, checklist results, cost, applicable rules, and full case history before issuing an explicit **Approve**, **Return**, or **Reject** decision.
  - **Completion Review:** Side-by-side before/after photo verification when a completion upload is flagged, allowing the Ward Officer to **Accept & close** or **Return to Field Officer**.
  - **Repeat Complaint Spots (`/ward-officer/spots`):** Interactive MapLibre cluster map of chronic hotspots (30 days, 90 days, or all time) where multiple non-rejected complaints cluster within 50 m (same type) or 150 m (semantic match).
  - **Ward Q&A (`/ward-officer/ask`):** Ask operational questions in Marathi or English (or run 4 offline quick-report presets) and see the plain-language answer alongside the exact read-only SQL executed and returned rows.
- **Deadlines, Overdue Tracking & Case History:** Every complaint type carries a default SLA snapshotted onto the case at assignment (counted from filing). An advisory-locked background sweeper marks breached cases overdue and logs breach events. Every state transition, override, and decision appears on the case's immutable timeline and in `/admin/audit`.

---

## 3. Where AI Helps — and Why

Every AI feature is designed around one non-negotiable rule: **AI only suggests or flags; humans always decide; and every step works cleanly offline or when no API key is configured.**

| Workflow Step | Where AI Helps | Why It Genuinely Helps | Offline / Failure Fallback |
| :--- | :--- | :--- | :--- |
| **Intake & Triage** | **Marathi→English translation + Jev decision model** suggests complaint type, severity probability (queue urgency), and normal vs. urgent half-deadline | Citizens don't know 60 municipal categories; ranking urgent safety hazards first stops critical cases from sitting behind routine ones | Officers pick type/severity/SLA manually; queue still ranks by overdue status, repeats, and duplicates |
| **Duplicate & Agency Flags** | **Multimodal vision + `pgvector` embeddings + PostGIS** flags likely duplicates (≤150 m), life-safety emergencies, and non-BMC jurisdictions (Railways, MMRDA, PWD) | Eliminates multi-day cross-department bounces and consolidates duplicate complaints from the same street | Spatial + type PostGIS duplicate detection (≤50 m) still runs with zero AI calls |
| **Civic Rule Matching** | **Vector retrieval + Jev selection** matches verbatim provisions from a 41-rule Mumbai/Maharashtra legal catalogue | Prevents hallucinated law citations; shows officers exact statutory text with an explicit *"advisory only — not a finding of guilt"* notice | Officers can manually attach, accept, or remove any catalogue rule |
| **Field Inspection** | **On-demand gap check & Marathi report draft** inspects checklist, photos, remarks, and cost to flag missing evidence and draft a formal Marathi report | Field engineers spend minutes tapping checklists instead of writing formal Marathi prose on a phone screen; drafts are never auto-inserted until the officer clicks *Use AI draft* | Deterministic completeness checks (unchecked items, missing photos/cost/streetlight ref) and manual drafting always work |
| **Ward Officer Review** | **Case summary, contradiction checks & Marathi order draft** highlights discrepancies (e.g., severity mismatch, ₹0 high-severity cost, unaddressed gaps) and drafts formal Marathi Approve/Reject orders | Cuts Ward Officer dossier reading time and surfaces hidden inconsistencies before signing an order | Deterministic contradiction checks always run; orders can be written manually |
| **Work Completion Verification** | **Before/after vision comparison + pure-Node photo authenticity checks** (SHA-256 reuse across cases, capture/EXIF GPS distance, EXIF/XMP/C2PA/editor metadata) | Stops recycled citizen photos or unchanged-site closures from slipping through; suspicious uploads automatically route to Ward Officer Completion Review | SHA-256 reuse, GPS distance, and EXIF/XMP/C2PA checks run 100% locally in Node with zero external API calls |
| **Ward Oversight Q&A** | **Marathi/English natural-language → read-only PostgreSQL SQL** executed under strict Row-Level Security | Lets Ward Officers inspect pending load, overdue hotspots, and department backlogs in Marathi without waiting for weekly spreadsheets | 4 deterministic offline quick-report presets run through the same RLS-protected SQL role |

---

## 4. Measuring Impact & Why It Will Work

WardPravah instruments the workflow directly through PostgreSQL state timestamps and the append-only audit log, enabling concrete before/after measurement during a single-ward pilot (e.g., K/West or G/North):

### Core Impact Metrics
1. **End-to-End Resolution Time & Overdue Rate:** Median hours from `created_at` → `assigned` → `inspected` → `approved` → `closed`, and % of cases breaching `deadline_at` (tracked per department and complaint type).
2. **Routing Accuracy (Bounce Rate):** % of assigned cases returned by Field Officers (`case_returned`) or resolved as non-BMC / duplicate flags—measuring whether AI triage and duplicate warnings cut wasted field visits.
3. **Officer Time Saved & AI Acceptance Rate:** Measured via `ai_draft_edited`, `ai_order_edited`, and override records (`priority_overridden`, type/deadline agreement on `case_assigned`). High acceptance with light edits confirms AI is genuinely useful rather than noisy.
4. **Closure Integrity:** % of completion uploads held by before/after comparison or photo authenticity checks, and % of closed locations that generate a repeat complaint within 30–90 days (`repeat_count`).
5. **Chronic Hotspot Reduction:** Month-over-month drop in active clusters on `/ward-officer/spots`, showing whether Ward Officers convert reactive repairs into preventative works.

### Why This Approach Will Work on the Ground
- **Built for real municipal constraints:** High-contrast mobile layouts for outdoor field work, Marathi-first UI with zero jargon, and progressive enhancement so slow 4G networks never stall an officer.
- **No "AI magic" lock-in:** Because every form works deterministically without OpenRouter, a network blip or API outage never stops a ward office from operating.
- **Trust through transparency:** Officers see *why* a case is ranked first (time left, repeat count, duplicates), *which* verbatim statute matched, *what* SQL answered their Ward Q&A question, and *every* edit in the case history.

---

## 5. Key Technical Decisions

- **Compact, Self-Contained Stack:** **Next.js 16 (App Router, TypeScript, Tailwind CSS)** + **PostgreSQL 16 (`pgvector` + PostGIS)** + **OpenRouter** + **MapLibre / OpenStreetMap**. Spatial queries (`ST_Contains`, `ST_DWithin`, `ST_ClusterDBSCAN`), vector similarity (`hnsw`), full-text/relational state, and scheduled deadline sweeping all run inside PostgreSQL—avoiding separate Redis, vector DB, or cron services.
- **Raw Parameterized SQL (`postgres` + `dbmate`):** No ORM or query builder. Spatial joins, advisory locks, triggers, `security_barrier` views, and RLS policies are written cleanly in versioned SQL migrations (`db/migrations/`) and verified by an automated 5-category database audit suite (migration reversibility, constraints/triggers, privilege matrix, adversarial RLS tests, and `EXPLAIN ANALYZE` latency checks at 3,000+ cases).
- **Database-Enforced Security & Tamper-Evident Audit Log:**
  - **Four least-privilege PostgreSQL roles:** `postgres` (migrations), `wardpravah_app` (app runtime; append-only on `audit_log`), `auditor` (read-only on `audit_log`), and `wardpravah_qa` (`default_transaction_read_only = on`, 3 s `statement_timeout`, zero access to `users` or PII).
  - **SHA-256 Hash-Chained Audit Log:** Every row's checksum chains to the previous entry inside PostgreSQL, with DB triggers blocking updates/deletes even from table owners; `/admin/audit` verifies the entire chain.
  - **Fail-Closed Row-Level Security for AI Q&A:** Ward Q&A sets `app.allowed_wards` via a one-shot `SECURITY DEFINER` function (`pg_catalog.set_config` revoked from `PUBLIC` and `wardpravah_qa`) and queries phone-stripped `security_invoker`, `security_barrier` views—enforcing ward isolation in PostgreSQL rather than trusting LLM prompts.
  - **Hardened Sessions:** 15-minute JWT access tokens (`jose`, `HttpOnly`/`SameSite`/`Secure`) + rotating hashed refresh tokens with reuse detection, 4-hour session lifetime, per-request active-account checks, and 5-strike admin-reset lockout.
- **English Canonical DB, Marathi-First UI:** All database records use English enums and canonical text (`web/messages/mr.json` and `web/messages/mr-data.json` hold Marathi UI strings, labels, and checklists), keeping SQL analytics, embeddings, and bilingual switching consistent with zero translation drift.
- **Performance & Mobile 4G Optimization:** Streaming `GET`/`HEAD /photos/[id]` with `ETag`/`304` and ward-scoped access checks; incremental `O(N)` repeat-spot triggers; in-process TTL caching for static reference tables; click-to-load `maplibre-gl` on `/ward-officer/spots`; lock-free bcrypt verification fast-path; and an isolated background worker pool so async AI intake never starves foreground officer requests.

---

## 6. Running Locally

Requires **Docker** with **Docker Compose**.

### Quick Start
The default configuration works out of the box for local development. To customize passwords, secrets, or add an OpenRouter key for AI features, copy `.env.example` to `.env` and edit it.

```sh
# 1. Build and start PostgreSQL (PostGIS + pgvector), run migrations, and start the web app
docker compose up -d --build --wait web

# 2. Seed demo wards, 60 complaint types, 41 civic rules, sample complaints, and demo staff
docker compose exec web node scripts/seed.mjs

# 3. (Optional, when OPENROUTER_API_KEY is set) Pre-warm embeddings for the 41 civic rules
docker compose exec web node scripts/embed-rules.mjs
```

Open **http://127.0.0.1:3000** in your browser.

PostgreSQL is exposed locally at `127.0.0.1:5433` (`wardpravah`, user `postgres`, default password `localdev`).

### Demo Accounts & Test Walkthrough
After running `scripts/seed.mjs`, sign in at **http://127.0.0.1:3000/sign-in** with password **`Demo@12345`**:

| Role | Staff ID(s) | Scope | What to Try |
| :--- | :--- | :--- | :--- |
| **Citizen** | Any 10-digit number at `/report` | All 26 wards | File a photo complaint with map pin (OTP shown on screen in demo mode) |
| **Complaint Officer** | `CO001` | K/West, G/North | Triage priority cards, check duplicate/emergency flags, attach rules, assign or file walk-in at `/complaint-officer/new` |
| **Field Officer** | `FO001`, `FO002` | K/West, G/North | Inspect assigned cases, run AI gap check & Marathi draft, submit report, or upload completion proof (`FO002` has a streetlight case ready to complete) |
| **Ward Officer** | `WO001`, `WO002` | K/West (`WO001`), G/North (`WO002`) | Review AI summary/contradictions, Approve/Return/Reject with Marathi order, inspect `/ward-officer/spots`, query `/ward-officer/ask` |
| **Administrator** | `ADM001` | System-wide | Manage staff at `/admin`, verify SHA-256 hash chain at `/admin/audit` |

To create an additional administrator or reset one from the CLI:

```sh
docker compose exec web node scripts/admin.mjs ADM002 "Administrator Name"
```

### Running the Full Test Suite
```sh
# Runs full DB schema, migration reversibility, privilege/RLS/EXPLAIN audit, and 14 E2E suites
# on an isolated throwaway Docker stack (requires Python 3)
./tests/run.sh
```

---

## 7. Production Deployment Notes

Before exposing an instance on the public internet:
- Serve over **HTTPS** behind a trusted reverse proxy (e.g., Caddy) so mobile GPS, in-app camera capture, and `COOKIE_SECURE=true` work properly.
- Set a strong `JWT_SECRET` (`openssl rand -hex 32`), `COOKIE_SECURE=true`, and `TRUST_PROXY=true`.
- Replace all default database passwords (`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `AUDITOR_DB_PASSWORD`, `QA_DB_PASSWORD`) using alphanumeric characters only.
- Change or remove seeded demo accounts and set `CITIZEN_DEMO_CODE=false` once connected to a real SMS/WhatsApp OTP gateway.
- Note that OpenStreetMap free tiles are intended for light use; configure a tile provider for high-volume production traffic.

---

## 8. Data & Demo Caveats

This is a demonstration application, not an official BMC system.
- Ward boundaries cover 26 administrative wards (credited in [`db/data/SOURCE.md`](db/data/SOURCE.md); P/East and K/North boundaries are approximations).
- Seeded staff, complaint checklists, deadlines, Marathi translations, and sample urgency scores are demonstration data.
- The 41 statutory provisions in the civic rule catalogue are extracted for demonstration and have not been legally verified against official gazetted reprints.
