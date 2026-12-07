import { describe, expect, it } from "vitest"
import { localPath, signLocal } from "../src/integrations/storage.js"
import { api, makeProduct, makeSeller } from "./factories.js"

const P = "/api/v1"
// 1×1 transparent PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64")

describe("product images", () => {
  it("seller uploads product images, attaches them, and the marketplace card shows the cover", async () => {
    const s = await makeSeller()
    const up = await api().post(`${P}/uploads`).set("Authorization", s.owner.auth).field("purpose", "product_image")
      .attach("files", PNG, { filename: "pack.png", contentType: "image/png" })
      .attach("files", PNG, { filename: "strip.png", contentType: "image/png" })
    expect(up.status).toBe(201)
    const ids = up.body.data.map((f: { id: string }) => f.id)
    expect(ids).toHaveLength(2)

    const p = await makeProduct(s.org._id)
    const patch = await api().patch(`${P}/company/products/${p._id}`).set("Authorization", s.owner.auth).send({ imageIds: [ids[1], ids[0]] })
    expect(patch.status).toBe(200)
    expect(patch.body.data.category).toMatchObject({ id: expect.any(String), name: expect.any(String) }) // edit form needs it
    expect(patch.body.data.images.map((i: { id: string }) => i.id)).toEqual([ids[1], ids[0]]) // order = cover first

    const list = await api().get(`${P}/marketplace/products?limit=50`)
    const card = list.body.data.items.find((x: { id: string }) => x.id === String(p._id))
    expect(card.images).toHaveLength(1) // cards only carry the cover image
    expect(card.images[0].id).toBe(ids[1])
  })

  it("rejects non-images disguised as product photos and other sellers' files", async () => {
    const s = await makeSeller()
    const html = await api().post(`${P}/uploads`).set("Authorization", s.owner.auth).field("purpose", "product_image")
      .attach("files", Buffer.from("<html><script>alert(1)</script></html>"), { filename: "x.png", contentType: "image/png" })
    expect(html.status).toBeGreaterThanOrEqual(400)

    const other = await makeSeller()
    const up = await api().post(`${P}/uploads`).set("Authorization", other.owner.auth).field("purpose", "product_image").attach("files", PNG, { filename: "a.png", contentType: "image/png" })
    expect(up.status).toBe(201)
    const otherFileId = ([] as { id: string }[]).concat(up.body.data)[0].id
    const p = await makeProduct(s.org._id)
    const steal = await api().patch(`${P}/company/products/${p._id}`).set("Authorization", s.owner.auth).send({ imageIds: [otherFileId] })
    expect(steal.status).toBeGreaterThanOrEqual(400)
  })

  it("local disk storage refuses path traversal and binds signatures to key, expiry and disposition", () => {
    for (const bad of ["../.env", "a/../../.env", "/etc/passwd", "a//b", "a/./b", "..", "a\\..\\b", "a/%2e%2e/b"]) expect(() => localPath("public", bad)).toThrow()
    expect(localPath("public", "seller/1/product_image/x.png")).toMatch(/public\/seller\/1\/product_image\/x\.png$/)
    const sig = signLocal("k/a.pdf", 100, "inline")
    expect(signLocal("k/a.pdf", 100, "inline")).toBe(sig)
    expect(signLocal("k/b.pdf", 100, "inline")).not.toBe(sig)
    expect(signLocal("k/a.pdf", 101, "inline")).not.toBe(sig)
    expect(signLocal("k/a.pdf", 100, "attachment")).not.toBe(sig)
  })
})
