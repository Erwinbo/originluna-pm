#!/usr/bin/env bash
# Start Originluna PM on 127.0.0.1:8050 (single process, no build step).
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-/usr/local/bin/python3}"
HOST="${PM_HOST:-127.0.0.1}"
PORT="${PM_PORT:-8050}"
exec "$PY" -m uvicorn app.main:app --host "$HOST" --port "$PORT"
