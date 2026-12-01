#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "============================================================"
echo "  NiloGuard AIoT — Starting Physics/ML Backend + 3D Studio"
echo "============================================================"

cleanup() {
  echo ""
  echo "Shutting down NiloGuard services..."
  [[ -n "${BACKEND_PID:-}" ]] && kill "$BACKEND_PID" 2>/dev/null || true
  [[ -n "${FRONTEND_PID:-}" ]] && kill "$FRONTEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

cd "$ROOT_DIR/backend"
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

# Wait until backend responds
for i in $(seq 1 30); do
  if curl -s http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
    echo "✓ Backend ML NILM Engine online at http://127.0.0.1:8000"
    break
  fi
  sleep 0.5
done

cd "$ROOT_DIR/frontend"
pnpm dev --host 127.0.0.1 --port 5173 &
FRONTEND_PID=$!

echo "✓ 3D Digital Twin Studio launching at http://127.0.0.1:5173"
echo "  Press Ctrl+C to stop both services."

wait
