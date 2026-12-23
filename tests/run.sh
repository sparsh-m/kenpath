#!/bin/sh
# Builds a fresh copy of the app, runs every test against it and removes it. Needs Docker and Python 3.
set -eu
cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME=wardpravah-test
export COMPOSE_FILE=docker-compose.yml:tests/compose.test.yml
export WARDPRAVAH_TEST_URL=http://127.0.0.1:3100

trap 'docker compose down -v --rmi local >/dev/null 2>&1' EXIT
docker compose down -v >/dev/null 2>&1
docker compose up -d --build --wait web
docker compose exec -T web node scripts/seed.mjs
docker compose exec -T web node scripts/seed.mjs   # a second run must change nothing
docker compose exec -T db psql -U postgres -d wardpravah -f - < db/tests/data_model.sql
python3 tests/db_audit.py
python3 tests/filing.py
python3 tests/routing.py
python3 tests/inspection.py
python3 tests/draft.py
python3 tests/ward.py
python3 tests/summary.py
python3 tests/closure.py
python3 tests/photo_verify.py
python3 tests/deadlines.py
python3 tests/flags.py
python3 tests/priority.py
python3 tests/rules.py
python3 tests/oversight.py
python3 tests/sign_in.py
