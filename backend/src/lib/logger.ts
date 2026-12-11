import { createRequire } from "node:module"
import { pino } from "pino"
import { isProd, isTest } from "../config/env.js"

/**
 * Pretty, coloured logs only for local development, and only when pino-pretty is actually installed. It is a dev
 * dependency, so it is absent from production images: there the logger writes plain JSON (what log platforms expect)
 * instead of crashing at startup, whatever NODE_ENV says.
 */
const prettyAvailable = (() => {
  try { createRequire(import.meta.url).resolve("pino-pretty"); return true } catch { return false }
})()

export const logger = pino({
  level: isTest ? "silent" : isProd ? "info" : "debug",
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.newPassword", "*.currentPassword", "*.secret", "*.token", "*.secretKey", "*.accountNumber"],
    censor: "[REDACTED]",
  },
  transport: !isProd && !isTest && prettyAvailable ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } } : undefined,
})
