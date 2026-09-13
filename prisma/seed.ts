import { PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"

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
  { email: "peter.ochieng@example.com", phone: "+254711100003", firstName: "Peter", lastName: "Ochieng", userType: "FUNDI", companyName: "Ochieng Tech Solutions", category: "Fundi", specialties: ["Plumbing", "Electrical"] },
  { email: "grace.akinyi@example.com", phone: "+254711100004", firstName: "Grace", lastName: "Akinyi", userType: "SERVICE_PROVIDER", companyName: "Akinyi Cleaners Ltd", category: "Service Provider", specialties: ["Cleaning", "Property Management"] },
  { email: "david.mwangi@example.com", phone: "+254711100005", firstName: "David", lastName: "Mwangi", userType: "AGENT", companyName: "Mwangi Properties", category: "Real Estate Agent" },
  { email: "sarah.chebet@example.com", phone: "+254711100006", firstName: "Sarah", lastName: "Chebet", userType: "FUNDI", companyName: "Chebet Crafts", category: "Fundi", specialties: ["Carpentry", "Painting", "Masonry"] },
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
  const fullPerms = {} as Record<string, { read: boolean; write: boolean }>
  for (const s of ["dashboard", "users", "properties", "services", "agents", "claims", "disputes", "kyc", "approvals", "reports", "audit", "settings", "messages", "reviews"]) {
    fullPerms[s] = { read: true, write: true }
  }
  await prisma.admin.upsert({
    where: { email: "admin@allpropertylink.com" },
    update: { fullName: "Admin User", role: "ADMIN", permissions: fullPerms, passwordHash: ADMIN_HASH },
    create: { email: "admin@allpropertylink.com", passwordHash: ADMIN_HASH, fullName: "Admin User", role: "ADMIN", permissions: fullPerms },
  })
  await prisma.admin.upsert({
    where: { email: "allpropertylink1@gmail.com" },
    update: { fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms, passwordHash: ADMIN_HASH },
    create: { email: "allpropertylink1@gmail.com", passwordHash: ADMIN_HASH, fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms },
  })
  const admins = await prisma.admin.findMany({ select: { id: true } })
  const adminId = admins[0]?.id || ""
  console.log(`  2 admins ready (using admin ID: ${adminId.slice(0, 8)}...)`)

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
