import { MongoMemoryReplSet } from "mongodb-memory-server"

let rs: MongoMemoryReplSet | undefined

/** Single-node replica set (transactions require a replica set). Uses a local mongod when available. */
export async function setup() {
  if (!process.env.MONGOMS_SYSTEM_BINARY && process.platform === "darwin") process.env.MONGOMS_SYSTEM_BINARY = "/opt/homebrew/bin/mongod"
  rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } })
  process.env.TEST_MONGO_URI = rs.getUri("kmpharma_test")
}

export async function teardown() {
  await rs?.stop()
}
