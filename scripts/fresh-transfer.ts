/**
 * fresh-transfer.ts — FRESH one-shot transfer (runs on Railway inside start.sh).
 * Wipes ALL data tables (except admin accounts + service categories), then
 * rebuilds from backend/prisma/fresh-data/fresh-data.json:
 *   1. Wipe users/properties/services/kyc/claims/refresh tokens/etc.
 *   2. Create the 10 canonical APL representatives (AplAgent rows)
 *   3. Import 256 users, linked to their APL rep (unassigned → Gitonga Wathanga)
 *   4. Auto-create listing owners missing a user account
 *   5. Import 237 properties + 164 service listings with SEO titles/slugs
 *   6. Import KYC docs
 *   7. Upload images to Cloudinary with SEO public_ids (renamed for SEO)
 * Guard: one-shot — runs only when the transfer_markers table is empty.
 */
import "dotenv/config"
import { Prisma, PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"
import * as fs from "fs"
import * as path from "path"
import { v2 as cloudinary } from "cloudinary"
import { canonPhone, absOldUrl } from "./lib/seo"

const prisma = new PrismaClient()
const HASH = bcrypt.hashSync("Migrate@123", 12)
const DATA_FILE = path.resolve(__dirname, "../prisma/fresh-data/fresh-data.json")

const CLOUDINARY_CONFIGURED = !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
if (CLOUDINARY_CONFIGURED) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
    api_key: process.env.CLOUDINARY_API_KEY!,
    api_secret: process.env.CLOUDINARY_API_SECRET!,
  })
}

const isDone = async (): Promise<boolean> => {
  try {
    const n = await prisma.transferMarker.count()
    return n > 0
  } catch { return false }
}
const markDone = () => prisma.transferMarker.create({ data: { id: "fresh-2026-08-03" } })

const CATS: [string, string, string, string][] = [
  ["Plumbing", "plumbing", "Professional plumbing services", "FUNDI"],
  ["Electrical", "electrical", "Electrical wiring and repairs", "FUNDI"],
  ["Carpentry", "carpentry", "Custom furniture and woodwork", "FUNDI"],
  ["Painting & Decorating", "painting", "Interior and exterior painting", "FUNDI"],
  ["Masonry & Tiling", "masonry", "Bricklaying, stonework, tiling", "FUNDI"],
  ["Cleaning Services", "cleaning", "Residential and commercial cleaning", "SERVICE_PROVIDER"],
  ["Security Services", "security", "24/7 security guard services", "SERVICE_PROVIDER"],
  ["Property Management", "property-management", "Full property management", "SERVICE_PROVIDER"],
  ["Landscaping & Gardening", "landscaping", "Garden design and maintenance", "SERVICE_PROVIDER"],
  ["General Service", "general", "Other services", "SERVICE_PROVIDER"],
  ["General Fundi", "general-fundi", "Other fundi services", "FUNDI"],
]

async function ensureAdminsCats() {
  console.log("\n[1] Ensuring admin accounts + service categories…")
  for (const cat of CATS) {
    await prisma.serviceCategory.upsert({
      where: { slug: cat[1] }, update: {},
      create: { name: cat[0], slug: cat[1], description: cat[2], type: cat[3] },
    })
  }
  console.log(`  ${CATS.length} categories ready`)
}

async function wipe() {
  console.log("\n[2] Wiping existing data…")
  const tables = [
    "payment_claims", "disputes", "reviews", "notifications", "audit_logs", "pdf_files",
    "sessions", "accounts", "refresh_tokens", "csrf_tokens", "otp_tokens",
    "password_reset_tokens", "magic_link_tokens",
    "service_listings", "properties",
    "kyc_documents", "users", "apl_agents", "transfer_markers",
  ]
  for (const t of tables) {
    try { await prisma.$executeRawUnsafe(`TRUNCATE "${t}" CASCADE`) } catch (e: any) {
      console.log(`  skip truncate ${t}: ${(e.message || "").slice(0, 80)}`)
    }
  }
  console.log(`  after wipe — users: ${await prisma.user.count()} | admins: ${await prisma.admin.count()} | props: ${await prisma.property.count()} | svcs: ${await prisma.serviceListing.count()} | cats: ${await prisma.serviceCategory.count()}`)
}

async function createReps(reps: any[]) {
  console.log(`\n[3] Creating ${reps.length} APL representatives…`)
  for (const r of reps) {
    await prisma.aplAgent.upsert({
      where: { email: r.email }, update: {},
      create: {
        fullName: r.fullName, email: r.email, phone: r.phone, agentCode: r.agentCode,
        passwordHash: HASH, mustChangePassword: true, status: "ACTIVE",
      },
    })
  }
  const n = await prisma.aplAgent.count()
  console.log(`  ${n} APL reps ready`)
}

async function importUsers(users: any[]) {
  console.log(`\n[4] Importing ${users.length} users…`)
  const repByEmail = new Map<string, { id: string; agentCode: string }>()
  for (const a of await prisma.aplAgent.findMany()) repByEmail.set(a.email.toLowerCase(), { id: a.id, agentCode: a.agentCode })

  let created = 0
  const seenEmails = new Set<string>()
  for (const u of users) {
    const email = (u.email || "").toLowerCase()
    if (!email || seenEmails.has(email)) continue
    seenEmails.add(email)
    const rep = u.repEmail ? repByEmail.get(String(u.repEmail).toLowerCase()) : undefined
    const joinedAt = u.joinedAt ? new Date(String(u.joinedAt).replace(" ", "T") + "Z") : new Date()
    const data: any = {
      email,
      passwordHash: HASH,
      firstName: u.firstName, lastName: u.lastName,
      role: u.role, phone: u.phone,
      phoneVerified: !!u.phone,
      userTypes: u.userTypes,
      location: u.location || null, estateSubLocation: u.estateSubLocation || null,
      specialties: u.specialties || [], website: u.website || null,
      companyName: u.companyName || null, category: u.category || null,
      accountStatus: u.accountStatus, kycStatus: u.kycStatus,
      approvedAt: u.accountStatus === "ACTIVE" ? joinedAt : null,
      onboardingComplete: true,
      createdAt: joinedAt,
      aplAgentId: rep?.id || null,
      referredByAgentCode: rep?.agentCode || null,
    }
    await prisma.user.create({ data })
    created++
  }
  console.log(`  created ${created} users`)
}

async function linkUsers(users: any[]) {
  console.log("\n[4b] Linking users to reps + building phone index…")
  const repByEmail = new Map<string, { id: string; agentCode: string }>()
  for (const a of await prisma.aplAgent.findMany()) repByEmail.set(a.email.toLowerCase(), { id: a.id, agentCode: a.agentCode })
  const idByPhone = new Map<string, string>()
  const idByOld = new Map<string, string>()
  for (const u of users) {
    const rec = await prisma.user.findFirst({ where: { email: u.email } })
    if (!rec) continue
    if (u.phone) idByPhone.set(canonPhone(u.phone), rec.id)
    idByOld.set(String(u.oldId), rec.id)
    const rep = u.repEmail ? repByEmail.get(String(u.repEmail).toLowerCase()) : undefined
    if (rep && !rec.aplAgentId) {
      await prisma.user.update({ where: { id: rec.id }, data: { aplAgentId: rep.id, referredByAgentCode: rep.agentCode } })
    }
  }
  console.log(`  indexed ${idByPhone.size} phones, ${idByOld.size} old ids`)
  return { idByPhone, idByOld }
}

async function createMissingOwners(props: any[], svcs: any[], idByPhone: Map<string, string>) {
  console.log("\n[5] Creating listing owners missing a user account…")
  const repGitonga = await prisma.aplAgent.findFirst({ where: { fullName: "Gitonga Wathanga" } })
  let created = 0
  const seen = new Set<string>()
  const owners = [
    ...props.map((p) => ({ phone: p.ownerPhone, email: p.ownerEmail, name: p.ownerName })),
    ...svcs.map((s) => ({ phone: s.ownerPhone, email: s.ownerEmail, name: s.ownerName })),
  ]
  for (const o of owners) {
    const k = canonPhone(o.phone)
    if (!k || idByPhone.has(k) || seen.has(k)) continue
    seen.add(k)
    const parts = String(o.name || "Listing Owner").trim().split(/\s+/)
    const email = String(o.email || `owner_${k}@allpropertylink.com`).toLowerCase()
    if (await prisma.user.findUnique({ where: { email } })) continue
    await prisma.user.create({
      data: {
        email,
        passwordHash: HASH,
        firstName: parts[0] || "Listing", lastName: parts.slice(1).join(" ") || "Owner",
        role: "AGENT", phone: o.phone,
        phoneVerified: true, userTypes: ["AGENT"],
        companyName: o.name || null,
        accountStatus: "ACTIVE", kycStatus: "NONE",
        onboardingComplete: true,
        aplAgentId: repGitonga?.id || null, referredByAgentCode: repGitonga?.agentCode || null,
      },
    })
    idByPhone.set(k, "")
    created++
  }
  // second pass: fill real ids
  for (const u of await prisma.user.findMany({ where: { role: "AGENT" }, select: { id: true, phone: true } })) {
    if (u.phone) idByPhone.set(canonPhone(u.phone), u.id)
  }
  console.log(`  created ${created} listing-owner users | total users: ${await prisma.user.count()}`)
}

async function importProps(props: any[], idByPhone: Map<string, string>) {
  console.log(`\n[6] Importing ${props.length} properties…`)
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const now = new Date()
  const rows: any[] = []
  for (const p of props) {
    const ownerId = p.ownerPhone ? idByPhone.get(canonPhone(p.ownerPhone)) : null
    rows.push({
      slug: p.slug,
      title: p.title,
      description: p.description,
      price: typeof p.price === "number" ? new Prisma.Decimal(Math.round(p.price * 100) / 100) : null,
      currency: "KES",
      pricePeriod: p.pricePeriod || "TOTAL",
      propertyType: p.propertyType, listingPurpose: p.listingPurpose,
      status: "AVAILABLE", moderationStatus: "APPROVED",
      reviewedAt: now, reviewedBy: admin?.id || null, isPublished: true, publishedAt: now,
      address: p.address || "Kenya", city: p.city || "Nairobi", region: p.region || p.city || "Nairobi", country: "Kenya",
      bedrooms: p.bedrooms, bathrooms: null, area: p.area || null, features: [],
      images: p.images || [], agentId: ownerId || null, version: 1,
    })
  }
  const BATCH = 20
  for (let i = 0; i < rows.length; i += BATCH) {
    await prisma.property.createMany({ data: rows.slice(i, i + BATCH), skipDuplicates: true })
  }
  console.log(`  imported ${rows.length} properties`)
}

async function importSvcs(svcs: any[], idByPhone: Map<string, string>) {
  console.log(`\n[7] Importing ${svcs.length} service listings…`)
  const catBySlug = new Map<string, string>()
  for (const c of await prisma.serviceCategory.findMany()) catBySlug.set(c.slug, c.id)
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const now = new Date()
  const rows: any[] = []
  for (const s of svcs) {
    const ownerId = s.ownerPhone ? idByPhone.get(canonPhone(s.ownerPhone)) : null
    const catId = catBySlug.get(s.category) || catBySlug.get("general")
    if (!catId || !ownerId) continue
    rows.push({
      userId: ownerId, categoryId: catId,
      title: s.title, description: s.description,
      price: null, currency: "KES", pricePeriod: s.pricePeriod || "TOTAL",
      location: s.location || null, city: s.city || null, region: s.region || null,
      images: s.images || [], status: "ACTIVE", moderationStatus: "APPROVED",
      reviewedAt: now, reviewedBy: admin?.id || null,
    })
  }
  const BATCH = 20
  for (let i = 0; i < rows.length; i += BATCH) {
    await prisma.serviceListing.createMany({ data: rows.slice(i, i + BATCH), skipDuplicates: true })
  }
  console.log(`  imported ${rows.length} service listings`)
}

async function importKyc(kyc: any[], idByOld: Map<string, string>) {
  console.log(`\n[8] Importing ${kyc.length} KYC documents…`)
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  let ok = 0
  for (const k of kyc) {
    const userId = idByOld.get(String(k.oldUserId))
    if (!userId) continue
    await prisma.kycDocument.create({
      data: {
        userId,
        documentType: k.documentType || "NATIONAL_ID",
        documentNumber: k.documentNumber || `OLD-${k.oldUserId}`,
        frontImage: k.frontImage || "", backImage: k.backImage || null, businessPermit: k.businessPermit || null,
        status: k.status === "VERIFIED" ? "VERIFIED" : "PENDING",
        verifiedAt: k.status === "VERIFIED" ? new Date() : null,
        verifiedBy: k.status === "VERIFIED" ? admin?.id || null : null,
        bioData: { migratedId: k.oldUserId },
      },
    })
    ok++
  }
  console.log(`  imported ${ok} KYC documents`)
}

const slugifyPub = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image"

async function migrateImages() {
  console.log("\n[9] Migrating images to Cloudinary (SEO names)…")
  if (!CLOUDINARY_CONFIGURED) { console.log("  SKIPPED — Cloudinary not configured on this env."); return }
  let total = 0, okTotal = 0
  const uploadOne = async (url: string, folder: string, hint: string): Promise<string> => {
    if (/res\.cloudinary\.com/.test(url)) return url
    if (url.includes("default_avatar") || url.includes("placeholder")) return url
    const abs = absOldUrl(url)
    if (!abs) return url
    try {
      const resp = await fetch(abs, { signal: AbortSignal.timeout(20000) })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const buf = Buffer.from(await resp.arrayBuffer())
      const mime = resp.headers.get("content-type") || "image/jpeg"
      const result = await cloudinary.uploader.upload(`data:${mime};base64,${buf.toString("base64")}`, {
        folder: `allpropertylink/${folder}`,
        public_id: slugifyPub(hint),
        resource_type: "auto",
        overwrite: false,
      })
      okTotal++
      return result.secure_url
    } catch (e: any) {
      console.error(`  img fail: ${abs.slice(0, 70)} — ${(e.message || "").slice(0, 50)}`)
      return url
    }
  }

  const kycs = await prisma.kycDocument.findMany()
  for (const k of kycs) {
    const f = await uploadOne(k.frontImage, "kyc", `kyc-${k.documentNumber}-front`)
    const b = k.backImage ? await uploadOne(k.backImage, "kyc", `kyc-${k.documentNumber}-back`) : k.backImage
    const p = k.businessPermit ? await uploadOne(k.businessPermit, "kyc", `kyc-${k.documentNumber}-permit`) : k.businessPermit
    total++
    if (f !== k.frontImage || b !== k.backImage || p !== k.businessPermit) {
      await prisma.kycDocument.update({ where: { id: k.id }, data: { frontImage: f, backImage: b, businessPermit: p } })
    }
  }
  console.log(`  KYC: ${total} rows processed, ${okTotal} images uploaded so far`)

  const props = await prisma.property.findMany()
  let n = 0
  for (const pr of props) {
    const imgs: string[] = typeof pr.images === "string" ? JSON.parse(pr.images) : (pr.images as any) || []
    const out: string[] = []
    let i = 1
    for (const im of imgs) {
      n++
      const newUrl = await uploadOne(im, "property-listings", `${slugifyPub(pr.title)}-${i++}`)
      out.push(newUrl || im)
    }
    if (JSON.stringify(out) !== JSON.stringify(imgs)) await prisma.property.update({ where: { id: pr.id }, data: { images: out } })
  }
  console.log(`  properties: ${n} images processed`)

  const svcs = await prisma.serviceListing.findMany()
  n = 0
  for (const s of svcs) {
    const imgs: string[] = s.images ? (typeof s.images === "string" ? JSON.parse(s.images) : (s.images as any)) : []
    if (!imgs.length) continue
    const out: string[] = []
    let i = 1
    for (const im of imgs) {
      n++
      const newUrl = await uploadOne(im, "service-listings", `${slugifyPub(s.title)}-${i++}`)
      out.push(newUrl || im)
    }
    if (JSON.stringify(out) !== JSON.stringify(imgs)) await prisma.serviceListing.update({ where: { id: s.id }, data: { images: out } })
  }
  console.log(`  services: ${n} images processed`)
  console.log(`  IMAGE MIGRATION TOTAL: ${okTotal} uploaded`)
}

async function main() {
  if (!fs.existsSync(DATA_FILE)) { console.error(`DATA_FILE missing: ${DATA_FILE}`); process.exit(1) }
  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

  if (await isDone()) {
    console.log("FRESH TRANSFER ALREADY DONE — skipping.")
    await prisma.$disconnect()
    return
  }

  await ensureAdminsCats()
  await wipe()
  await createReps(data.reps)
  await importUsers(data.users)
  const { idByPhone, idByOld } = await linkUsers(data.users)
  await createMissingOwners(data.properties, data.services, idByPhone)
  await importProps(data.properties, idByPhone)
  await importSvcs(data.services, idByPhone)
  await importKyc(data.kyc, idByOld)
  await migrateImages()
  await markDone()

  console.log("\n=== FRESH TRANSFER COMPLETE ===")
  console.log(`users: ${await prisma.user.count()} | reps: ${await prisma.aplAgent.count()} | props: ${await prisma.property.count()} | svcs: ${await prisma.serviceListing.count()} | kyc: ${await prisma.kycDocument.count()} | admins: ${await prisma.admin.count()} | cats: ${await prisma.serviceCategory.count()}`)
  await prisma.$disconnect()
}

main().catch((e) => { console.error("FRESH TRANSFER FAILED:", e); process.exit(1) })
