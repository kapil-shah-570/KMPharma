#!/usr/bin/env bash
# Production build of everything. Next.js output goes to .next-prod, so this is safe while `npm run dev` is running.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
export NEXT_DIST_DIR=.next-prod
npx --no-install concurrently -g -n api,company,buyer,admin -c blue,green,magenta,yellow "npm --prefix backend run build" "npm --prefix company-dashboard run build" "npm --prefix buyer-marketplace run build" "npm --prefix admin-dashboard run build"
status=$?
rm -rf company-dashboard/.next-prod/cache buyer-marketplace/.next-prod/cache admin-dashboard/.next-prod/cache   # ~700 MB each; regenerable
exit $status
