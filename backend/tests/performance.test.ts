import mongoose from "mongoose"
import { describe, expect, it } from "vitest"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller } from "./factories.js"

const P = "/api/v1"

/** Counts MongoDB operations issued while running fn. */
async function countQueries(fn: () => Promise<unknown>) {
  let n = 0
  mongoose.set("debug", () => { n++ })
  try { await fn() } finally { mongoose.set("debug", false) }
  return n
}

async function placeOrders(count: number) {
  const b = await makeBuyer()
  for (let i = 0; i < count; i++) {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 50)
    await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 1 })
  }
  const co = await api().post(`${P}/buyer/checkout`).set("Authorization", b.owner.auth).send({})
  await api().patch(`${P}/buyer/checkout/${co.body.data.id}`).set("Authorization", b.owner.auth).send({ addressId: String(b.address._id) })
  await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })
  return b
}

describe("query complexity (no N+1 on list endpoints)", () => {
  it("buyer order list costs the same number of queries for 2 or 8 orders", async () => {
    const small = await placeOrders(2)
    const large = await placeOrders(8)
    await api().get(`${P}/buyer/orders`).set("Authorization", small.owner.auth) // warm caches
    const q2 = await countQueries(() => api().get(`${P}/buyer/orders`).set("Authorization", small.owner.auth))
    const q8 = await countQueries(() => api().get(`${P}/buyer/orders`).set("Authorization", large.owner.auth))
    expect(q8).toBe(q2)
  })

  it("marketplace search does not scale queries with page size", async () => {
    const s = await makeSeller()
    for (let i = 0; i < 12; i++) await makeProduct(s.org._id)
    await api().get(`${P}/marketplace/products`).query({ limit: 1 }) // warm settings/rules caches
    const q3 = await countQueries(() => api().get(`${P}/marketplace/products`).query({ limit: 3 }))
    const q12 = await countQueries(() => api().get(`${P}/marketplace/products`).query({ limit: 12 }))
    expect(q12).toBe(q3)
  })
})
