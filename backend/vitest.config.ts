import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup.ts"],
    // One shared in-memory replica set; files run sequentially to keep the DB state predictable.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
      MONGODB_URI: "mongodb://placeholder",
      REDIS_URL: "redis://localhost:6379",
      JWT_ACCESS_SECRET: "test-access-secret-test-access-secret-0123",
      JWT_STEPUP_SECRET: "test-stepup-secret-test-stepup-secret-0123",
      ENCRYPTION_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
      ESEWA_SECRET_KEY: "test-esewa-secret-not-real",
      ESEWA_PRODUCT_CODE: "EPAYTEST",
      CORS_ORIGINS: "http://localhost:3001",
      LOG_LEVEL: "silent",
    },
  },
})
