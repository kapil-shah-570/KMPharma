#!/usr/bin/env bash
# Installs every project that is present (in parallel). Missing projects are skipped with a warning.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
pids=(); names=()
for app in backend company-dashboard buyer-marketplace admin-dashboard; do
  if [ -s "$app/package.json" ] && [ -s "$app/package-lock.json" ]; then
    ( cd "$app" && npm install --no-audit --no-fund --loglevel=error > "../.data/install-$app.log" 2>&1 ) & pids+=($!); names+=("$app")
  else echo "⚠️  $app is not fully copied yet; skipped (re-run 'npm run install:all' later)."; fi
done
mkdir -p .data; fail=0
for i in "${!pids[@]}"; do if wait "${pids[$i]}"; then echo "✅ ${names[$i]} installed"; else echo "❌ ${names[$i]} failed (see .data/install-${names[$i]}.log)"; fail=1; fi; done
exit $fail
