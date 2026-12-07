import { describe, expect, it } from "vitest"
import { FileObject } from "../src/modules/files/file.model.js"
import { Placement } from "../src/modules/commerce/models.js"
import { api, makeBuyer, makeUser } from "./factories.js"

const P = "/api/v1"
const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)

async function admin() {
  const a = await makeUser("admin", null, "super_admin")
  const img = await FileObject.create({ uploadedBy: a.user._id, portal: "admin", purpose: "banner", visibility: "public", key: "admin/banner.png", name: "banner.png", mimeType: "image/png", size: 10 })
  return { ...a, img }
}

describe("home-page slider banners", () => {
  it("admin creates banners with the form's fields; buyers' home shows live ones in position order", async () => {
    const a = await admin()
    const mk = (body: Record<string, unknown>) => api().post(`${P}/admin/promotions/banners`).set("Authorization", a.auth).send({ imageId: String(a.img._id), startsAt: day(-1), endsAt: day(10), ...body })
    const second = await mk({ title: "Festival offers", subtitle: "Up to 15% off", ctaLabel: "Shop now", linkUrl: "/search?offers=true", position: 2 })
    expect(second.status).toBe(201)
    expect(second.body.data).toMatchObject({ title: "Festival offers", status: "active", position: 2, image: { id: String(a.img._id) } })
    await mk({ title: "New arrivals", position: 1 })
    await mk({ title: "Next month", position: 3, startsAt: day(20), endsAt: day(40) }) // scheduled: not shown yet
    await mk({ title: "Guests only", position: 4, audience: "guests" })
    expect((await mk({ title: "Bad link", linkUrl: "javascript:alert(1)" })).status).toBe(422)

    const guest = await api().get(`${P}/marketplace/home`)
    expect(guest.body.data.banners.map((b: { title: string }) => b.title)).toEqual(["New arrivals", "Festival offers", "Guests only"])
    expect(guest.body.data.banners[1]).toMatchObject({ subtitle: "Up to 15% off", ctaLabel: "Shop now", linkUrl: "/search?offers=true" })
    const buyer = await makeBuyer()
    const signedIn = await api().get(`${P}/marketplace/home`).set("Authorization", buyer.owner.auth)
    expect(signedIn.body.data.banners.map((b: { title: string }) => b.title)).toEqual(["New arrivals", "Festival offers"])

    // Views/clicks are counted; ending a banner removes it from the home page.
    const id = second.body.data.id
    await api().post(`${P}/marketplace/banners/${id}/view`)
    await api().post(`${P}/marketplace/banners/${id}/click`)
    expect((await Placement.findById(id))).toMatchObject({ impressions: 1, clicks: 1 })
    expect((await api().post(`${P}/admin/promotions/banners/${id}/end`).set("Authorization", a.auth)).status).toBe(200)
    expect((await api().get(`${P}/marketplace/banners`)).body.data.map((b: { title: string }) => b.title)).not.toContain("Festival offers")
    const list = await api().get(`${P}/admin/promotions/banners`).set("Authorization", a.auth)
    expect(list.body.data.find((b: { id: string }) => b.id === id).status).toBe("ended")
  })
})
