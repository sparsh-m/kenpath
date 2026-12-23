#!/bin/sh
# Pulls latest commits, rebuilds and restarts the production stack (db, migrate, passwords, web, caddy),
# prunes dangling images, and prints container health and memory limits.
set -eu
cd "$(dirname "$0")"

if [ ! -f Caddyfile ]; then
  echo "Missing Caddyfile. Copy Caddyfile.example to Caddyfile and set your domain." >&2
  exit 1
fi

git pull --ff-only
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build --wait
docker image prune -f >/dev/null 2>&1 || true
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"
