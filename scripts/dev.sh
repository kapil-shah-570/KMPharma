#!/usr/bin/env bash
# One command runs the whole project:
#   npm run dev   → development (live reload)      npm start → production builds (rebuilt only when code changed)
# Steps: install missing dependencies → start database/Redis/etc. → first-time seed → (start: build if stale) → run
#        API + worker + company/buyer/admin portals together. Ctrl+C stops everything.
# Set SKIP_INFRA=1 to manage MongoDB/Redis yourself.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
MODE="${1:-dev}"
APPS=(company-dashboard buyer-marketplace admin-dashboard)
ready() { [ -d "$1/node_modules" ] && [ -s "$1/package.json" ]; }
mkdir -p .data

# 1. Dependencies (first run, or after an app was added).
missing=0; for app in backend "${APPS[@]}"; do [ -s "$app/package.json" ] && ! ready "$app" && missing=1; done
if [ "$missing" = 1 ]; then echo "📦 Installing dependencies…"; bash scripts/install.sh || { echo "❌ Install failed (see .data/install-*.log)"; exit 1; }; fi
ready backend || { echo "❌ backend is not installed. Run: npm run install:all"; exit 1; }
[ -f backend/.env ] || { echo "❌ backend/.env is missing. Copy backend/.env.example to backend/.env and fill in the secrets."; exit 1; }

# 2. Infrastructure (MongoDB, Redis, and MinIO/Mailpit when Docker runs).
if [ "${SKIP_INFRA:-0}" != 1 ]; then bash scripts/infra.sh || { echo "❌ Infrastructure did not start; fix the message above (or set SKIP_INFRA=1)."; exit 1; }; fi

# 3. First run on this database: categories, regulatory rules and the super admin from backend/.env.
DB_KEY="$(grep -E '^MONGODB_URI=' backend/.env | tail -1 | cut -d= -f2- | sed -E 's#.*//([^/]*@)?##; s#[^A-Za-z0-9]+#_#g')"
if [ ! -f ".data/seeded-$DB_KEY" ]; then
  echo "🌱 First run: seeding the database…"
  npm --prefix backend run seed --silent && touch ".data/seeded-$DB_KEY" || echo "⚠️  Seeding failed; run 'npm run seed' after fixing the error above."
fi

# 4. Production: rebuild only what changed since the last build.
if [ "$MODE" = start ]; then
  export NEXT_DIST_DIR=.next-prod
  stale=0
  if [ ! -f backend/dist/src/server.js ] || [ -n "$(find backend/src -newer backend/dist/src/server.js -type f -print -quit 2>/dev/null)" ]; then stale=1; fi
  for app in "${APPS[@]}"; do
    ready "$app" || continue
    id="$app/.next-prod/BUILD_ID"
    if [ ! -f "$id" ] || [ -n "$(find "$app/src" "$app/next.config.ts" "$app/package.json" -newer "$id" -type f -print -quit 2>/dev/null)" ]; then stale=1; fi
  done
  if [ "$stale" = 1 ]; then echo "🔨 Code changed since the last build: building (this takes a few minutes)…"; bash scripts/build.sh || { echo "❌ Build failed; fix the errors above."; exit 1; }
  else echo "✓ Builds are up to date"; fi
fi

# 5. Run everything.
cmds=(); names=(); colors=()
add() { names+=("$1"); colors+=("$2"); cmds+=("$3"); }
if [ "$MODE" = dev ]; then add api blue "npm --prefix backend run dev"; add worker cyan "npm --prefix backend run worker"
else add api blue "npm --prefix backend start"; add worker cyan "npm --prefix backend run start:worker"; fi
for app in "${APPS[@]}"; do
  case $app in company-dashboard) p=3000 c=green;; buyer-marketplace) p=3001 c=magenta;; admin-dashboard) p=3002 c=yellow;; esac
  if ready "$app"; then add "${app%%-*}" "$c" "npm --prefix $app run $MODE -- -p $p"
  else echo "⚠️  $app is not installed; skipping."; fi
done
echo ""
echo "  Company portal   → http://localhost:3000"
echo "  Buyer marketplace → http://localhost:3001"
echo "  Admin portal      → http://localhost:3002"
echo "  API               → http://localhost:4000$([ "$MODE" = dev ] && echo "  (docs: /docs)")"
echo "  Ctrl+C stops everything."
echo ""
IFS=,; exec npx --no-install concurrently -k -n "${names[*]}" -c "${colors[*]}" "${cmds[@]}"
