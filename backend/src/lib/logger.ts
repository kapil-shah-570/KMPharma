import { pino } from "pino"
import { isProd, isTest } from "../config/env.js"

export const logger = pino({
  level: isTest ? "silent" : isProd ? "info" : "debug",
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.newPassword", "*.currentPassword", "*.secret", "*.token", "*.secretKey", "*.accountNumber"],
    censor: "[REDACTED]",
  },
  transport: isProd || isTest ? undefined : { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } },
})
