import { brotliDecompressSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller } from "./factories.js"

const P = "/api/v1"

describe("performance features", () => {
  it("compresses large responses with Brotli or gzip, as negotiated", async () => {
    // Read raw bytes (the test HTTP client cannot decode Brotli) and decompress them ourselves.
    const raw = (res: unknown, cb: (err: Error | null, body: unknown) => void) => { const s = res as NodeJS.ReadableStream; const chunks: Buffer[] = []; s.on("data", (c: Buffer) => chunks.push(c)); s.on("end", () => cb(null, Buffer.concat(chunks))) }
    const br = await api().get("/docs.json").set("Accept-Encoding", "br, gzip").buffer(true).parse(raw as never)
    expect(br.headers["content-encoding"]).toBe("br")
    expect(JSON.parse(brotliDecompressSync(br.body as Buffer).toString()).openapi).toBeTruthy()
    const gz = await api().get("/docs.json").set("Accept-Encoding", "gzip")
    expect(gz.headers["content-encoding"]).toBe("gzip")
    expect(gz.body.openapi).toBeTruthy() // still decodes to the same JSON
    const none = await api().get("/docs.json").set("Accept-Encoding", "identity")
    expect(none.headers["content-encoding"]).toBeUndefined()
  })

  it("serves anonymous catalogue reads from Redis and invalidates on seller writes", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 10)
    const first = await api().get(`${P}/marketplace/products?supplier=${s.org._id}`)
    expect(first.headers["x-cache"]).toBe("MISS")
    const second = await api().get(`${P}/marketplace/products?supplier=${s.org._id}`)
    expect(second.headers["x-cache"]).toBe("HIT")
    expect(second.body).toEqual(first.body)
    // Signed-in buyers always get live (personalised) data.
    const b = await makeBuyer()
    expect((await api().get(`${P}/marketplace/products?supplier=${s.org._id}`).set("Authorization", b.owner.auth)).headers["x-cache"]).toBeUndefined()
    // A seller edit makes cached pages stale immediately.
    expect((await api().patch(`${P}/company/products/${p._id}`).set("Authorization", s.owner.auth).send({ description: "Updated" })).status).toBe(200)
    expect((await api().get(`${P}/marketplace/products?supplier=${s.org._id}`)).headers["x-cache"]).toBe("MISS")
  })
})
