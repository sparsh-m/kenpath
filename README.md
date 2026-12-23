# WardPravah

A Marathi-first civic complaint workflow for Mumbai's wards. So far this repository holds the database (schema, seed data and a catalogue of civic rules), staff sign-in with roles, an administrator panel with an audit log, citizen complaint filing, routing by the Complaint Officer, field inspection and completion photo closure by the Field Officer, Ward Officer review and decision, deadlines and overdue tracking with a background sweeper, per-case history, and a screen listing the complaint types, all in Marathi and English.

## Run

Needs Docker with Compose.

The defaults work for a local run. To change the database passwords, token key or cookie setting, copy `.env.example` to `.env` and edit it.

```sh
docker compose up -d --build --wait web
```

This also starts the database and applies the migrations. Then add the demo staff and complaints, and open http://127.0.0.1:3000:

```sh
docker compose exec web node scripts/seed.mjs
```

The seed command is for demonstration only: its staff password is public.

PostgreSQL is then on `127.0.0.1:5433`, database `wardpravah`, user `postgres`, password `localdev` (set `POSTGRES_PASSWORD` before the first run to change it).

## Staff sign-in

Open http://127.0.0.1:3000/sign-in and use a demo account (below). To create another administrator, or reset one:

```sh
docker compose exec web node scripts/admin.mjs ADM002 "Name"
```

The administrator adds other staff, who get a temporary password to change at first sign-in. A sign-in lasts 4 hours. The fifth wrong password in a row blocks the account until the administrator resets it.

Before putting this online:

- Serve it over HTTPS and set `COOKIE_SECURE=true` along with a strong `JWT_SECRET` (`openssl rand -hex 32`) and `PRODUCTION_STRICT=true`. `COOKIE_SECURE=false` is only for local `http` development.
- Put it behind a reverse proxy that sets `X-Forwarded-For` and set `TRUST_PROXY=true`. Without `TRUST_PROXY=true`, `X-Forwarded-For` is ignored so clients cannot spoof rate-limit addresses.
- Change or remove the demo accounts and set strong database passwords (`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `AUDITOR_DB_PASSWORD`, `QA_DB_PASSWORD`).

## Citizen filing

At `/report`, a citizen signs in with a mobile number, adds 1 to 3 photos and an optional description, and submits. The location comes from the phone; if that fails, the citizen taps the map. The database works out the ward. The citizen gets a tracking number.

- **The sign-in code is shown on the screen.** No message is sent, so anyone can claim any number. Set `CITIZEN_DEMO_CODE=false` anywhere real.
- With `OPENROUTER_API_KEY` set, the Jev decision model then suggests the complaint type. The suggestion decides nothing, and filing works without it. The photos and description are sent to OpenRouter.
- Map tiles come from [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/), whose free tiles are only for light use.
- Phones give their location only to pages served over HTTPS or from the device itself.

## Routing

Sign in as `CO001`. Complaints in the officer's wards appear as cards, most urgent first. Slide through them, open one, then assign it to a Field Officer, put it on hold, flag it for the Ward Officer, or log an emergency referral to `1916` or emergency services. The Complaint Officer cannot close a case. Complaints from walk-ins and callers are registered at `/complaint-officer/new`.

- With `OPENROUTER_API_KEY` set, Marathi descriptions (Devanagari) are optionally translated to English before Jev while preserving the original Marathi text (`JEV_TRANSLATE_MARATHI`), Jev suggests a type, severity, and normal vs urgent half-deadline, OpenRouter text embeddings (`EMBEDDING_MODEL`) + PostGIS flag likely duplicates, a multimodal chat call (`AI_FLAG_MODEL`) flags emergencies and non-BMC agencies, and rule matching (`pgvector` over lazily embedded catalogue rules + type mapping -> Jev `/decisions` selection) suggests applicable civic rules/policies (`X12`, `AI17`, `AI18`). Officers can accept, remove, or manually attach verbatim rules from the 41-provision catalogue (even when AI is off), with unchecked-provision warnings and an explicit "not a finding of guilt" notice. Every step works without AI: spatial+type duplicate detection still runs when OpenRouter is unset or fails, and queues combine Jev risk with DB-counted time left, spot repeats, and duplicates (with officer priority overrides and urgent half-deadline confirmation). The urgency shown on seeded complaints is invented and labelled "demo value".

To pre-warm rule embeddings from the CLI instead of waiting for lazy intake backfill:

```sh
docker compose exec web node scripts/embed-rules.mjs
```

## Field inspection & completion

Sign in as `FO001` (or `FO002` for the seeded `To complete` streetlight case). Assigned cases appear in `/field-officer`, overdue first and then by urgency. Open a case to see its photos, map location, checklist and case history, save a draft or submit the inspection report with inspection photos (in-app camera + GPS capture with file-picker fallback, plus SHA-256 reuse and pure-Node EXIF/XMP/C2PA checks surfaced as advisory warnings), remarks, severity and estimated cost (working without AI), or return a wrongly routed case to the Complaint Officer. With `OPENROUTER_API_KEY` set, the officer can trigger on-demand AI gap checking (`AI5`, combining deterministic checklist/photo/remarks/cost/streetlight checks with multimodal photo & rule review) and Marathi inspection report drafting (`AI6`), then inspect, edit, or replace the suggested Marathi text before submitting (tracked via `ai_draft_edited` in case history); when OpenRouter is unset or fails, deterministic completeness checks and manual drafting/submission still work (`T1`). Cases returned by a Ward Officer reappear with the Ward Officer's note and the earlier submission for reference. Approved cases appear under **To complete** with the Ward Officer's confirmed order (and night-photo guidance for streetlight faults); uploading 1 to 3 completion photos runs `AI14` authenticity checks (SHA-256 reuse across `complaint_photos`, capture/EXIF GPS distance vs complaint location, and pure-Node JPEG/PNG EXIF/XMP/C2PA/editing-tool inspection, where absence proves nothing) and synchronous `AI9` before/after comparison when `OPENROUTER_API_KEY` is set. Clean uploads close immediately (`closed`), while `not_improved`, `cannot_tell`, or any `AI14` flag holds the case in `completion_review` for Ward Officer review (`W3`).

## Ward review

Sign in as `WO001` (K/West) or `WO002` (G/North). Inspected, flagged, and held completion-review cases in the officer's wards appear in `/ward-officer`. Open a case to review citizen and inspection photos, checklist results, cost estimate, and case history, then approve with a confirmed order, return to the Field Officer for more inspection, reject with a reason and order, or resolve flagged cases (close with duplicate linking or return to the Complaint Officer). For completion uploads held by `AI9` or `AI14` (`Completion review` tab, `W3`), the Ward Officer compares before/after photos alongside `AI9` verdicts and `AI14` flags and either **Accept & close** (`completion_accepted`) or **Return to Field Officer** (`completion_returned`) with a reason so a genuine completion photo can be uploaded. For inspected cases, deterministic contradiction checks (severity mismatches, unchecked checklist items, unaddressed `AI5` gaps, ₹0 high-severity cost, missing streetlight supplier ref, unresolved intake flags/duplicates) always run (`T1`); when `OPENROUTER_API_KEY` is set, `AI7` (case summary and multimodal contradiction checks) and `AI8` (formal Marathi order draft) are generated automatically after inspection submission and can be refreshed on demand in the officer's active language, with explicit non-destructive buttons to copy the Marathi draft into Approve or Reject (`ai_order_edited` tracked in case history).

- **Repeat complaint spots (`/ward-officer/spots`, `AI10`, `W4`)**: Clusters non-rejected complaints in the officer's wards over 30 days, 90 days, or all time using PostGIS `ST_ClusterDBSCAN` (50 m, same effective type, offline-capable per `T1`) enriched with `complaint_duplicate_candidates` and pgvector semantic matches (`<= 150 m`, cosine `>= 0.72`), plotted on an interactive MapLibre map with linked spot cards.
- **Marathi Q&A (`/ward-officer/ask`, `AI11`, `W5`, `X11`, `T5`)**: Generates read-only PostgreSQL `SELECT` queries from Marathi/English questions (plus 4 offline `T1` quick-report presets) and runs them via the dedicated `wardpravah_qa` DB role inside a `READ ONLY` transaction with `statement_timeout`, a 100-row cap, PostgreSQL Row-Level Security (`app.allowed_wards` from the officer's login), and phone-stripped `security_invoker` views (`qa_*`). Every question and generated SQL query is logged in `audit_log` (`ward_question_asked`), and the executed SQL and returned rows are shown alongside the Marathi answer.

## Deadlines and overdue

Each complaint type has a default SLA (`deadline_hours`), counted from filing when the Complaint Officer assigns the case (snapshotted on the case). A background sweeper (`web/instrumentation.ts`) runs inside the Next.js server with a PostgreSQL advisory lock (`DEADLINE_SWEEP_INTERVAL_MS`, default 60s), marking active cases past their deadline (`overdue_at`) and recording `case_overdue` in `audit_log` and case history. Overdue cases sort first across Complaint Officer, Field Officer, and Ward Officer queues with time-remaining and overdue-by indicators, and the clock stops once a case is `rejected` or `closed`.

## Audit log

Sign-ins, wrong passwords and account changes are recorded. The administrator reads them at `/admin/audit`.

- The app connects to the database as `wardpravah_app`, which can add entries but not read, edit or delete them. The screen connects as `auditor`, which can only read the log. The database also refuses edits from its owner.
- Each entry's checksum covers the one before it, and the screen reports the first entry that does not match.
- Someone with full database access can still delete the newest entries or rewrite the whole chain. Keep a copy of the latest checksum outside the system to detect that.

## Languages

The database holds English only. Marathi screen text is in `web/messages/mr.json`, and Marathi names and checklist items are in `web/messages/mr-data.json`.

## Test

```sh
# everything, on a fresh copy that is removed afterwards (needs Python 3)
tests/run.sh
```

Database checks run `db/tests/data_model.sql`, `tests/db_audit.py` (migration reversibility & catalog parity via `dbmate`, constraints/triggers/delete guards, role privilege matrix, adversarial PostgreSQL RLS/security-barrier/sandbox checks, and 3,000-complaint `EXPLAIN (ANALYZE, BUFFERS)` plan & latency assertions in `db/tests/comprehensive_audit.sql`), followed by the 14 Python end-to-end suites.

## What is in the database

- 26 administrative wards with boundaries
- 60 complaint types in 10 categories, mapped to departments
- Designations and demo staff
- 41 provisions from Mumbai and Maharashtra law, mapped to complaint types

## Demo data

This is a demonstration, not an official BMC system.

- Deadlines, checklists, designations, Marathi translations and staff are invented.
- The P/East and K/North ward boundaries are approximations.
- The rule extracts have not been checked against the printed law and may be out of date.
- After seeding, demo staff IDs include `ADM001`, `CO001`, `WO001` and `FO001`; all use the password `Demo@12345`.

Ward boundaries are credited in `db/data/SOURCE.md`.
