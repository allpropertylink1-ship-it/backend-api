import { PrismaClient, Prisma } from "@prisma/client"
import bcrypt from "bcryptjs"
import * as fs from "fs"
import * as path from "path"

const prisma = new PrismaClient()
const HASH = bcrypt.hashSync("Migrate@123", 12)

const DATA_DIR = path.resolve(__dirname, "../../scraped-data")

function readJson(file: string) {
  const raw = fs.readFileSync(path.join(DATA_DIR, file), "utf-8")
  // Some files are double-encoded (browser_evaluate), some are plain arrays (PowerShell merge)
  const parsed = JSON.parse(raw)
  if (Array.isArray(parsed)) return parsed
  if (typeof parsed === "string") return JSON.parse(parsed) as any[]
  throw new Error(`Unexpected JSON structure in ${file}: ${typeof parsed}`)
}

function emailValid(e: string): boolean {
  return !!e && e.includes("@") && !e.includes("�") && !e.includes("—")
}

function genEmail(oldId: number, tag: string): string {
  return `migrated_${tag}_${oldId}@allpropertylink.com`
}

function parseJoined(d: string): Date {
  if (!d || d.includes("�") || d.includes("—")) return new Date("2026-01-01")
  return new Date(d)
}

async function main() {
  console.log("=== All Property Link — Data Migration ===")

  // ── 0. Load all scraped data ────────────────────────────────
  console.log("\n[0] Loading scraped data...")
  const usersData = readJson("all-users.json")
  const propsData = readJson("properties.json")
  const airData = readJson("airbnbs.json")
  const landData = readJson("land.json")
  const svcData = readJson("services.json")
  const fundiData = readJson("fundis.json")
  console.log(`  Users: ${usersData.length}`)
  console.log(`  Properties: ${propsData.length}`)
  console.log(`  Airbnbs: ${airData.length}`)
  console.log(`  Land: ${landData.length}`)
  console.log(`  Services: ${svcData.length}`)
  console.log(`  Fundis: ${fundiData.length}`)

  // ── 1. Ensure admin account exists ──────────────────────────
  console.log("\n[1] Ensuring admin account...")
  const admin = await prisma.admin.upsert({
    where: { email: "allpropertylink1@gmail.com" },
    update: {},
    create: { email: "allpropertylink1@gmail.com", passwordHash: bcrypt.hashSync("Admin@123", 12), fullName: "All Property Link Super Admin", role: "SUPER_ADMIN" },
  })
  const adminId = admin.id
  console.log(`  Admin ID: ${adminId.slice(0, 8)}...`)

  // ── 2. Ensure service categories ────────────────────────────
  console.log("\n[2] Ensuring service categories...")
  const CATEGORIES = [
    { name: "Plumbing", slug: "plumbing", desc: "Professional plumbing services", type: "FUNDI" },
    { name: "Electrical", slug: "electrical", desc: "Electrical wiring, repairs, and installation", type: "FUNDI" },
    { name: "Carpentry", slug: "carpentry", desc: "Custom furniture, cabinetry, and woodwork", type: "FUNDI" },
    { name: "Painting & Decorating", slug: "painting", desc: "Interior and exterior painting", type: "FUNDI" },
    { name: "Masonry & Tiling", slug: "masonry", desc: "Bricklaying, stonework, tiling", type: "FUNDI" },
    { name: "Cleaning Services", slug: "cleaning", desc: "Residential and commercial cleaning", type: "SERVICE_PROVIDER" },
    { name: "Security Services", slug: "security", desc: "Security guard services", type: "SERVICE_PROVIDER" },
    { name: "Property Management", slug: "property-management", desc: "Full property management", type: "SERVICE_PROVIDER" },
    { name: "Landscaping & Gardening", slug: "landscaping", desc: "Garden design and maintenance", type: "SERVICE_PROVIDER" },
    { name: "General Service", slug: "general", desc: "Other services", type: "SERVICE_PROVIDER" },
    { name: "General Fundi", slug: "general-fundi", desc: "Other fundi services", type: "FUNDI" },
  ]
  const catMap: Record<string, string> = {}
  for (const cat of CATEGORIES) {
    const c = await prisma.serviceCategory.upsert({
      where: { slug: cat.slug }, update: {}, create: { name: cat.name, slug: cat.slug, description: cat.desc, type: cat.type },
    })
    catMap[cat.slug] = c.id
  }
  console.log(`  ${Object.keys(catMap).length} categories ready`)

  // ── 3. Migrate users ────────────────────────────────────────
  console.log("\n[3] Migrating users...")
  let userCount = 0; let skippedUserCount = 0
  const userIdMap: Record<string, string> = {} // oldId -> newId
  const userEmailMap: Record<string, string> = {} // email -> newId
  const fundiPhoneEmail: Record<string, string> = {}
  for (const f of fundiData) {
    if (f.email && f.email.includes("@")) fundiPhoneEmail[f.phone?.replace(/\s/g, "")] = f.email
  }

  // sort by joinedAt asc so we create users in chronological order
  const sortedUsers = [...usersData].sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime())

  for (const u of sortedUsers) {
    // Skip old admin user (will be migrated separately or skipped)
    if (u.email === "admin@example.com" && u.displayName === "Main Admin") {
      console.log(`  Skipping old admin user #${u.id} (admin@example.com)`)
      skippedUserCount++
      continue
    }

    // Determine email
    let email = u.email?.trim() || ""
    if (!emailValid(email)) {
      // Try fundis.json for phone match
      const phoneClean = u.phone?.replace(/\s/g, "")
      if (phoneClean && fundiPhoneEmail[phoneClean]) {
        email = fundiPhoneEmail[phoneClean]
      } else {
        email = genEmail(u.id, "user")
      }
    }

    // Check duplicate email
    if (userEmailMap[email]) {
      // Generate unique email
      email = genEmail(u.id, `dup${u.id}`)
    }

    // Map role
    const oldRole = u.role?.toLowerCase() || "agent"
    let newRole: string; let userTypes: string[]

    switch (oldRole) {
      case "agent":
        newRole = "AGENT"; userTypes = ["AGENT"]; break
      case "fundi":
        newRole = "APPLICANT"; userTypes = ["FUNDI"]; break
      case "provider":
        newRole = "APPLICANT"; userTypes = ["SERVICE_PROVIDER"]; break
      case "propertyowner":
        newRole = "APPLICANT"; userTypes = ["PROPERTY_OWNER"]; break
      default:
        newRole = "APPLICANT"; userTypes = ["AGENT"]; break
    }

    // Status mapping
    const oldStatus = u.status?.toLowerCase() || "pending"
    const accountStatus = oldStatus === "approved" ? "ACTIVE" : oldStatus === "rejected" ? "REJECTED" : "PENDING_APPROVAL"
    const kycStatus = oldStatus === "approved" ? "VERIFIED" : "NONE"

    // Split displayName into firstName/lastName
    const parts = (u.displayName || "").trim().split(/\s+/)
    const firstName = parts[0] || "Unknown"
    const lastName = parts.slice(1).join(" ") || "User"

    // Parse location
    const location = u.location?.trim() || ""
    const city = location === "—" || !location ? "" : location
    const estate = u.estate?.trim() || ""
    const substate = estate === "—" || !estate ? null : estate

    // Parse specialties
    let specialties: string[] = []
    if (u.specialty && u.specialty !== "—") {
      specialties = u.specialty.split(",").map((s: string) => s.trim()).filter(Boolean)
    }

    // Build user data
    const userData = {
      email,
      passwordHash: HASH,
      firstName,
      lastName,
      role: newRole as any,
      phone: u.phone?.trim() || null,
      phoneVerified: true,
      userTypes: userTypes as any,
      location: city || null,
      estateSubLocation: substate,
      specialties,
      website: u.website?.trim() || null,
      accountStatus,
      kycStatus,
      approvedAt: accountStatus === "ACTIVE" ? parseJoined(u.joinedAt) : null,
      approvedBy: adminId,
      onboardingComplete: true,
      createdAt: parseJoined(u.joinedAt),
    }

    const existing = await prisma.user.findFirst({ where: { email, deletedAt: null } })
    let user
    if (existing) {
      user = await prisma.user.update({ where: { id: existing.id }, data: userData })
      console.log(`  Updated user #${u.id}: ${email}`)
    } else {
      user = await prisma.user.create({ data: userData as any })
      console.log(`  Created user #${u.id}: ${email}`)
    }

    userIdMap[String(u.id)] = user.id
    userEmailMap[email] = user.id
    userCount++
  }
  console.log(`  Users: ${userCount} created/updated, ${skippedUserCount} skipped`)

  // ── 4. Create KYC documents ─────────────────────────────────
  console.log("\n[4] Creating KYC documents...")
  let kycCount = 0
  for (const u of usersData) {
    const userId = userIdMap[String(u.id)]
    if (!userId) continue

    // Only create KYC for users who have documents
    if (!u.documents || u.documents.length === 0) continue

    const frontDoc = u.documents.find((d: any) => d.type === "id_front")
    const backDoc = u.documents.find((d: any) => d.type === "id_back")

    if (!frontDoc) continue

    const existingKyc = await prisma.kycDocument.findFirst({ where: { userId } })
    if (existingKyc) continue

    await prisma.kycDocument.create({
      data: {
        userId,
        documentType: "NATIONAL_ID",
        documentNumber: `MIGRATED-${u.id}`,
        frontImage: frontDoc.url,
        backImage: backDoc?.url || null,
        status: u.status?.toLowerCase() === "approved" ? "VERIFIED" : "PENDING",
        verifiedAt: u.status?.toLowerCase() === "approved" ? parseJoined(u.joinedAt) : null,
        verifiedBy: u.status?.toLowerCase() === "approved" ? adminId : null,
        bioData: { migratedId: u.id },
      },
    })
    kycCount++
  }
  console.log(`  ${kycCount} KYC documents created`)

  // ── 5. Migrate properties ───────────────────────────────────
  console.log("\n[5] Migrating properties...")

  const agentUsers = await prisma.user.findMany({ where: { role: "AGENT", deletedAt: null }, take: 10 })
  let agentIdx = 0

  function nextAgent(): string | undefined {
    if (agentUsers.length === 0) return undefined
    const id = agentUsers[agentIdx % agentUsers.length].id
    agentIdx++
    return id
  }

  let propCount = 0
  const now = new Date()

  const allProps: any[] = []

  // 5a. Regular properties
  for (const p of propsData) {
    const slug = `migrated-prop-${p.id}-${Date.now()}-${propCount}`
    const purpose = p.type === "rent" ? "FOR_RENT_LONG_TERM" : "FOR_SALE"
    const images = p.image ? [`https://allpropertylink.com${p.image.startsWith("/") ? "" : "/"}${p.image}`] : []

    allProps.push({
      slug,
      title: p.title || `Property #${p.id}`,
      description: p.title || "",
      price: purpose === "FOR_RENT_LONG_TERM" ? new Prisma.Decimal(50000) : new Prisma.Decimal(5000000),
      currency: "KES",
      pricePeriod: purpose === "FOR_RENT_LONG_TERM" ? "PER_MONTH" : "TOTAL",
      propertyType: "HOUSE",
      listingPurpose: purpose,
      status: "AVAILABLE",
      moderationStatus: "APPROVED",
      isPublished: true,
      publishedAt: now,
      reviewedAt: now,
      reviewedBy: adminId,
      address: p.town || "Nairobi",
      city: p.town || "Nairobi",
      region: p.town || "Nairobi",
      country: "Kenya",
      images,
      agentId: nextAgent() || undefined,
      version: 1,
    })
    propCount++
  }

  // 5b. Airbnbs (short-term rentals)
  for (const a of airData) {
    const slug = `migrated-airbnb-${a.id}-${Date.now()}-${propCount}`
    const price = parseFloat((a.price || "0").replace(/[^0-9.]/g, "")) || 5000
    const images = a.image ? [`https://allpropertylink.com${a.image.startsWith("/") ? "" : "/"}${a.image}`] : []

    allProps.push({
      slug,
      title: a.title || `Airbnb #${a.id}`,
      description: a.title || "",
      price: new Prisma.Decimal(price),
      currency: "KES",
      pricePeriod: "PER_NIGHT",
      propertyType: "APARTMENT",
      listingPurpose: "FOR_RENT_SHORT_TERM",
      status: "AVAILABLE",
      moderationStatus: "APPROVED",
      isPublished: true,
      publishedAt: now,
      reviewedAt: now,
      reviewedBy: adminId,
      address: a.location || "Nairobi",
      city: (a.location || "Nairobi").split(" • ")[0].trim(),
      region: "Nairobi",
      country: "Kenya",
      bedrooms: parseInt(a.beds) || 1,
      bathrooms: 1,
      images,
      agentId: nextAgent() || undefined,
      version: 1,
    })
    propCount++
  }

  // 5c. Land
  for (const l of landData) {
    const slug = `migrated-land-${l.id}-${Date.now()}-${propCount}`
    const price = parseFloat((l.price || "0").replace(/[^0-9.]/g, "")) || 1000000
    const images = l.image ? [`https://allpropertylink.com${l.image.startsWith("/") ? "" : "/"}${l.image}`] : []

    allProps.push({
      slug,
      title: l.title || `Land #${l.id}`,
      description: l.title || "",
      price: new Prisma.Decimal(price),
      currency: "KES",
      pricePeriod: "TOTAL",
      propertyType: "LAND",
      listingPurpose: "FOR_SALE",
      status: "AVAILABLE",
      moderationStatus: "APPROVED",
      isPublished: true,
      publishedAt: now,
      reviewedAt: now,
      reviewedBy: adminId,
      address: l.location || "Nairobi",
      city: (l.location || "Nairobi").split(" • ")[0].trim(),
      region: (l.location || "Nairobi").split(" • ")[0].trim(),
      country: "Kenya",
      area: l.unit === "acre" ? 4047 : 100,
      images,
      agentId: nextAgent() || undefined,
      version: 1,
    })
    propCount++
  }

  // Batch insert all properties
  const BATCH = 25
  for (let i = 0; i < allProps.length; i += BATCH) {
    const batch = allProps.slice(i, i + BATCH)
    await prisma.property.createMany({ data: batch as any, skipDuplicates: true })
    console.log(`  Properties batch ${i / BATCH + 1}/${Math.ceil(allProps.length / BATCH)} (${batch.length})`)
  }

  console.log(`  ${propCount} properties created`)

  // ── 6. Migrate services ─────────────────────────────────────
  console.log("\n[6] Migrating services...")
  let svcCount = 0

  // Get all service provider users
  const spUsers = await prisma.user.findMany({ where: { userTypes: { has: "SERVICE_PROVIDER" }, deletedAt: null } })
  let spIdx = 0

  const allSvcs: any[] = []

  for (const s of svcData) {
    const userId = spUsers.length > 0 ? spUsers[spIdx % spUsers.length].id : undefined
    spIdx++
    if (!userId) continue

    const titleClean = (s.title || "Service").replace(/\n/g, " ").trim()

    // Determine category based on title keywords
    let catSlug = "general"
    const t = titleClean.toLowerCase()
    if (t.includes("plumb")) catSlug = "plumbing"
    else if (t.includes("electr")) catSlug = "electrical"
    else if (t.includes("carpent") || t.includes("furniture") || t.includes("wood")) catSlug = "carpentry"
    else if (t.includes("paint") || t.includes("decorat")) catSlug = "painting"
    else if (t.includes("mason") || t.includes("tile") || t.includes("til")) catSlug = "masonry"
    else if (t.includes("clean") || t.includes("laundry") || t.includes("wash")) catSlug = "cleaning"
    else if (t.includes("secur") || t.includes("guard")) catSlug = "security"
    else if (t.includes("property") || t.includes("manage")) catSlug = "property-management"
    else if (t.includes("landscap") || t.includes("garden") || t.includes("lawn")) catSlug = "landscaping"

    allSvcs.push({
      userId,
      categoryId: catMap[catSlug],
      title: titleClean,
      description: titleClean,
      price: new Prisma.Decimal(5000),
      currency: "KES",
      pricePeriod: "TOTAL",
      location: "Nairobi",
      city: "Nairobi",
      region: "Nairobi",
      images: s.image && !s.image.includes("placeholder") ? [s.image] : [],
      status: "ACTIVE",
      moderationStatus: "PENDING_REVIEW",
    })
    svcCount++
  }

  const BATCH_S = 20
  for (let i = 0; i < allSvcs.length; i += BATCH_S) {
    const batch = allSvcs.slice(i, i + BATCH_S)
    await prisma.serviceListing.createMany({ data: batch as any, skipDuplicates: true })
  }
  console.log(`  ${svcCount} services created`)

  // ── 7. Migrate fundis → service listings ────────────────────
  console.log("\n[7] Migrating fundi service listings...")
  let fundiSvcCount = 0

  // Get fundi users
  const fundiUsers = await prisma.user.findMany({ where: { userTypes: { has: "FUNDI" }, deletedAt: null } })
  const allFundiSvcs: any[] = []

  for (const fundi of fundiUsers) {
    const match = fundiData.find((f: any) => {
      const phoneClean = (f.phone || "").replace(/\s/g, "")
      const userPhoneClean = (fundi.phone || "").replace(/\s/g, "")
      return phoneClean === userPhoneClean || phoneClean.includes(userPhoneClean) || userPhoneClean.includes(phoneClean)
    })

    if (!match) continue

    const specialties = (match.specialty || "").split(",").map((s: string) => s.trim()).filter(Boolean)
    if (specialties.length === 0) continue

    for (const spec of specialties) {
      let catSlug = "general-fundi"
      const s = spec.toLowerCase()
      if (s.includes("plumb")) catSlug = "plumbing"
      else if (s.includes("electr")) catSlug = "electrical"
      else if (s.includes("carpent") || s.includes("furniture") || s.includes("cabinet")) catSlug = "carpentry"
      else if (s.includes("paint") || s.includes("decorat") || s.includes("wallpaper")) catSlug = "painting"
      else if (s.includes("mason") || s.includes("tile") || s.includes("til") || s.includes("brick")) catSlug = "masonry"

      allFundiSvcs.push({
        userId: fundi.id,
        categoryId: catMap[catSlug],
        title: `${spec} Services by ${fundi.firstName} ${fundi.lastName}`,
        description: `Professional ${spec.toLowerCase()} services. Contact ${fundi.firstName} ${fundi.lastName} at ${fundi.phone || "N/A"}`,
        price: new Prisma.Decimal(3000),
        currency: "KES",
        pricePeriod: "TOTAL",
        location: fundi.location || "Nairobi",
        city: fundi.location || "Nairobi",
        region: fundi.location || "Nairobi",
        status: "ACTIVE",
        moderationStatus: fundi.accountStatus === "ACTIVE" ? "APPROVED" : "PENDING_REVIEW",
        reviewedAt: fundi.accountStatus === "ACTIVE" ? now : null,
        reviewedBy: fundi.accountStatus === "ACTIVE" ? adminId : null,
      })
      fundiSvcCount++
    }
  }

  const BATCH_F = 20
  for (let i = 0; i < allFundiSvcs.length; i += BATCH_F) {
    const batch = allFundiSvcs.slice(i, i + BATCH_F)
    await prisma.serviceListing.createMany({ data: batch as any, skipDuplicates: true })
  }
  console.log(`  ${fundiSvcCount} fundi service listings created`)

  // ── Summary ─────────────────────────────────────────────────
  console.log("\n=== Migration Summary ===")
  console.log(`  Users migrated:     ${userCount}`)
  console.log(`  KYC documents:      ${kycCount}`)
  console.log(`  Properties created: ${propCount}`)
  console.log(`  Services created:   ${svcCount}`)
  console.log(`  Fundi services:     ${fundiSvcCount}`)

  const totalUsers = await prisma.user.count()
  const totalProps = await prisma.property.count()
  const totalSvcs = await prisma.serviceListing.count()
  console.log(`\nTotal in database:`)
  console.log(`  Users: ${totalUsers}`)
  console.log(`  Properties: ${totalProps}`)
  console.log(`  Services: ${totalSvcs}`)

  console.log("\n=== Migration complete ===")
}

main()
  .catch((e) => { console.error("Migration failed:", e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
