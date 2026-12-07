import { authenticator } from "otplib"
import QRCode from "qrcode"
import argon2 from "argon2"
import { decrypt, encrypt, randomToken } from "../../lib/crypto.js"
import { redis } from "../../lib/redis.js"

authenticator.options = { window: 1 }

export async function createSecret(label: string) {
  const secret = authenticator.generateSecret()
  const otpauth = authenticator.keyuri(label, "KM Pharma", secret)
  return { secret, secretEnc: encrypt(secret), qrCodeDataUrl: await QRCode.toDataURL(otpauth) }
}

/** Verifies a TOTP and blocks replay of the same code within its validity window. */
export async function verifyTotp(secretEnc: string, code: string, userId: string) {
  const clean = code.replace(/\s/g, "")
  if (!/^\d{6}$/.test(clean)) return false
  const ok = authenticator.check(clean, decrypt(secretEnc))
  if (!ok) return false
  const fresh = await redis.set(`totp:used:${userId}:${clean}`, "1", "EX", 90, "NX")
  return fresh === "OK"
}

export async function generateRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => randomToken(6).replace(/[-_]/g, "").slice(0, 10).toUpperCase())
  const hashes = await Promise.all(codes.map((c) => argon2.hash(c, { type: argon2.argon2id })))
  return { codes, hashes }
}

/** Consumes a recovery code; returns remaining hashes or null if no match. */
export async function consumeRecoveryCode(hashes: string[], code: string) {
  const normalized = code.trim().toUpperCase()
  for (let i = 0; i < hashes.length; i++) {
    if (await argon2.verify(hashes[i], normalized)) return hashes.filter((_, j) => j !== i)
  }
  return null
}
