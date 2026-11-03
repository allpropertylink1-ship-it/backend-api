import { PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"
import { TITLE_RESTORE } from "./title-restore-data"
import { ORPHAN_AGENTS } from "./orphan-agents-data"
import { classifyCategory, categoryLabelFromSeoTitle, slugifyCat } from "../src/lib/seo-suggest"
import { PERMISSION_SECTIONS } from "../src/lib/permissions"

const prisma = new PrismaClient()

const HASH = bcrypt.hashSync("Test@123", 12)
const ADMIN_HASH = bcrypt.hashSync("Admin@123", 12)

function img(seed: string) {
  return `https://picsum.photos/seed/${seed}/800/600`
}

interface UserSeed {
  email: string
  phone: string
  firstName: string
  lastName: string
  userType: string
  companyName?: string
  category?: string
  specialties?: string[]
}

interface PropSeed {
  title: string
  desc: string
  price: number
  type: string
  purpose: string
  beds: number
  baths: number
  area: number
  city: string
  region: string
  address: string
  features: string[]
  ownerEmail: string
  imgBase: string
  pricePeriod: string
}

interface ServiceSeed {
  title: string
  desc: string
  price: number
  city: string
  region: string
  location: string
  categorySlug: string
  ownerEmail: string
  imgBase: string
  pricePeriod: string
}

const USERS: UserSeed[] = [
  { email: "john.kamau@example.com", phone: "+254711100001", firstName: "John", lastName: "Kamau", userType: "PROPERTY_OWNER" },
  { email: "mary.wanjiku@example.com", phone: "+254711100002", firstName: "Mary", lastName: "Wanjiku", userType: "AGENT", companyName: "Wanjiku Realty", category: "Real Estate Agent" },
  { email: "peter.ochieng@example.com", phone: "+254711100003", firstName: "Peter", lastName: "Ochieng", userType: "SERVICE_PROVIDER", companyName: "Ochieng Tech Solutions", category: "Service Provider", specialties: ["Plumbing", "Electrical"] },
  { email: "grace.akinyi@example.com", phone: "+254711100004", firstName: "Grace", lastName: "Akinyi", userType: "SERVICE_PROVIDER", companyName: "Akinyi Cleaners Ltd", category: "Service Provider", specialties: ["Cleaning", "Property Management"] },
  { email: "david.mwangi@example.com", phone: "+254711100005", firstName: "David", lastName: "Mwangi", userType: "AGENT", companyName: "Mwangi Properties", category: "Real Estate Agent" },
  { email: "sarah.chebet@example.com", phone: "+254711100006", firstName: "Sarah", lastName: "Chebet", userType: "SERVICE_PROVIDER", companyName: "Chebet Crafts", category: "Service Provider", specialties: ["Carpentry", "Painting", "Masonry"] },
  { email: "james.kiprop@example.com", phone: "+254711100007", firstName: "James", lastName: "Kiprop", userType: "SERVICE_PROVIDER", companyName: "Kiprop Security Services", category: "Service Provider", specialties: ["Security", "Landscaping"] },
  { email: "faith.nyambura@example.com", phone: "+254711100008", firstName: "Faith", lastName: "Nyambura", userType: "PROPERTY_OWNER" },
]

const PROPERTIES: PropSeed[] = [
  { title: "Modern 3-Bedroom House in Lavington", desc: "Stunning modern home in the heart of Lavington featuring an open-plan living area, gourmet kitchen with granite countertops, spacious master ensuite with walk-in closet, and a beautifully landscaped garden. The property has ample parking for two cars, servant quarters, and 24-hour security. Walking distance to Lavington Mall and several international schools.", price: 25000000, type: "HOUSE", purpose: "FOR_SALE", beds: 3, baths: 2, area: 180, city: "Nairobi", region: "Nairobi", address: "45 Lavington Road", features: ["Ensuite master bedroom", "Granite countertops", "Landscaped garden", "Parking for 2 cars", "24hr security", "Servant quarters", "Tiled floors", "Water tank"], ownerEmail: "john.kamau@example.com", imgBase: "house-lavington", pricePeriod: "TOTAL" },
  { title: "Spacious 4-Bedroom Home in Karen", desc: "A beautiful family home set on a half-acre plot in prestigious Karen. Features include a large living room with fireplace, modern kitchen, four generous bedrooms with the master ensuite, and a expansive garden perfect for children. The property has a borehole, solar water heating, and electric fence.", price: 180000, type: "HOUSE", purpose: "FOR_RENT_LONG_TERM", beds: 4, baths: 3, area: 220, city: "Nairobi", region: "Nairobi", address: "123 Karen Road", features: ["Fireplace", "Borehole", "Solar water heating", "Electric fence", "Large garden", "Staff quarters", "Double garage", "CCTV"], ownerEmail: "mary.wanjiku@example.com", imgBase: "house-karen", pricePeriod: "PER_MONTH" },
  { title: "Elegant 5-Bedroom House in Runda", desc: "Executive home in the exclusive Runda estate offering unmatched luxury. This 5-bedroom property features a modern open-plan design, state-of-the-art kitchen, home theatre, wine cellar, swimming pool, and manicured tropical garden. Perfect for discerning families or corporate rentals.", price: 45000, type: "HOUSE", purpose: "FOR_RENT_SHORT_TERM", beds: 5, baths: 4, area: 350, city: "Nairobi", region: "Nairobi", address: "78 Runda Close", features: ["Swimming pool", "Home theatre", "Wine cellar", "Manicured garden", "Smart home system", "Backup generator", "Staff quarters", "Electric gate"], ownerEmail: "david.mwangi@example.com", imgBase: "house-runda", pricePeriod: "PER_NIGHT" },
  { title: "Luxury 2-Bedroom Apartment in Westlands", desc: "Premium apartment in a high-rise building with panoramic city views. Open-plan living with floor-to-ceiling windows, modern kitchen with built-in appliances, master ensuite, and a private balcony. Building amenities include gym, pool, and 24-hour concierge.", price: 14000000, type: "APARTMENT", purpose: "FOR_SALE", beds: 2, baths: 2, area: 95, city: "Nairobi", region: "Nairobi", address: "12 Westlands Avenue", features: ["City views", "Built-in appliances", "Private balcony", "Gym access", "Swimming pool", "24hr concierge", "Underground parking", "Backup generator"], ownerEmail: "john.kamau@example.com", imgBase: "apt-westlands", pricePeriod: "TOTAL" },
  { title: "Cozy Studio Apartment in Kilimani", desc: "Well-furnished studio apartment perfect for young professionals. Features a combined living/sleeping area, kitchenette, modern bathroom, and access to rooftop terrace with BBQ area. Ideally located near Yaya Centre with easy access to matatus and restaurants.", price: 35000, type: "APARTMENT", purpose: "FOR_RENT_LONG_TERM", beds: 0, baths: 1, area: 35, city: "Nairobi", region: "Nairobi", address: "56 Kilimani Road", features: ["Furnished", "Kitchenette", "Rooftop terrace", "BBQ area", "Near Yaya Centre", "Water included", "WiFi ready", "Security lights"], ownerEmail: "mary.wanjiku@example.com", imgBase: "apt-kilimani", pricePeriod: "PER_MONTH" },
  { title: "Furnished 1-Bedroom Apartment in Kileleshwa", desc: "Charming fully-furnished apartment in a quiet Kileleshwa compound. Open-plan living with modern finishes, fully equipped kitchen, spacious bedroom with built-in wardrobes, and a balcony overlooking the courtyard. Ideal for expats or professionals.", price: 12000, type: "APARTMENT", purpose: "FOR_RENT_SHORT_TERM", beds: 1, baths: 1, area: 50, city: "Nairobi", region: "Nairobi", address: "8 Kileleshwa Lane", features: ["Fully furnished", "Equipped kitchen", "Built-in wardrobes", "Courtyard view", "Parking", "Hot water", "WiFi", "Weekly cleaning"], ownerEmail: "david.mwangi@example.com", imgBase: "apt-kileleshwa", pricePeriod: "PER_NIGHT" },
  { title: "Prime Development Land in Tatu City", desc: "Rare opportunity to own a prime plot in the rapidly developing Tatu City special economic zone. Ready for immediate development with water and electricity connections at the boundary. Ideal for residential or mixed-use development. Tatu City offers world-class infrastructure including roads, water, and fibre optic connectivity.", price: 8500000, type: "LAND", purpose: "FOR_SALE", beds: 0, baths: 0, area: 400, city: "Kiambu", region: "Kiambu", address: "Tatu City, Block D", features: ["Water connection", "Electricity at boundary", "Road access", "Fibre optic ready", "Fenced", "Surveyed", "Title deed ready", "Mixed-use zoning"], ownerEmail: "john.kamau@example.com", imgBase: "land-tatu", pricePeriod: "TOTAL" },
  { title: "Agricultural Land in Athi River", desc: "8-acre parcel of agricultural land ideal for farming or agri-business. The land is currently under light cultivation and has a seasonal stream running through it. Suitable for horticulture, dairy farming, or as an investment with good appreciation potential given the proximity to Nairobi.", price: 6000000, type: "LAND", purpose: "FOR_SALE", beds: 0, baths: 0, area: 32000, city: "Athi River", region: "Machakos", address: "Athi River, Plot 45", features: ["Seasonal stream", "Fertile soil", "Road access", "Near tarmac", "Fenced", "Title deed", "Electricity nearby", "Water borehole potential"], ownerEmail: "mary.wanjiku@example.com", imgBase: "land-athiriver", pricePeriod: "TOTAL" },
  { title: "Retail Space in Nairobi CBD", desc: "Prime commercial space on the ground floor of a high-traffic building in Nairobi's central business district. Large open-plan layout with street-facing windows, mezzanine level, and storage room. Previously used as a restaurant. High foot traffic area near major banks and hotels.", price: 350000, type: "COMMERCIAL", purpose: "FOR_RENT_LONG_TERM", beds: 0, baths: 2, area: 150, city: "Nairobi", region: "Nairobi", address: "Moi Avenue, Ambassador Building", features: ["Street frontage", "Mezzanine level", "Storage room", "Customer toilet", "Staff toilet", "Alarm system", "Roller shutters", "Signage space"], ownerEmail: "david.mwangi@example.com", imgBase: "commercial-cbd", pricePeriod: "PER_MONTH" },
]

const CATEGORIES = [
  { name: "Plumbing", slug: "plumbing", desc: "Professional plumbing services for repairs, installations, and maintenance", type: "FUNDI" },
  { name: "Electrical", slug: "electrical", desc: "Electrical wiring, repairs, and installation services", type: "FUNDI" },
  { name: "Carpentry", slug: "carpentry", desc: "Custom furniture, cabinetry, and woodwork solutions", type: "FUNDI" },
  { name: "Painting & Decorating", slug: "painting", desc: "Interior and exterior painting, wallpapering, and decorative finishes", type: "FUNDI" },
  { name: "Masonry & Tiling", slug: "masonry", desc: "Bricklaying, stonework, tiling, and concrete works", type: "FUNDI" },
  { name: "Cleaning Services", slug: "cleaning", desc: "Residential and commercial cleaning, deep cleaning, and janitorial services", type: "SERVICE_PROVIDER" },
  { name: "Security Services", slug: "security", desc: "24/7 security guard services, CCTV installation, and alarm systems", type: "SERVICE_PROVIDER" },
  { name: "Property Management", slug: "property-management", desc: "Full property management including tenant sourcing, rent collection, and maintenance", type: "SERVICE_PROVIDER" },
  { name: "Landscaping & Gardening", slug: "landscaping", desc: "Garden design, lawn maintenance, tree trimming, and outdoor renovations", type: "SERVICE_PROVIDER" },
]

const SERVICES: ServiceSeed[] = [
  { title: "Expert Plumbing Services - Repairs & Installation", desc: "Licensed plumber with over 10 years of experience. Specializing in burst pipe repairs, water heater installation, drainage unblocking, bathroom renovations, and general plumbing maintenance. Fast response time, quality workmanship, and all work guaranteed. Serving Nairobi and surrounding areas.", price: 3500, city: "Nairobi", region: "Nairobi", location: "Various locations across Nairobi", categorySlug: "plumbing", ownerEmail: "peter.ochieng@example.com", imgBase: "service-plumbing", pricePeriod: "TOTAL" },
  { title: "Professional Electrical Services - Wiring & Repairs", desc: "Qualified electrician offering comprehensive electrical services including house wiring, fault diagnosis, switchboard upgrades, lighting installation, and safety inspections. Fully insured with valid KPLC certification. Emergency call-outs available 24/7.", price: 4000, city: "Nairobi", region: "Nairobi", location: "Nairobi metro area", categorySlug: "electrical", ownerEmail: "peter.ochieng@example.com", imgBase: "service-electrical", pricePeriod: "TOTAL" },
  { title: "Custom Carpentry & Woodwork Solutions", desc: "Skilled carpenter specializing in custom furniture design and construction. Services include kitchen cabinets, wardrobes, bookshelves, bed frames, dining tables, and office furniture. Use of premium hardwoods and modern finishes. Free on-site consultation and measurement.", price: 5000, city: "Nairobi", region: "Nairobi", location: "Nairobi, Kiambu, Machakos", categorySlug: "carpentry", ownerEmail: "sarah.chebet@example.com", imgBase: "service-carpentry", pricePeriod: "TOTAL" },
  { title: "Quality Painting & Decorating Services", desc: "Experienced painting team delivering flawless finishes for residential and commercial properties. Services include interior/exterior painting, texture coating, wallpaper installation, and decorative finishes. We use premium paints and proper surface preparation for lasting results.", price: 2500, city: "Nairobi", region: "Nairobi", location: "Nairobi county", categorySlug: "painting", ownerEmail: "sarah.chebet@example.com", imgBase: "service-painting", pricePeriod: "TOTAL" },
  { title: "Professional Masonry & Tiling Works", desc: "Master mason with 15 years of experience in bricklaying, stone cladding, concrete works, and ceramic/porcelain tiling. Specializing in shower rooms, kitchen backsplashes, floor tiling, retaining walls, and decorative stone features. Quality finishes guaranteed.", price: 3000, city: "Nairobi", region: "Nairobi", location: "Nairobi and environs", categorySlug: "masonry", ownerEmail: "sarah.chebet@example.com", imgBase: "service-masonry", pricePeriod: "TOTAL" },
  { title: "Comprehensive House Cleaning Services", desc: "Professional cleaning team offering deep cleaning, regular housekeeping, office cleaning, move-in/move-out cleaning, and carpet steam cleaning. Eco-friendly products used. All staff are vetted, trained, and insured. Weekly, bi-weekly, or one-off services available.", price: 1500, city: "Nairobi", region: "Nairobi", location: "Nairobi residential areas", categorySlug: "cleaning", ownerEmail: "grace.akinyi@example.com", imgBase: "service-cleaning", pricePeriod: "TOTAL" },
  { title: "24/7 Security Guard Services", desc: "Reliable security company providing trained guard services for residential estates, commercial buildings, and construction sites. Guards undergo thorough background checks and training. Services include access control, patrol, monitoring, and emergency response. Armed and unarmed options available.", price: 45000, city: "Nairobi", region: "Nairobi", location: "Nairobi metropolitan region", categorySlug: "security", ownerEmail: "james.kiprop@example.com", imgBase: "service-security", pricePeriod: "PER_MONTH" },
  { title: "Full Property Management Solutions", desc: "End-to-end property management services for landlords and investors. We handle tenant sourcing and vetting, rent collection, maintenance coordination, legal compliance, and regular property inspections. Monthly statements and online portal access. Maximize your rental income with professional management.", price: 10000, city: "Nairobi", region: "Nairobi", location: "Nairobi", categorySlug: "property-management", ownerEmail: "grace.akinyi@example.com", imgBase: "service-property-mgmt", pricePeriod: "PER_MONTH" },
  { title: "Professional Landscaping & Garden Design", desc: "Creative landscaping company transforming outdoor spaces into beautiful, functional environments. Services include garden design, lawn installation and maintenance, hedge trimming, tree pruning, flower bed planting, irrigation systems, and outdoor lighting. Residential and commercial projects welcome.", price: 8000, city: "Nairobi", region: "Nairobi", location: "Nairobi", categorySlug: "landscaping", ownerEmail: "james.kiprop@example.com", imgBase: "service-landscaping", pricePeriod: "TOTAL" },
]

async function main() {
  console.log("=== Seeding All Property Link ===")

  // ── 1. Admin accounts ──────────────────────────────────────
  console.log("\n[1/7] Admin accounts...")
  // Phase 5b: derive from the matrix so new sections (e.g. issues) are
  // granted automatically instead of rotting in a hardcoded list.
  const fullPerms = {} as Record<string, { read: boolean; write: boolean }>
  for (const s of Object.keys(PERMISSION_SECTIONS)) {
    fullPerms[s] = { read: true, write: true }
  }
  // Security: update must NEVER overwrite passwordHash — every bootstrap
  // seed run used to reset both admins to Admin@123, silently undoing any
  // password change. Default hash applies to fresh creates only.
  await prisma.admin.upsert({
    where: { email: "admin@allpropertylink.com" },
    update: { fullName: "Admin User", role: "ADMIN", permissions: fullPerms },
    create: { email: "admin@allpropertylink.com", passwordHash: ADMIN_HASH, fullName: "Admin User", role: "ADMIN", permissions: fullPerms },
  })
  await prisma.admin.upsert({
    where: { email: "allpropertylink1@gmail.com" },
    update: { fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms },
    create: { email: "allpropertylink1@gmail.com", passwordHash: ADMIN_HASH, fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms },
  })
  const admins = await prisma.admin.findMany({ select: { id: true } })
  const adminId = admins[0]?.id || ""
  console.log(`  2 admins ready (using admin ID: ${adminId.slice(0, 8)}...)`)

  // ── 1b. Commission rates (default rate card) ─────────────────────
  console.log("\n[1b/7] Commission rates...")
  const DEFAULT_RATES = [
    { claimType: "OWNER", amount: 500 },
    { claimType: "AGENT", amount: 500 },
    { claimType: "BNB", amount: 400 },
    { claimType: "SERVICE_PROVIDER", amount: 300 },
    { claimType: "FUNDI", amount: 300 },
  ]
  for (const r of DEFAULT_RATES) {
    await prisma.commissionRate.upsert({
      where: { claimType: r.claimType },
      update: { amount: r.amount, active: true },
      create: { claimType: r.claimType, amount: r.amount, active: true },
    })
  }
  console.log(`  ${DEFAULT_RATES.length} commission rates seeded`)

  // ── 2. Service categories ──────────────────────────────────
  console.log("\n[2/7] Service categories...")
  for (const cat of CATEGORIES) {
    await prisma.serviceCategory.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, description: cat.desc, type: cat.type },
      create: { name: cat.name, slug: cat.slug, description: cat.desc, type: cat.type },
    })
  }
  console.log(`  ${CATEGORIES.length} categories created`)

  // ── 2b. Access-matrix backfill (idempotent, runs on every seed) ──
  // All rep-linked rows must carry isAgent=true (dashboard gates read it).
  console.log("\n[2b/7] Access-matrix backfill...")
  const linkedFlag = await prisma.user.updateMany({
    where: { aplAgentId: { not: null }, isAgent: false },
    data: { isAgent: true },
  })
  console.log(`  isAgent backfill: ${linkedFlag.count} linked users updated`)
  // One account = one type: resolve multi-type rows to primaryUserType (else first).
  const multiCandidates = await prisma.user.findMany({
    where: { deletedAt: null },
    select: { id: true, email: true, userTypes: true, primaryUserType: true },
  })
  let singleFixed = 0
  const comboCounts: Record<string, number> = {}
  for (const u of multiCandidates) {
    const types = (u.userTypes ?? []) as string[]
    if (types.length > 1) {
      const keep = (u.primaryUserType as string | null) && types.includes(u.primaryUserType as string)
        ? (u.primaryUserType as string)
        : types[0]
      comboCounts[types.slice().sort().join("+")] = (comboCounts[types.slice().sort().join("+")] || 0) + 1
      await prisma.user.update({
        where: { id: u.id },
        data: { userTypes: [keep as any], primaryUserType: keep as any },
      })
      singleFixed++
    }
  }
  console.log(`  single-type resolution: ${singleFixed} users fixed ${JSON.stringify(comboCounts)}`)

  // ── 2c. Phase 1 migration corrections (idempotent, runs on every seed) ──
  // Locked 2026-09-23 with the owner: rep registry fixes, fake-email
  // blanking, departed-rep offboarding, rep self-account homing. The
  // mustChangePassword backfill is one-shot via transferMarker. Never any
  // wipe: only targeted updates with before/after logging.
  console.log("\n[2c/7] Phase 1 migration corrections...")
  const canon9 = (p: unknown): string => String(p || "").replace(/\D/g, "").slice(-9)

  // (a) Registry corrections keyed by stable agentCode
  const repFixes: Array<{ code: string; email?: string; phone?: string }> = [
    { code: "APL-LUC-006-08/26", email: "mubealucy1735@gmail.com" },
    { code: "APL-FAI-002-08/26", phone: "+254114266003" },
  ]
  for (const f of repFixes) {
    const rep = await prisma.aplAgent.findUnique({ where: { agentCode: f.code } })
    if (!rep) { console.log(`  rep ${f.code} not present — skipping`); continue }
    const data: Record<string, string> = {}
    if (f.email && rep.email !== f.email) {
      const clash = await prisma.aplAgent.findUnique({ where: { email: f.email } })
      if (!clash) data.email = f.email
      else console.log(`  rep ${f.code}: target email taken — skipping email fix`)
    }
    if (f.phone && rep.phone !== f.phone) data.phone = f.phone
    if (Object.keys(data).length) {
      await prisma.aplAgent.update({ where: { id: rep.id }, data })
      console.log(`  rep ${f.code} corrected: ${Object.keys(data).join(",")}`)
      const linked = await prisma.user.findFirst({ where: { aplAgentId: rep.id } })
      if (linked && data.email && linked.email !== data.email) {
        const userClash = await prisma.user.findFirst({ where: { email: data.email, deletedAt: null } })
        if (!userClash) await prisma.user.update({ where: { id: linked.id }, data: { email: data.email } })
      }
    }
  }
  // 11th rep (previously resync-only)
  await prisma.aplAgent.upsert({
    where: { agentCode: "APL-FAI-012-09/26" },
    update: {},
    create: { fullName: "Faith Mwangi", email: "wangechifaithofficial@gmail.com", phone: "+254769688033", agentCode: "APL-FAI-012-09/26", passwordHash: HASH, mustChangePassword: true, status: "ACTIVE" },
  })

  // (b) Departed reps → INACTIVE; their users to Unassigned
  for (const code of ["APL-MAR-007-08/26", "APL-TAB-009-08/26"]) {
    const rep = await prisma.aplAgent.findUnique({ where: { agentCode: code } })
    if (rep && rep.status !== "INACTIVE") {
      await prisma.aplAgent.update({ where: { id: rep.id }, data: { status: "INACTIVE", suspendedReason: "Departed — users/listings moved to Unassigned (Phase 1, 2026-09-23)" } })
      console.log(`  rep ${code} set INACTIVE`)
    }
  }
  const inactiveIds = (await prisma.aplAgent.findMany({ where: { status: "INACTIVE" }, select: { id: true } })).map((r) => r.id)
  if (inactiveIds.length) {
    const un = await prisma.user.updateMany({ where: { aplAgentId: { in: inactiveIds } }, data: { aplAgentId: null, referredByAgentCode: null } })
    console.log(`  unassigned ${un.count} users from departed reps`)
  }

  // (c) Rep self-accounts home: user phone == ACTIVE rep phone → link.
  // Reps are never referred; own-phone match beats any inherited link.
  const activeReps = await prisma.aplAgent.findMany({ where: { status: "ACTIVE" } })
  const liveUsers = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, phone: true, aplAgentId: true } })
  let homed = 0
  for (const rep of activeReps) {
    const key = canon9(rep.phone)
    if (!key) continue
    for (const u of liveUsers) {
      if (u.phone && canon9(u.phone) === key && u.aplAgentId !== rep.id) {
        await prisma.user.update({ where: { id: u.id }, data: { aplAgentId: rep.id, referredByAgentCode: rep.agentCode, isAgent: true } })
        homed++
      }
    }
  }
  console.log(`  rep self-accounts homed: ${homed}`)

  // (d) Fake-email blanking: invented + test + phone-in-email → NULL
  // (Postgres allows multiple NULLs; phone/OTP login keeps working.)
  const emailCands = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, email: true } })
  let blanked = 0
  for (const u of emailCands) {
    const e = u.email || ""
    const fake = e.startsWith("migrated_") || e.startsWith("owner_")
      || e.endsWith(".local") || e === "admin@example.com" || (e !== "" && !e.includes("@"))
    if (fake) {
      await prisma.user.update({ where: { id: u.id }, data: { email: null } })
      blanked++
    }
  }
  console.log(`  blanked ${blanked} fake emails`)

  // (e) mustChangePassword backfill — ONE-SHOT (marker), then never again
  const phase1Done = await prisma.transferMarker.findUnique({ where: { id: "phase1-2026-09-23" } })
  if (!phase1Done) {
    const cutoff = new Date("2026-08-01T00:00:00Z")
    const back = await prisma.user.updateMany({
      where: {
        mustChangePassword: false, passwordHash: { not: null },
        OR: [{ email: null }, { aplAgentId: { not: null } }, { createdAt: { lt: cutoff } }],
      },
      data: { mustChangePassword: true },
    })
    console.log(`  mustChangePassword backfill: ${back.count} users flagged`)
    await prisma.transferMarker.create({ data: { id: "phase1-2026-09-23" } })
  } else {
    console.log("  mustChangePassword backfill already done — skipping")
  }

  // ── 2d. Phase 3 title + category restoration (idempotent) ──
  // Titles: restore the human original ONLY where the live row still
  // carries the exact generated SEO text (untouched migrated rows).
  // Owner-edited rows differ → skipped + counted, never overwritten.
  console.log("\n[2d/7] Phase 3 title/category restoration...")
  const liveProps = await prisma.property.findMany({ select: { id: true, slug: true, title: true, description: true } })
  let titlesRestored = 0, titlesSkipped = 0, titlesUnknown = 0
  for (const p of liveProps) {
    const m = TITLE_RESTORE[p.slug]
    if (!m) { titlesUnknown++; continue }
    if (p.title !== m.generatedTitle || p.description !== m.generatedDescription) { titlesSkipped++; continue }
    await prisma.property.update({
      where: { id: p.id },
      data: { title: m.title, ...(m.description !== null ? { description: m.description } : {}) },
    })
    titlesRestored++
  }
  console.log(`  titles restored: ${titlesRestored} | edited-live skipped: ${titlesSkipped} | unknown slug: ${titlesUnknown}`)

  // Categories: recover each service's TRUE label from its migrated title
  // (`Company — Label in City`), create it as a real category when missing,
  // and re-link. Genuine unknowns (no pattern) stay for the rep queue.
  const catCache = new Map<string, string>()
  const getCatId = async (label: string, fundi: boolean): Promise<string> => {
    const slug = slugifyCat(label)
    const hit = catCache.get(slug)
    if (hit) return hit
    const found = await prisma.serviceCategory.findUnique({ where: { slug } })
    if (found) { catCache.set(slug, found.id); return found.id }
    const created = await prisma.serviceCategory.create({
      data: { name: label, slug, description: `${label} services`, type: fundi ? "FUNDI" : "SERVICE_PROVIDER" },
    })
    catCache.set(slug, created.id)
    return created.id
  }
  const liveSvcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, categoryId: true } })
  let remapped = 0, catCreated = 0, catSkipped = 0
  const beforeCats = await prisma.serviceCategory.count()
  for (const s of liveSvcs) {
    const label = categoryLabelFromSeoTitle(s.title)
    if (!label) { catSkipped++; continue }
    const c = classifyCategory(label)
    if (!c) { catSkipped++; continue }
    const id = await getCatId(c.name, c.fundi)
    if (id !== s.categoryId) {
      await prisma.serviceListing.update({ where: { id: s.id }, data: { categoryId: id } })
      remapped++
    }
  }
  catCreated = (await prisma.serviceCategory.count()) - beforeCats
  console.log(`  services remapped: ${remapped} | categories created: ${catCreated} | no-pattern skipped: ${catSkipped}`)

  // ── 2e. Phase 4 address cleaning (idempotent, conservative) ──
  // Strips migration junk (� U+FFFD, · separators) and collapses
  // duplicated "Nairobi, Nairobi"-style parts. Only touches rows that
  // contain junk or case-insensitive duplicate parts; pins stay NULL for
  // the client Nominatim fallback + NO_PIN queue flags (no server-side
  // bulk geocoding on shared hosting).
  const cleanPart = (s: string): string | null => {
    const t = s.replace(/�/g, "").replace(/[•·|]/g, " ").replace(/\s{2,}/g, " ").trim()
    return t || null
  }
  const cleanAddress = (address: string, city: string): { address: string; city: string } | null => {
    if (!/[�•·|]/.test(address) && !/[�•·|]/.test(city)) {
      const parts = address.split(",").map((p) => p.trim()).filter(Boolean)
      const seen = new Set<string>()
      const deduped: string[] = []
      for (const p of parts) {
        const k = p.toLowerCase()
        if (seen.has(k)) continue
        seen.add(k)
        deduped.push(p)
      }
      if (deduped.length === parts.length) return null
      return { address: deduped.join(", ") || address, city }
    }
    const parts = address.split(",").map((p) => cleanPart(p)).filter((p): p is string => !!p)
    const seen = new Set<string>()
    const deduped: string[] = []
    for (const p of parts) {
      const k = p.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      deduped.push(p)
    }
    const cleanCity = cleanPart(city) || city
    return { address: deduped.join(", ") || "Kenya", city: cleanCity }
  }
  const liveAddrs = await prisma.property.findMany({ select: { id: true, address: true, city: true } })
  let addrsFixed = 0
  for (const p of liveAddrs) {
    const fixed = cleanAddress(p.address, p.city)
    if (fixed && (fixed.address !== p.address || fixed.city !== p.city)) {
      await prisma.property.update({ where: { id: p.id }, data: { address: fixed.address, city: fixed.city } })
      addrsFixed++
    }
  }
  console.log(`  addresses cleaned: ${addrsFixed} of ${liveAddrs.length}`)

  // ── 2f. Phase 5b orphan homing (idempotent) ──
  // Recheck finding (2026-09-24): ownerless listings DO have old-site
  // agents (land/stay details were never scraped). Link each agent-less
  // property to its agent's user account; create a flagged ghost owner
  // only when no account exists. NEVER touches properties that already
  // have an owner. Ghosts land Unassigned for the issues queues.
  console.log("\n[2f/7] Phase 5b orphan homing...")
  const orphans = await prisma.property.findMany({ where: { agentId: null, deletedAt: null }, select: { id: true, slug: true } })
  let linked = 0, ghosts = 0, unknownAgent = 0
  for (const p of orphans) {
    const agent = ORPHAN_AGENTS[p.slug]
    if (!agent || (!agent.phone && !agent.email)) { unknownAgent++; continue }
    const key = canon9(agent.phone)
    let ownerId: string | null = null
    if (key) {
      const byPhone = await prisma.user.findFirst({ where: { phone: agent.phone, deletedAt: null }, select: { id: true } })
        || (await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, phone: true } }))
          .find((u) => u.phone && canon9(u.phone) === key)
      ownerId = byPhone?.id || null
    }
    if (!ownerId && agent.email) {
      const byEmail = await prisma.user.findFirst({ where: { email: agent.email.toLowerCase(), deletedAt: null }, select: { id: true } })
      ownerId = byEmail?.id || null
    }
    if (!ownerId) {
      // Same email on a different phone = a different person: steal
      // nothing, invent nothing — the row stays orphaned for the queue.
      const email = (agent.email || "").toLowerCase() || null
      if (email) {
        const clash = await prisma.user.findFirst({ where: { email, deletedAt: null }, select: { id: true } })
        if (clash) { unknownAgent++; continue }
      }
      const parts = String(agent.name || "Listing Owner").trim().split(/\s+/)
      const ghost = await prisma.user.create({
        data: {
          email,
          passwordHash: HASH,
          mustChangePassword: true,
          firstName: parts[0] || "Listing", lastName: parts.slice(1).join(" ") || "Owner",
          role: "AGENT", phone: agent.phone,
          phoneVerified: !!agent.phone, userTypes: ["AGENT"],
          companyName: agent.name || null,
          accountStatus: "ACTIVE", kycStatus: "NONE",
          onboardingComplete: true,
          aplAgentId: null, referredByAgentCode: null,
        },
      })
      ownerId = ghost.id
      ghosts++
    }
    if (ownerId) {
      await prisma.property.update({ where: { id: p.id }, data: { agentId: ownerId } })
      linked++
    }
  }
  console.log(`  orphans homed: ${linked} linked (incl. ${ghosts} new flagged ghosts) | no agent info: ${unknownAgent} of ${orphans.length}`)

  // ── 2g. Phase 5b land ages (idempotent) ──
  // Miss-hunt finding (2026-09-24): listing ages were never migrated —
  // every row shows its import date. land.json carries the true posting
  // dates; restore createdAt where the live row is newer (import-stamped).
  // Match by normalized title; units/sizes need a dedicated schema field
  // (area is sq-ft Int) and are reported, not forced.
  const LAND_AGES: [string, string][] = [
    ["1/8 acre kiawara plot for sale", "2026-07-11 19:40:26"],
    ["1/8 acre plot for sale,nanyuki", "2026-07-11 19:34:35"],
    ["50*100 plots for sale,diani", "2026-07-07 18:17:13"],
    ["50*100 prime plots for sale, kitengela", "2026-07-07 18:05:15"],
    ["kakoneni acres for sale, malindi", "2026-07-07 11:28:54"],
    ["50*100 beach plot,ocean view, malindi", "2026-07-07 11:20:25"],
    ["land for sale in dakacha,malindi", "2026-07-05 19:50:11"],
    ["1/8 acre for sale,kivandini,matuu", "2026-07-05 19:39:28"],
    ["1 acre for sale,kanthuni,makueni", "2026-07-05 17:51:24"],
    ["1 acre for sale,makindu, makueni", "2026-07-05 17:41:35"],
    ["muranga/mirira area,1/8 acre for sale", "2026-07-03 14:27:28"],
    ["1/8 acre land for sale,muranga", "2026-07-03 14:21:06"],
    ["greenwood, nyali, 2.7 acres", "2026-07-02 12:45:28"],
    ["lakeview land for sale,paga beach,kisumu", "2026-07-02 07:21:00"],
    ["joska", "2026-07-01 07:36:22"],
    ["lukenya girls high school area", "2026-07-01 07:34:59"],
    ["1/8 acre, laikipia plot for sale, nyeri-nanyuki highway.", "2026-06-27 18:17:43"],
    ["1/8 acre,chaka,nyeri-nanyuki highway", "2026-06-27 12:58:48"],
    ["solio village,nyeri-nyahururu highway", "2026-06-24 12:58:48"],
    ["airport view garden", "2026-06-22 10:01:39"],
    ["shiloh garden", "2026-06-22 09:22:14"],
    ["tulivu garden phase 5", "2026-06-22 09:20:07"],
    ["bliss garden phase 8", "2026-06-22 09:16:54"],
    ["land half acre", "2026-06-20 17:51:37"],
    ["prime land,in acres, in malindi", "2026-06-19 07:08:41"],
    ["50 by 100 prime plots,matuu", "2026-06-16 10:53:43"],
    ["land", "2026-04-21 06:29:01"],
    ["title", "2026-04-20 08:25:32"],
    ["muigai estate, kitengela", "2026-04-05 12:32:37"],
    ["plot at muigai estate", "2026-04-05 11:46:58"],
  ]
  const normTitle = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim()
  const landRows = await prisma.property.findMany({ where: { propertyType: "LAND", deletedAt: null }, select: { id: true, title: true, createdAt: true } })
  const ageByTitle = new Map(LAND_AGES)
  let agesFixed = 0, agesUnknown = 0
  for (const p of landRows) {
    const old = ageByTitle.get(normTitle(p.title))
    if (!old) { agesUnknown++; continue }
    const oldDate = new Date(old.replace(" ", "T") + "Z")
    if (Number.isNaN(oldDate.getTime()) || p.createdAt <= oldDate) continue
    await prisma.property.update({ where: { id: p.id }, data: { createdAt: oldDate } })
    agesFixed++
  }
  console.log(`  land ages restored: ${agesFixed} | unmatched titles: ${agesUnknown} of ${landRows.length}`)

  // ── 2h. Phase 5b plot sizes (idempotent) ──
  // Miss-hunt finding (2026-09-24): plot sizes lived only in the old land
  // table (acres/sqm) and never migrated. New plotSize/plotSizeUnit columns
  // hold them verbatim — only explicit numeric sizes, no word-guessing
  // ("1/8 Acre" stays for human entry via the form). Only fills NULL rows.
  // Word-sized plots ("1/8 Acre", "50*100") are left NULL deliberately —
  // inferring fractions from words is guessing; owners enter them via form.
  const LAND_SIZES: [string, number | null, string][] = [
    ["greenwood, nyali, 2.7 acres", 2.7, "ACRE"],
    ["joska", 50.1, "ACRE"],
    ["lukenya girls high school area", 40.8, "ACRE"],
    ["1/8 acre,chaka,nyeri-nanyuki highway", 19.0, "ACRE"],
    ["solio village,nyeri-nyahururu highway", 19.0, "ACRE"],
    ["airport view garden", 0.11, "ACRE"],
    ["shiloh garden", 0.11, "ACRE"],
    ["tulivu garden phase 5", 0.11, "ACRE"],
    ["bliss garden phase 8", 0.11, "ACRE"],
    ["land half acre", 0.23, "ACRE"],
    ["land", 10.0, "ACRE"],
    ["title", 10.0, "ACRE"],
    ["muigai estate, kitengela", 0.5, "ACRE"],
    ["plot at muigai estate", 0.04, "ACRE"],
    ["1/8 acre kiawara plot for sale", 0.125, "ACRE"],
    ["1/8 acre plot for sale,nanyuki", 0.125, "ACRE"],
    ["50*100 plots for sale,diani", null, "SQM"],
    ["50*100 prime plots for sale, kitengela", null, "ACRE"],
    ["kakoneni acres for sale, malindi", null, "ACRE"],
    ["50*100 beach plot,ocean view, malindi", null, "SQM"],
    ["land for sale in dakacha,malindi", null, "ACRE"],
  ]
  const sizeByTitle = new Map<string, [number | null, string]>()
  for (const [t, s, u] of LAND_SIZES) sizeByTitle.set(t, [s, u])
  const landSizeRows = await prisma.property.findMany({
    where: { propertyType: "LAND", deletedAt: null, plotSize: null },
    select: { id: true, title: true },
  })
  let sizesFixed = 0, sizesUnknown = 0
  for (const p of landSizeRows) {
    const hit = sizeByTitle.get(normTitle(p.title))
    if (!hit || hit[0] === null) { sizesUnknown++; continue }
    await prisma.property.update({
      where: { id: p.id },
      data: { plotSize: hit[0], plotSizeUnit: hit[1] },
    })
    sizesFixed++
  }
  console.log(`  plot sizes restored: ${sizesFixed} | no explicit size: ${sizesUnknown} of ${landSizeRows.length}`)

  // ── 2i. Phase 5b HTML-name cleanup (idempotent, conservative) ──
  // Miss finding (2026-09-25): 15 user rows wear a raw old-site page dump
  // (`<div class="apl-wrap">…`) as companyName — the scraper captured tag
  // soup and a later sync stamped it in. Strip tags; keep the text ONLY if
  // it reads like a real name/company, else NULL it for the queue.
  const stripTags = (s: string): string =>
    s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s{2,}/g, " ").trim()
  const plausibleName = (s: string): boolean => {
    if (!s || s.length > 80) return false
    if (!/[a-zA-Z]{2,}/.test(s)) return false
    if (/https?:|\.jpg|\.png|Cover|apl-|uploads\//i.test(s)) return false
    return true
  }
  const htmlUsers = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, companyName: true, contactPerson: true } })
  let htmlFixed = 0, htmlNulled = 0
  for (const u of htmlUsers) {
    const data: Record<string, string | null> = {}
    for (const field of ["companyName", "contactPerson"] as const) {
      const v = u[field]
      if (typeof v === "string" && v.includes("<") && v.includes(">")) {
        const clean = stripTags(v)
        data[field] = plausibleName(clean) ? clean : null
      }
    }
    if (Object.keys(data).length) {
      await prisma.user.update({ where: { id: u.id }, data })
      if (Object.values(data).every((v) => v === null)) htmlNulled++
      else htmlFixed++
    }
  }
  console.log(`  html names repaired: ${htmlFixed} kept-text | ${htmlNulled} nulled`)

  // ── 3-7. Demo data: ONLY on a fresh (empty) database ────────
  // Production databases already have real users — demo users, demo reps,
  // demo KYC, demo properties and demo services must NEVER be re-created
  // or resurrected on them (soft-deleted rows stay deleted, kycStatus is
  // never re-stamped VERIFIED).
  const isFreshDb = (await prisma.user.count()) === 0 && (await prisma.aplAgent.count()) === 0
  if (!isFreshDb) {
    console.log("\n[3-7/7] Database already has users/reps — skipping demo data (production-safe).")
  } else {
  // ── 3. APL Representatives ─────────────────────────────────
  console.log("\n[3/7] APL Representatives...")
  const rep1 = await prisma.aplAgent.upsert({
    where: { email: "joseph.mutua@apl.co.ke" },
    update: {},
    create: { fullName: "Joseph Mutua", email: "joseph.mutua@apl.co.ke", phone: "+254722100001", agentCode: "APL-REP-001", passwordHash: HASH, mustChangePassword: false, status: "ACTIVE" },
  })
  const rep2 = await prisma.aplAgent.upsert({
    where: { email: "alice.njeri@apl.co.ke" },
    update: {},
    create: { fullName: "Alice Njeri", email: "alice.njeri@apl.co.ke", phone: "+254722100002", agentCode: "APL-REP-002", passwordHash: HASH, mustChangePassword: false, status: "ACTIVE" },
  })
  console.log(`  ${rep1.fullName} (${rep1.agentCode}), ${rep2.fullName} (${rep2.agentCode})`)

  // ── 4. Test users ──────────────────────────────────────────
  console.log("\n[4/7] Test users...")
  const createdUsers: Record<string, string> = {}
  for (const u of USERS) {
    const isFundi = u.userType === "FUNDI"
    const isService = u.userType === "SERVICE_PROVIDER"
    const userTypes = [u.userType]
    if (u.userType === "PROPERTY_OWNER") userTypes.push("AGENT")

    const baseData = {
      phone: u.phone, passwordHash: HASH, firstName: u.firstName, lastName: u.lastName,
      role: isFundi || isService ? "APPLICANT" : "AGENT",
      userTypes, phoneVerified: true, kycStatus: "VERIFIED", accountStatus: "ACTIVE",
      isAgent: !isFundi && !isService,
      companyName: u.companyName, category: u.category, specialties: u.specialties || [],
      approvedAt: new Date(), approvedBy: adminId,
      onboardingComplete: true,
    }

    let user = await prisma.user.findFirst({ where: { email: u.email, deletedAt: null } })
    if (!user) {
      const existing = await prisma.user.findFirst({ where: { email: u.email } })
      if (existing) {
        user = await prisma.user.update({
          where: { id: existing.id },
          data: { ...baseData, deletedAt: null, email: u.email },
        })
      } else {
        user = await prisma.user.create({
          data: { ...baseData, email: u.email },
        })
      }
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { phoneVerified: true, userTypes, kycStatus: "VERIFIED", accountStatus: "ACTIVE" },
      })
    }
    createdUsers[u.email] = user.id

    // Link referrals
    let aplAgentId: string | null = null
    if (u.email === "john.kamau@example.com" || u.email === "mary.wanjiku@example.com") {
      aplAgentId = rep1.id
    } else if (u.email === "peter.ochieng@example.com" || u.email === "grace.akinyi@example.com") {
      aplAgentId = rep2.id
    }
    if (aplAgentId) {
      await prisma.user.update({ where: { id: user.id }, data: { aplAgentId, referredByAgentCode: aplAgentId === rep1.id ? rep1.agentCode : rep2.agentCode } })
    }
  }
  console.log(`  ${USERS.length} users created`)

  // ── 5. KYC documents (verified) ────────────────────────────
  console.log("\n[5/7] KYC documents...")
  const now = new Date()
  for (const u of USERS) {
    const userId = createdUsers[u.email]
    const existingKyc = await prisma.kycDocument.findFirst({ where: { userId, status: "VERIFIED" } })
    if (!existingKyc) {
      await prisma.kycDocument.create({
        data: {
          userId, documentType: "NATIONAL_ID", documentNumber: `${Math.floor(10000000 + Math.random() * 90000000)}`,
          frontImage: img(`kyc-front-${u.firstName.toLowerCase()}`),
          backImage: img(`kyc-back-${u.firstName.toLowerCase()}`),
          bioData: { firstName: u.firstName, lastName: u.lastName, phone: u.phone, email: u.email },
          status: "VERIFIED", verifiedAt: now, verifiedBy: adminId,
        },
      })
    }
  }
  console.log(`  KYC verified for ${USERS.length} users`)

  // ── 6. Property listings ───────────────────────────────────
  console.log("\n[6/7] Property listings...")
  for (const p of PROPERTIES) {
    const userId = createdUsers[p.ownerEmail]
    const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    const images = [img(`${p.imgBase}-1`), img(`${p.imgBase}-2`), img(`${p.imgBase}-3`)]

    const existing = await prisma.property.findFirst({ where: { slug, deletedAt: null } })
    if (!existing) {
      await prisma.property.create({
        data: {
          slug, title: p.title, description: p.desc, price: p.price, currency: "KES",
          pricePeriod: p.pricePeriod as any,
          propertyType: p.type as any, listingPurpose: p.purpose as any,
          status: "AVAILABLE", moderationStatus: "APPROVED", isPublished: true,
          publishedAt: now, reviewedAt: now, reviewedBy: adminId,
          address: p.address, city: p.city, region: p.region, country: "Kenya",
          bedrooms: p.beds, bathrooms: p.baths, area: p.area,
          features: p.features, images,
          agentId: userId, version: 1,
        },
      })
    }
  }
  console.log(`  ${PROPERTIES.length} properties created`)

  // ── 7. Service listings ────────────────────────────────────
  console.log("\n[7/7] Service listings...")
  for (const s of SERVICES) {
    const userId = createdUsers[s.ownerEmail]
    const category = await prisma.serviceCategory.findUnique({ where: { slug: s.categorySlug } })
    if (!category) { console.warn(`  Category ${s.categorySlug} not found — skipping`); continue }

    const existing = await prisma.serviceListing.findFirst({ where: { title: s.title, userId } })
    if (!existing) {
      await prisma.serviceListing.create({
        data: {
          userId, categoryId: category.id, title: s.title, description: s.desc,
          price: s.price, currency: "KES", pricePeriod: s.pricePeriod as any,
          city: s.city, region: s.region, location: s.location,
          images: [img(`${s.imgBase}-1`), img(`${s.imgBase}-2`)],
          status: "ACTIVE", moderationStatus: "APPROVED",
          reviewedAt: now, reviewedBy: adminId,
        },
      })
    }
  }
  console.log(`  ${SERVICES.length} service listings created`)
  }

  console.log("\n=== Seed complete ===")
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
