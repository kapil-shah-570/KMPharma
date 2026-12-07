#!/usr/bin/env bash
# Starts whatever local infrastructure is not already running, matching backend/.env:
#   MongoDB (replica set, needed for transactions) · Redis · and, when Docker is running, MinIO (file uploads) + Mailpit (test inbox).
# Anything already listening on its port is left alone, so it is safe to run every time.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/backend/.env"
open_port() { nc -z 127.0.0.1 "$1" >/dev/null 2>&1; }
env_val() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'; }

MONGO_URI="$(env_val MONGODB_URI)"; MONGO_URI="${MONGO_URI:-mongodb://127.0.0.1:27018/kmpharma?replicaSet=rs0}"
MONGO_PORT="$(echo "$MONGO_URI" | sed -E 's#^mongodb(\+srv)?://([^@/]*@)?[^:/]+:([0-9]+).*#\3#')"; [[ "$MONGO_PORT" =~ ^[0-9]+$ ]] || MONGO_PORT=27017
REDIS_PORT="$(env_val REDIS_URL | sed -E 's#.*:([0-9]+).*#\1#')"; [[ "$REDIS_PORT" =~ ^[0-9]+$ ]] || REDIS_PORT=6379
DOCKER=0; docker info >/dev/null 2>&1 && DOCKER=1
COMPOSE=(docker compose -f "$ROOT/backend/docker-compose.yml")
mkdir -p "$ROOT/.data"

# ---- MongoDB ----
if open_port "$MONGO_PORT"; then echo "✓ MongoDB already running on :$MONGO_PORT"
elif [ "$DOCKER" = 1 ] && [ "$MONGO_PORT" = 27017 ]; then echo "▶ MongoDB (Docker) on :27017"; "${COMPOSE[@]}" up -d mongo >/dev/null
elif command -v mongod >/dev/null; then
  echo "▶ MongoDB (local) on :$MONGO_PORT"
  mkdir -p "$ROOT/.data/mongo"
  mongod --replSet rs0 --port "$MONGO_PORT" --bind_ip 127.0.0.1 --dbpath "$ROOT/.data/mongo" --fork --logpath "$ROOT/.data/mongod.log" </dev/null >/dev/null 2>&1 \
    || { echo "❌ mongod failed to start (see .data/mongod.log)"; exit 1; }
else echo "❌ MongoDB is not running on :$MONGO_PORT. Start Docker Desktop, or: brew install mongodb-community@7.0"; exit 1; fi

# Wait for Mongo, then make sure it is a replica set (transactions need one).
for _ in $(seq 1 30); do open_port "$MONGO_PORT" && break; sleep 1; done
if [ -d "$ROOT/backend/node_modules/mongodb" ]; then
  node -e '
const { MongoClient } = require(process.argv[1] + "/backend/node_modules/mongodb");
(async () => {
  const c = await MongoClient.connect(`mongodb://127.0.0.1:${process.argv[2]}/?directConnection=true`, { serverSelectionTimeoutMS: 10000 });
  try { await c.db("admin").command({ replSetGetStatus: 1 }) }
  catch (e) {
    if (/not running with --replSet/i.test(e.message)) { console.error(`❌ The MongoDB on :${process.argv[2]} is not a replica set. Point MONGODB_URI in backend/.env at another port (npm run infra then starts one), or restart it with --replSet rs0.`); process.exit(1) }
    await c.db("admin").command({ replSetInitiate: { _id: "rs0", members: [{ _id: 0, host: `127.0.0.1:${process.argv[2]}` }] } }); console.log("✓ replica set initiated")
  }
  await c.close()
})().catch((e) => { console.error("❌ MongoDB check failed:", e.message); process.exit(1) })' "$ROOT" "$MONGO_PORT" || exit 1
fi

# ---- Redis ----
if open_port "$REDIS_PORT"; then echo "✓ Redis already running on :$REDIS_PORT"
elif [ "$DOCKER" = 1 ] && [ "$REDIS_PORT" = 6379 ]; then echo "▶ Redis (Docker)"; "${COMPOSE[@]}" up -d redis >/dev/null
elif command -v redis-server >/dev/null; then echo "▶ Redis (local) on :$REDIS_PORT"; redis-server --port "$REDIS_PORT" --daemonize yes </dev/null >/dev/null 2>&1
else echo "❌ Redis is not running. Start Docker Desktop, or: brew install redis"; exit 1; fi

# ---- File storage + test inbox (Docker only; optional) ----
if [ "$DOCKER" = 1 ]; then
  open_port 9000 || { echo "▶ MinIO (file uploads)"; "${COMPOSE[@]}" up -d minio minio-init >/dev/null; }
  open_port 1025 || { echo "▶ Mailpit (test inbox → http://localhost:8025)"; "${COMPOSE[@]}" up -d mailpit >/dev/null; }
else
  echo "ℹ Docker is not running: uploads are stored on local disk and emails are not delivered (start Docker Desktop for MinIO + Mailpit)."
fi
echo "✓ Infrastructure ready (MongoDB :$MONGO_PORT · Redis :$REDIS_PORT)"
