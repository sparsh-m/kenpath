# WardPravah

A Marathi-first civic complaint workflow for Mumbai's wards. So far this repository holds the database: schema, seed data and a catalogue of civic rules. The app is not built yet.

## Run

Needs Docker with Compose.

```sh
docker compose up -d --wait db
docker compose run --rm migrate
```

PostgreSQL is then on `127.0.0.1:5433`, database `wardpravah`, user `postgres`, password `localdev` (set `POSTGRES_PASSWORD` before the first run to change it).

## Test

```sh
docker compose exec -T db psql -U postgres -d wardpravah -f - < db/tests/data_model.sql
```

## What is in the database

- 26 administrative wards with boundaries
- 60 complaint types in 10 categories, mapped to departments
- Designations and demo staff
- 41 provisions from Mumbai and Maharashtra law, mapped to complaint types

## Demo data

This is a demonstration, not an official BMC system.

- Deadlines, checklists, designations, Marathi names and staff are invented.
- The P/East and K/North ward boundaries are approximations.
- The rule extracts have not been checked against the printed law and may be out of date.
- Demo staff IDs include `ADM001`, `CO001`, `WO001` and `FO001`; all use the password `Demo@12345`.

Ward boundaries are credited in `db/data/SOURCE.md`.
