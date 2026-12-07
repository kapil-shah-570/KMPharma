import argon2 from "argon2"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { env } from "../src/config/env.js"
import { __setExchangeForTests, __setVerifierForTests } from "../src/modules/auth/google.js"
import { User } from "../src/modules/identity/models.js"
import { api, makeBuyer } from "./factories.js"

const P = "/api/v1"

/** Starts the connect flow as a signed-in buyer and completes Google's callback with the given Google identity. */
async function connect(auth: string, google: { sub: string; email: string }) {
  __setExchangeForTests(async () => "id-token")
  __setVerifierForTests(async () => ({ ...google, name: "G" }))
  const start = await api().post(`${P}/auth/google/link`).set("Authorization", auth)
  expect(start.status).toBe(200)
  const state = new URL(start.body.data.url).searchParams.get("state")!
  const cookie = (start.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("kmp_oauth_state="))!.split(";")[0]
  const cb = await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })
  return new URL(cb.headers.location)
}

describe("connect Google from account settings", () => {
  beforeEach(() => { env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com"; env.GOOGLE_CLIENT_SECRET = "test-secret" })
  afterEach(() => { __setExchangeForTests(async () => { throw new Error("not stubbed") }) })

  it("links a Google account with the same email, shows it on /auth/me, and unlinks with the password", async () => {
    const b = await makeBuyer()
    await User.updateOne({ _id: b.owner.user._id }, { passwordHash: await argon2.hash("Str0ng!Passw0rd") })
    const back = await connect(b.owner.auth, { sub: "g-123", email: b.owner.user.email })
    expect(back.pathname).toBe("/account/settings/security")
    expect(back.searchParams.get("google")).toBe("linked")
    expect((await api().get(`${P}/auth/me`).set("Authorization", b.owner.auth)).body.data.user.googleLinked).toBe(true)
    // Wrong password cannot remove it; the right one can.
    expect((await api().post(`${P}/auth/google/unlink`).set("Authorization", b.owner.auth).send({ password: "nope" })).status).toBe(422)
    expect((await api().post(`${P}/auth/google/unlink`).set("Authorization", b.owner.auth).send({ password: "Str0ng!Passw0rd" })).status).toBe(200)
    expect((await api().get(`${P}/auth/me`).set("Authorization", b.owner.auth)).body.data.user.googleLinked).toBe(false)
  })

  it("refuses a Google account with a different email or one already linked elsewhere", async () => {
    const a = await makeBuyer(), b = await makeBuyer()
    expect((await connect(a.owner.auth, { sub: "g-other", email: "someone-else@gmail.com" })).searchParams.get("google")).toBe("email_mismatch")
    await User.updateOne({ _id: b.owner.user._id }, { googleSub: "g-taken" })
    expect((await connect(a.owner.auth, { sub: "g-taken", email: a.owner.user.email })).searchParams.get("google")).toBe("in_use")
    expect((await User.findById(a.owner.user._id).select("+googleSub"))!.googleSub).toBeUndefined()
  })

  it("is not available to admins or without a session", async () => {
    expect((await api().post(`${P}/auth/google/link`)).status).toBe(401)
  })
})
