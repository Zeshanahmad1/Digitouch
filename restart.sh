#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1

echo "1/4 Stopping old servers..."
for p in 8080 19263; do
  if command -v fuser >/dev/null 2>&1; then fuser -k -9 "$p"/tcp >/dev/null 2>&1; fi
  if command -v lsof >/dev/null 2>&1; then lsof -ti:"$p" 2>/dev/null | xargs -r kill -9 2>/dev/null; fi
done
pkill -f "api-server/dist/index.mjs" 2>/dev/null
pkill -f "operation-database-system.*vite" 2>/dev/null
sleep 2

echo "2/4 Building the API (this is what makes new code and new routes appear)..."
if ! pnpm --filter @workspace/api-server run build; then
  echo; echo "BUILD FAILED. Fix the error above, then run:  bash restart.sh"; exit 1
fi

echo "3/4 Starting API and web app..."
NODE_ENV=development PORT=8080 nohup node --enable-source-maps artifacts/api-server/dist/index.mjs > /tmp/api.log 2>&1 &
PORT=19263 BASE_PATH=/ nohup pnpm --filter @workspace/operation-database-system run dev > /tmp/web.log 2>&1 &

echo "4/4 Waiting for the API..."
for i in $(seq 1 40); do
  if curl -fsS http://localhost:8080/api/healthz >/dev/null 2>&1; then
    echo "OK: API is up on 8080. Web app is starting on 19263 (give it 10-20 seconds)."
    echo "Logs:  tail -f /tmp/api.log   |   tail -f /tmp/web.log"
    exit 0
  fi
  sleep 1
done
echo "The API did not answer in 40 seconds. Last lines of its log:"; tail -n 25 /tmp/api.log
exit 1
