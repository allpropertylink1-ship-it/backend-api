import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { Prisma } from "@prisma/client"
import bcrypt from "bcryptjs"
import * as fs from "fs"
import * as path from "path"

const router = Router()
const HASH = bcrypt.hashSync("Migrate@123", 12)

const DATA_DIR = path.resolve(__dirname, "../../../scraped-data")

function readJson(file: string) {
  const raw = fs.readFileSync(path.join(DATA_DIR, file), "utf-8")
  const parsed = JSON.parse(raw)
  if (Array.isArray(parsed)) return parsed
  if (typeof parsed === "string") return JSON.parse(parsed) as any[]
  throw new Error(`Unexpected JSON structure in ${file}: ${typeof parsed}`)
}

function emailValid(e: string): boolean {
  return !!e && e.includes("@") && !e.includes("\uFFFD") && !e.includes("\u2014")
}

function genEmail(oldId: number, tag: string): string {
  return `migrated_${tag}_${oldId}@allpropertylink.com`
}

function parseJoined(d: string): Date {
  if (!d || d.includes("\uFFFD") || d.includes("\u2014")) return new Date("2026-01-01")
  return new Date(d)
}

router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const result: Record<string, number> = {}

    // 0. Load data
    const usersData = readJson("all-users.json")
    const propsData = readJson("properties.json")
    const airData = readJson("airbnbs.json")
    const landData = readJson("land.json")
    const svcData = readJson("services.json")
    const fundiData = readJson("fundis.json")

    const admin = await prisma.admin.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" } })
    const adminId = admin?.id
    if (!adminId) { res.status(400).json({ error: "No super admin found" }); return }

    // 1. Ensure service categories
    const CATEGORIES = [
      { name: "Plumbing", slug: "plumbing", type: "FUNDI" },
      { name: "Electrical", slug: "electrical", type: "FUNDI" },
      { name: "Carpentry", slug: "carpentry", type: "FUNDI" },
      { name: "Painting & Decorating", slug: "painting", type: "FUNDI" },
      { name: "Masonry & Tiling", slug: "masonry", type: "FUNDI" },
      { name: "Cleaning Services", slug: "cleaning", type: "SERVICE_PROVIDER" },
      { name: "Security Services", slug: "security", type: "SERVICE_PROVIDER" },
      { name: "Property Management", slug: "property-management", type: "SERVICE_PROVIDER" },
      { name: "Landscaping & Gardening", slug: "landscaping", type: "SERVICE_PROVIDER" },
      { name: "General Service", slug: "general", type: "SERVICE_PROVIDER" },
      { name: "General Fundi", slug: "general-fundi", type: "FUNDI" },
    ]
    const catMap: Record<string, string> = {}
    for (const cat of CATEGORIES) {
      const c = await prisma.serviceCategory.upsert({
        where: { slug: cat.slug }, update: {}, create: { name: cat.name, slug: cat.slug, type: cat.type },
      })
      catMap[cat.slug] = c.id
    }

    // 2. Migrate users
    let userCount = 0
    const userIdMap: Record<string, string> = {}
    const userEmailMap: Record<string, string> = {}
    const fundiPhoneEmail: Record<string, string> = {}
    for (const f of fundiData) {
      if (f.email && f.email.includes("@")) fundiPhoneEmail[f.phone?.replace(/\s/g, "")] = f.email
    }

    const sortedUsers = [...usersData].sort((a: any, b: any) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime())

    for (const u of sortedUsers) {
      if (u.email === "admin@example.com" && u.displayName === "Main Admin") continue

      let email = (u.email || "").trim()
      if (!emailValid(email)) {
        const phoneClean = (u.phone || "").replace(/\s/g, "")
        if (phoneClean && fundiPhoneEmail[phoneClean]) { email = fundiPhoneEmail[phoneClean] }
        else { email = genEmail(u.id, "user") }
      }
      if (userEmailMap[email]) { email = genEmail(u.id, `dup${u.id}`) }

      const oldRole = (u.role || "agent").toLowerCase()
      let newRole: string; let userTypes: string[]
      switch (oldRole) {
        case "agent": newRole = "AGENT"; userTypes = ["AGENT"]; break
        // Unified provider type: legacy fundis land here (FUNDI is never written).
        case "fundi": newRole = "APPLICANT"; userTypes = ["SERVICE_PROVIDER"]; break
        case "provider": newRole = "APPLICANT"; userTypes = ["SERVICE_PROVIDER"]; break
        case "propertyowner": newRole = "APPLICANT"; userTypes = ["PROPERTY_OWNER"]; break
        default: newRole = "APPLICANT"; userTypes = ["AGENT"]; break
      }

      const oldStatus = (u.status || "pending").toLowerCase()
      const accountStatus = oldStatus === "approved" ? "ACTIVE" : oldStatus === "rejected" ? "REJECTED" : "PENDING_APPROVAL"
      const kycStatus = oldStatus === "approved" ? "VERIFIED" : "NONE"

      const parts = (u.displayName || "").trim().split(/\s+/)
      const firstName = parts[0] || "Unknown"
      const lastName = parts.slice(1).join(" ") || "User"

      const location = (u.location || "").trim()
      const city = !location || location === "\u2014" ? "" : location
      const estate = (u.estate || "").trim()
      const substate = !estate || estate === "\u2014" ? null : estate

      let specialties: string[] = []
      if (u.specialty && u.specialty !== "\u2014") {
        specialties = u.specialty.split(",").map((s: string) => s.trim()).filter(Boolean)
      }

      const userData = {
        email, passwordHash: HASH, firstName, lastName, role: newRole as any,
        phone: (u.phone || "").trim() || null, phoneVerified: true,
        userTypes: userTypes as any, location: city || null, estateSubLocation: substate,
        specialties, website: (u.website || "").trim() || null,
        accountStatus, kycStatus, approvedAt: accountStatus === "ACTIVE" ? parseJoined(u.joinedAt) : null,
        approvedBy: adminId, onboardingComplete: true, createdAt: parseJoined(u.joinedAt),
      }

      const existing = await prisma.user.findFirst({ where: { email, deletedAt: null } })
      if (existing) {
        await prisma.user.update({ where: { id: existing.id }, data: userData as any })
      } else {
        await prisma.user.create({ data: userData as any })
      }
      userIdMap[String(u.id)] = existing?.id || (await prisma.user.findFirst({ where: { email, deletedAt: null } }))!.id
      userEmailMap[email] = existing?.id || ""
      userCount++
    }
    result.users = userCount

    // 3. KYC documents
    let kycCount = 0
    for (const u of usersData) {
      const userId = userIdMap[String(u.id)]
      if (!userId || !u.documents || u.documents.length === 0) continue
      const frontDoc = u.documents.find((d: any) => d.type === "id_front")
      if (!frontDoc) continue
      const backDoc = u.documents.find((d: any) => d.type === "id_back")
      const existingKyc = await prisma.kycDocument.findFirst({ where: { userId } })
      if (existingKyc) continue
      await prisma.kycDocument.create({
        data: {
          userId, documentType: "NATIONAL_ID", documentNumber: `MIGRATED-${u.id}`,
          frontImage: frontDoc.url, backImage: backDoc?.url || null,
          status: (u.status || "").toLowerCase() === "approved" ? "VERIFIED" : "PENDING",
          verifiedAt: (u.status || "").toLowerCase() === "approved" ? parseJoined(u.joinedAt) : null,
          verifiedBy: (u.status || "").toLowerCase() === "approved" ? adminId : null,
          bioData: { migratedId: u.id },
        },
      })
      kycCount++
    }
    result.kyc = kycCount

    // 4. Migrate properties
    const agentUsers = await prisma.user.findMany({ where: { role: "AGENT", deletedAt: null }, take: 10 })
    let agentIdx = 0
    function nextAgent(): string | undefined {
      if (agentUsers.length === 0) return undefined
      return agentUsers[agentIdx++ % agentUsers.length].id
    }

    let propCount = 0
    const allProps: any[] = []
    const now = new Date()

    const OLD_SITE = "https://allpropertylink.com"
    function absUrl(url: string): string {
      if (!url || url.startsWith("https://")) return url
      if (url.startsWith("//")) return `https:${url}`
      if (url.startsWith("/")) return `${OLD_SITE}${url}`
      return `${OLD_SITE}/${url}`
    }

    // Regular properties
    for (const p of propsData) {
      const slug = `migrated-prop-${p.id}-${Date.now()}-${propCount}`
      const purpose = p.type === "rent" ? "FOR_RENT_LONG_TERM" : "FOR_SALE"
      const images = p.imageUrl ? [absUrl(p.imageUrl)] : []
      allProps.push({
        slug, title: p.title || `Property #${p.id}`, description: p.title || "",
        price: purpose === "FOR_RENT_LONG_TERM" ? new Prisma.Decimal(50000) : new Prisma.Decimal(5000000),
        currency: "KES", pricePeriod: purpose === "FOR_RENT_LONG_TERM" ? "PER_MONTH" : "TOTAL",
        propertyType: "HOUSE", listingPurpose: purpose,
        status: "AVAILABLE", moderationStatus: "APPROVED", isPublished: true,
        publishedAt: now, reviewedAt: now, reviewedBy: adminId,
        address: p.town || "Nairobi", city: p.town || "Nairobi", region: p.town || "Nairobi",
        country: "Kenya", images, agentId: nextAgent() || undefined, version: 1,
      })
      propCount++
    }

    // Airbnbs
    for (const a of airData) {
      const slug = `migrated-airbnb-${a.id}-${Date.now()}-${propCount}`
      const price = parseFloat((a.price || "0").replace(/[^0-9.]/g, "")) || 5000
      const images = a.image ? [absUrl(a.image)] : []
      allProps.push({
        slug, title: a.title || `Airbnb #${a.id}`, description: a.title || "",
        price: new Prisma.Decimal(price), currency: "KES", pricePeriod: "PER_NIGHT",
        propertyType: "APARTMENT", listingPurpose: "FOR_RENT_SHORT_TERM",
        status: "AVAILABLE", moderationStatus: "APPROVED", isPublished: true,
        publishedAt: now, reviewedAt: now, reviewedBy: adminId,
        address: a.location || "Nairobi", city: (a.location || "Nairobi").split(" \u2022 ")[0].trim(),
        region: "Nairobi", country: "Kenya", bedrooms: parseInt(a.beds) || 1, bathrooms: 1,
        images, agentId: nextAgent() || undefined, version: 1,
      })
      propCount++
    }

    // Land
    for (const l of landData) {
      const slug = `migrated-land-${l.id}-${Date.now()}-${propCount}`
      const price = parseFloat((l.price || "0").replace(/[^0-9.]/g, "")) || 1000000
      const images = l.image ? [absUrl(l.image)] : []
      allProps.push({
        slug, title: l.title || `Land #${l.id}`, description: l.title || "",
        price: new Prisma.Decimal(price), currency: "KES", pricePeriod: "TOTAL",
        propertyType: "LAND", listingPurpose: "FOR_SALE",
        status: "AVAILABLE", moderationStatus: "APPROVED", isPublished: true,
        publishedAt: now, reviewedAt: now, reviewedBy: adminId,
        address: l.location || "Nairobi", city: (l.location || "Nairobi").split(" \u2022 ")[0].trim(),
        region: (l.location || "Nairobi").split(" \u2022 ")[0].trim(),
        country: "Kenya", area: l.unit === "acre" ? 4047 : 100,
        images, agentId: nextAgent() || undefined, version: 1,
      })
      propCount++
    }

    const BATCH = 25
    for (let i = 0; i < allProps.length; i += BATCH) {
      await prisma.property.createMany({ data: allProps.slice(i, i + BATCH) as any, skipDuplicates: true })
    }
    result.properties = propCount

    // 5. Services
    const spUsers = await prisma.user.findMany({ where: { userTypes: { has: "SERVICE_PROVIDER" }, deletedAt: null } })
    let spIdx = 0
    let svcCount = 0
    const allSvcs: any[] = []

    for (const s of svcData) {
      const userId = spUsers.length > 0 ? spUsers[spIdx++ % spUsers.length].id : undefined
      if (!userId) continue
      const titleClean = (s.title || s.name || "Service").replace(/\n/g, " ").trim()
      let catSlug = "general"
      const t = titleClean.toLowerCase()
      if (t.includes("plumb")) catSlug = "plumbing"
      else if (t.includes("electr")) catSlug = "electrical"
      else if (t.includes("carpent") || t.includes("furniture") || t.includes("wood")) catSlug = "carpentry"
      else if (t.includes("paint") || t.includes("decorat")) catSlug = "painting"
      else if (t.includes("mason") || t.includes("tile")) catSlug = "masonry"
      else if (t.includes("clean") || t.includes("laundry") || t.includes("wash")) catSlug = "cleaning"
      else if (t.includes("secur") || t.includes("guard")) catSlug = "security"
      else if (t.includes("property") || t.includes("manage")) catSlug = "property-management"
      else if (t.includes("landscap") || t.includes("garden") || t.includes("lawn")) catSlug = "landscaping"
      // Also check category field
      const catField = (s.category || "").toLowerCase()
      if (catField.includes("plumb")) catSlug = "plumbing"
      else if (catField.includes("electrical")) catSlug = "electrical"
      else if (catField.includes("clean")) catSlug = "cleaning"
      else if (catField.includes("secur")) catSlug = "security"
      else if (catField.includes("landscap") || catField.includes("garden")) catSlug = "landscaping"

      allSvcs.push({
        userId, categoryId: catMap[catSlug], title: titleClean, description: titleClean,
        price: new Prisma.Decimal(5000), currency: "KES", pricePeriod: "TOTAL",
        location: s.location || "Nairobi", city: s.location || "Nairobi", region: s.location || "Nairobi",
        images: s.imageUrl && !s.imageUrl.includes("placeholder") ? [absUrl(s.imageUrl)] : [],
        status: "ACTIVE", moderationStatus: "APPROVED",
      })
      svcCount++
    }

    const BATCH_S = 20
    for (let i = 0; i < allSvcs.length; i += BATCH_S) {
      await prisma.serviceListing.createMany({ data: allSvcs.slice(i, i + BATCH_S) as any, skipDuplicates: true })
    }
    result.services = svcCount

    // 6. Fundi service listings
    const fundiUsers = await prisma.user.findMany({ where: { userTypes: { has: "FUNDI" }, deletedAt: null } })
    let fundiSvcCount = 0
    const allFundiSvcs: any[] = []

    for (const fundi of fundiUsers) {
      const match = fundiData.find((f: any) => {
        const pc = (f.phone || "").replace(/\s/g, "")
        const upc = (fundi.phone || "").replace(/\s/g, "")
        return pc === upc || pc.includes(upc) || upc.includes(pc)
      })
      if (!match) continue
      const specialties = (match.specialty || "").split(",").map((s: string) => s.trim()).filter(Boolean)
      for (const spec of specialties) {
        let catSlug = "general-fundi"
        const s = spec.toLowerCase()
        if (s.includes("plumb")) catSlug = "plumbing"
        else if (s.includes("electr")) catSlug = "electrical"
        else if (s.includes("carpent") || s.includes("furniture")) catSlug = "carpentry"
        else if (s.includes("paint") || s.includes("decorat")) catSlug = "painting"
        else if (s.includes("mason") || s.includes("tile")) catSlug = "masonry"

        allFundiSvcs.push({
          userId: fundi.id, categoryId: catMap[catSlug],
          title: `${spec} Services by ${fundi.firstName} ${fundi.lastName}`,
          description: `Professional ${spec.toLowerCase()} services. Contact ${fundi.firstName} ${fundi.lastName} at ${fundi.phone || "N/A"}`,
          price: new Prisma.Decimal(3000), currency: "KES", pricePeriod: "TOTAL",
          location: fundi.location || "Nairobi", city: fundi.location || "Nairobi", region: fundi.location || "Nairobi",
          status: "ACTIVE", moderationStatus: fundi.accountStatus === "ACTIVE" ? "APPROVED" : "PENDING_REVIEW",
          reviewedAt: fundi.accountStatus === "ACTIVE" ? now : null, reviewedBy: fundi.accountStatus === "ACTIVE" ? adminId : null,
        })
        fundiSvcCount++
      }
    }

    const BATCH_F = 20
    for (let i = 0; i < allFundiSvcs.length; i += BATCH_F) {
      await prisma.serviceListing.createMany({ data: allFundiSvcs.slice(i, i + BATCH_F) as any, skipDuplicates: true })
    }
    result.fundiServices = fundiSvcCount

    res.json({ success: true, result })
  } catch (error: any) {
    console.error("Data migration failed:", error)
    res.status(500).json({ error: error.message })
  }
})

export default router
