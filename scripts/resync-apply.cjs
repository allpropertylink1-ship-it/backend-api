"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// scripts/resync-apply.ts
var import_config = require("dotenv/config");
var import_client = require("@prisma/client");
var import_bcryptjs = __toESM(require("bcryptjs"));
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

// scripts/lib/seo.ts
var OLD_SITE = "https://allpropertylink.com";
var canonPhone = (p) => String(p || "").replace(/\D/g, "").slice(-9);
function stripHtml(raw) {
  return String(raw || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"').replace(/&rsquo;|&lsquo;/gi, "'").replace(/&ndash;|&mdash;/gi, "-").replace(/\s{2,}/g, " ").trim();
}
function normalizeTitle(raw) {
  let t = stripHtml(raw);
  t = t.replace(/\bi(?=\s+(?:bd|bed|bedroom|bedsitter)\b)/gi, "1");
  t = t.replace(/\bbd(?:room)?\b/gi, "Bedroom");
  t = t.replace(/\bbr\b/gi, "Bedroom");
  t = t.replace(/\bair bnb\b/gi, "Airbnb");
  t = t.replace(/\s{2,}/g, " ").trim();
  return t;
}
function titleCasePlace(s) {
  return String(s || "").split(/\s+/).filter(Boolean).map((w) => {
    const isAcronym = w.length <= 4 && w === w.toUpperCase() && /^[A-Za-z]+$/.test(w);
    const hasMixed = w !== w.toUpperCase() && w !== w.toLowerCase();
    if (isAcronym || hasMixed) return w;
    const lower = w.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}
var LAND_PAT = /\b(?:land|plot|acre|acres|ha\b|hectares?|plots?)\b|(?:[0-9]{1,3}\s*[*x×]\s*[0-9]{1,3})/i;
var COMMERCIAL_PAT = /\b(?:office|shop|retail|store|commercial|warehouse|restaurant)\b/i;
var HOUSE_PAT = /\b(?:bedsitter|bedroom|maisonette|bungalow|villa|house|mansion|townhouse|duplex)\b/i;
var APARTMENT_PAT = /\b(?:apartment|flat|studio|single room|unit)\b/i;
function inferPropertyType(title, current) {
  const t = String(title || "");
  if (COMMERCIAL_PAT.test(t)) return "COMMERCIAL";
  if (LAND_PAT.test(t)) return "LAND";
  if (HOUSE_PAT.test(t)) return "HOUSE";
  if (APARTMENT_PAT.test(t)) return "APARTMENT";
  return current || "HOUSE";
}
function slugify(s) {
  return s.toLowerCase().replace(/&/g, " and ").replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || "listing";
}
function uniqueSlug(base, used) {
  let slug = slugify(base);
  let n = 2;
  while (used.has(slug)) slug = `${slugify(base)}-${n++}`;
  used.add(slug);
  return slug;
}
var PERIOD_LABEL = {
  TOTAL: "",
  PER_MONTH: "/month",
  PER_NIGHT: "/night",
  PER_DAY: "/day",
  PER_WEEK: "/week",
  PER_YEAR: "/year"
};
function formatPrice(price, period, currency = "KES") {
  const n = Number(price);
  if (!n || Number.isNaN(n)) return "";
  return `${currency} ${n.toLocaleString("en-KE")}${PERIOD_LABEL[period || "TOTAL"] || ""}`;
}
var TYPE_LABEL = {
  HOUSE: "House",
  APARTMENT: "Apartment",
  LAND: "Land",
  COMMERCIAL: "Commercial"
};
var PURPOSE_VERB = {
  FOR_SALE: "for Sale",
  FOR_RENT_LONG_TERM: "to Let",
  FOR_RENT_SHORT_TERM: "Short-Term Rental"
};
function parsePriceText(raw) {
  const m = String(raw || "").match(/(?:KES|KSh|Kshs?|KSH)\s*([\d,]+(?:\.\d+)?)\s*(\/?(?:month|mo|night|day|week|year|per month|per night|per day))?/i);
  if (!m) return { price: null, period: "TOTAL" };
  const price = parseFloat(m[1].replace(/,/g, ""));
  const p = (m[2] || "").toLowerCase().replace(/\//, "");
  const period = p.includes("night") ? "PER_NIGHT" : p.includes("week") ? "PER_WEEK" : p.includes("year") ? "PER_YEAR" : p.includes("day") ? "PER_DAY" : p.includes("month") || p.includes("mo") ? "PER_MONTH" : "TOTAL";
  return { price, period };
}
function absOldUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//.test(url)) return url;
  if (url.startsWith("//")) return `https:${url}`;
  return `${OLD_SITE}${url.startsWith("/") ? "" : "/"}${url}`;
}

// scripts/resync-apply.ts
var prisma = new import_client.PrismaClient();
var HASH = import_bcryptjs.default.hashSync("Migrate@123", 12);
var DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json");
if (!fs.existsSync(DATA_FILE)) {
  console.error("DATA_FILE missing:", DATA_FILE);
  process.exit(1);
}
var data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
var CATEGORY_TYPE_MAP = {
  apartment: "APARTMENT",
  flat: "APARTMENT",
  studio: "APARTMENT",
  bedsitter: "APARTMENT",
  house: "HOUSE",
  villa: "HOUSE",
  mansion: "HOUSE",
  townhouse: "HOUSE",
  duplex: "HOUSE",
  land: "LAND",
  plot: "LAND",
  commercial: "COMMERCIAL",
  office: "COMMERCIAL",
  shop: "COMMERCIAL",
  retail: "COMMERCIAL",
  warehouse: "COMMERCIAL"
};
var USER_TYPE_MAP = {
  agent: { role: "AGENT", userTypes: ["AGENT"] },
  fundi: { role: "APPLICANT", userTypes: ["FUNDI"] },
  provider: { role: "APPLICANT", userTypes: ["SERVICE_PROVIDER"] },
  propertyowner: { role: "APPLICANT", userTypes: ["PROPERTY_OWNER"] },
  admin: { role: "APPLICANT", userTypes: ["AGENT"] }
};
var CATEGORY_SLUG = {
  plumbing: "plumbing",
  electrical: "electrical",
  carpentry: "carpentry",
  painting: "painting",
  masonry: "masonry",
  cleaning: "cleaning",
  security: "security",
  "property-management": "property-management",
  landscaping: "landscaping"
};
var catFromText = (t) => {
  const s = String(t || "").toLowerCase();
  if (s.includes("plumb")) return "plumbing";
  if (s.includes("electr")) return "electrical";
  if (s.includes("carpent") || s.includes("furniture") || s.includes("wood") || s.includes("cabinet")) return "carpentry";
  if (s.includes("paint") || s.includes("decorat") || s.includes("wallpaper")) return "painting";
  if (s.includes("mason") || s.includes("tile") || s.includes("brick")) return "masonry";
  if (s.includes("clean") || s.includes("laundry") || s.includes("wash")) return "cleaning";
  if (s.includes("secur") || s.includes("guard")) return "security";
  if (s.includes("property") || s.includes("manage") || s.includes("landlord")) return "property-management";
  if (s.includes("landscap") || s.includes("garden") || s.includes("lawn")) return "landscaping";
  return "general";
};
async function ensureCats() {
  const cats = [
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
    ["General Fundi", "general-fundi", "Other fundi services", "FUNDI"]
  ];
  for (const c of cats) {
    await prisma.serviceCategory.upsert({ where: { slug: c[1] }, update: {}, create: { name: c[0], slug: c[1], description: c[2], type: c[3] } });
  }
}
async function mergeReps() {
  console.log("\n[1] Upserting reps\u2026");
  for (const r of data.reps) {
    await prisma.aplAgent.upsert({
      where: { email: r.email },
      update: { fullName: r.fullName, phone: r.phone, agentCode: r.agentCode },
      create: { fullName: r.fullName, email: r.email, phone: r.phone, agentCode: r.agentCode, passwordHash: HASH, mustChangePassword: true, status: "ACTIVE" }
    });
  }
  const n = await prisma.aplAgent.count();
  console.log("  reps ready:", n);
}
async function mergeUsers() {
  console.log("\n[2] Merging users\u2026");
  const reps = await prisma.aplAgent.findMany();
  const repByPhone = new Map(reps.map((a) => [canonPhone(a.phone), a]));
  const repByName = /* @__PURE__ */ new Map();
  for (const a of reps) repByName.set(a.fullName.toLowerCase(), a);
  const gitonga = reps.find((a) => a.fullName === "Gitonga Wathanga");
  const existing = await prisma.user.findMany({ select: { id: true, email: true, phone: true, deletedAt: true, firstName: true, lastName: true, aplAgentId: true, referredByAgentCode: true, accountStatus: true } });
  const idByPhone = /* @__PURE__ */ new Map();
  const idByEmail = /* @__PURE__ */ new Map();
  const recById = /* @__PURE__ */ new Map();
  for (const u of existing) {
    if (u.phone) idByPhone.set(canonPhone(u.phone), u.id);
    if (u.email) idByEmail.set(u.email.toLowerCase(), u.id);
    recById.set(u.id, u);
  }
  const usedEmails = new Set(existing.map((u) => u.email ? u.email.toLowerCase() : "").filter(Boolean));
  const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  let created = 0, updated = 0, skipped = 0, unDeleted = 0;
  for (const u of data.users) {
    const phoneKey = canonPhone(u.phone);
    let recId = phoneKey ? idByPhone.get(phoneKey) : void 0;
    const directEmail = validEmail(String(u.email || "").trim()) ? String(u.email).trim().toLowerCase() : "";
    if (!recId && directEmail) recId = idByEmail.get(directEmail);
    let rep = null;
    if (u.aplRepPhone && repByPhone.has(canonPhone(u.aplRepPhone))) rep = repByPhone.get(canonPhone(u.aplRepPhone));
    else if (u.aplRepName) rep = repByName.get(String(u.aplRepName).toLowerCase().trim()) || null;
    const repId = rep?.id || gitonga?.id || null;
    const repCode = rep?.agentCode || gitonga?.agentCode || null;
    const parts = String(u.displayName || "").trim().split(/\s+/);
    const firstName = parts[0] || "Unknown";
    const lastName = parts.slice(1).join(" ") || "User";
    const oldRole = String(u.role || "agent").toLowerCase();
    const map = USER_TYPE_MAP[oldRole] || { role: "APPLICANT", userTypes: ["AGENT"] };
    const status = String(u.status || "pending").toLowerCase();
    const accountStatus = status === "approved" ? "ACTIVE" : status === "rejected" ? "REJECTED" : "PENDING_APPROVAL";
    const kycStatus = status === "approved" ? "VERIFIED" : "NONE";
    const joinedAt = u.joinedAt ? /* @__PURE__ */ new Date(String(u.joinedAt).replace(" ", "T") + "Z") : /* @__PURE__ */ new Date();
    let email;
    if (directEmail) email = directEmail;
    else {
      let cand = `migrated_${u.id}@allpropertylink.com`;
      let n = 1;
      while (usedEmails.has(cand)) cand = `migrated_${u.id}_${n++}@allpropertylink.com`;
      email = cand;
    }
    usedEmails.add(email);
    if (recId) {
      const rec = recById.get(recId);
      const upd = {};
      if (rec?.deletedAt) {
        upd.deletedAt = null;
        unDeleted++;
      }
      if (u.phone && !rec.phone) upd.phone = u.phone;
      if (rec?.firstName === "Listing" || rec?.firstName === "Unknown") {
        upd.firstName = firstName;
        upd.lastName = lastName;
      }
      if (!rec?.aplAgentId) {
        upd.aplAgentId = repId;
        upd.referredByAgentCode = repCode;
      }
      if (rec?.accountStatus !== "ACTIVE" && accountStatus === "ACTIVE") {
        upd.accountStatus = accountStatus;
        upd.kycStatus = kycStatus;
        upd.approvedAt = rec.approvedAt || joinedAt;
      }
      if (rec?.email && rec.email.startsWith("migrated_") && directEmail) upd.email = directEmail;
      if (Object.keys(upd).length) {
        await prisma.user.update({ where: { id: recId }, data: upd });
        updated++;
      } else skipped++;
    } else {
      const rec = await prisma.user.findUnique({ where: { email } });
      if (rec) {
        if (rec.deletedAt) {
          await prisma.user.update({ where: { id: rec.id }, data: { deletedAt: null } });
          unDeleted++;
        }
        updated++;
        continue;
      }
      try {
        await prisma.user.create({
          data: {
            email,
            passwordHash: HASH,
            firstName,
            lastName,
            role: map.role,
            phone: u.phone || null,
            phoneVerified: !!u.phone,
            userTypes: map.userTypes,
            location: u.location && u.location !== "\u2014" ? u.location : null,
            estateSubLocation: u.estate && u.estate !== "\u2014" ? u.estate : null,
            specialties: u.specialty ? String(u.specialty).split(",").map((s) => s.trim()).filter(Boolean) : [],
            website: u.website && u.website !== "\u2014" ? u.website : null,
            companyName: u.businessName || null,
            accountStatus,
            kycStatus,
            approvedAt: accountStatus === "ACTIVE" ? joinedAt : null,
            onboardingComplete: true,
            createdAt: joinedAt,
            aplAgentId: repId,
            referredByAgentCode: repCode
          }
        });
        created++;
      } catch (e) {
        console.log("  create fail", email, (e.message || "").slice(0, 60));
      }
    }
  }
  console.log(`  created ${created} | updated ${updated} | un-deleted ${unDeleted} | unchanged ${skipped}`);
  const total = await prisma.user.count();
  console.log("  total users now:", total);
}
async function mergeProperties() {
  console.log("\n[3] Merging properties (props + airbnbs + land)\u2026");
  const users = await prisma.user.findMany({ select: { id: true, phone: true } });
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k));
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } });
  const existingSlugs = new Set((await prisma.property.findMany({ select: { slug: true } })).map((p) => p.slug));
  const now = /* @__PURE__ */ new Date();
  const build = (p, src) => {
    const rows = [];
    const card = p.card || p;
    const detail = p.detail;
    const title = normalizeTitle(detail?.title || card.title || "");
    if (!title) return rows;
    const type = CATEGORY_TYPE_MAP[String(detail?.category || "").toLowerCase()] || inferPropertyType(title);
    let purpose = "FOR_SALE", period = "TOTAL";
    if (src === "airbnb") {
      purpose = "FOR_RENT_SHORT_TERM";
      period = "PER_NIGHT";
    } else if (String(detail?.type || "").toLowerCase().includes("rent")) {
      purpose = "FOR_RENT_LONG_TERM";
      period = "PER_MONTH";
    }
    let price = detail?.price ?? null;
    if (price === null) {
      const pt = parsePriceText(String(detail?.priceText || card.priceText || ""));
      price = pt.price;
      if (pt.period !== "TOTAL") period = pt.period;
    }
    const periodFix = period === "PER_MONTH" && purpose === "FOR_SALE" ? "TOTAL" : period;
    const city = stripHtml(detail?.locationText || card.location || card.town || "Nairobi").split(/[•·|]/)[0] || "Nairobi";
    const region = city.split(",")[0];
    const typeLabel = TYPE_LABEL[type] || "Property";
    const verb = PURPOSE_VERB[purpose] || "";
    const seoTitle = [typeLabel, verb, city ? `in ${titleCasePlace(city)}, ${city}` : "", price ? `\u2014 ${formatPrice(price, periodFix)}` : ""].filter(Boolean).join(" ");
    const rawDesc = stripHtml(detail?.description || "").replace(/[\r\n]+/g, " ");
    const description = rawDesc || `${seoTitle}. Contact the lister for details.`;
    const slug = uniqueSlug(`${typeLabel} ${verb} ${titleCasePlace(city)} ${city} ${price ? formatPrice(price, periodFix) : ""}`, existingSlugs);
    const images = (detail?.images && detail.images.length ? detail.images : card.image ? [card.image] : []).map((i) => String(i));
    rows.push({
      slug,
      title: seoTitle,
      description,
      price: price ? new import_client.Prisma.Decimal(price) : null,
      currency: "KES",
      pricePeriod: periodFix,
      propertyType: type,
      listingPurpose: purpose,
      status: "AVAILABLE",
      moderationStatus: "APPROVED",
      reviewedAt: now,
      reviewedBy: admin?.id || null,
      isPublished: true,
      publishedAt: now,
      address: [card.town, city].filter(Boolean).join(", ") || "Kenya",
      city: titleCasePlace(city),
      region: titleCasePlace(region),
      country: "Kenya",
      bedrooms: parseInt(String(card.beds || detail?.beds || "0")) || null,
      images,
      version: 1,
      agentId: detail?.agent?.phone ? idByPhone.get(canonPhone(detail.agent.phone)) || null : null
    });
    return rows;
  };
  let inserted = 0;
  const allRows = [];
  for (const p of data.properties) allRows.push(...build(p, "property"));
  for (const a of data.airbnbs) allRows.push(...build(a, "airbnb"));
  for (const l of data.land) allRows.push(...build(l, "land"));
  const BATCH = 20;
  for (let i = 0; i < allRows.length; i += BATCH) {
    const res = await prisma.property.createMany({ data: allRows.slice(i, i + BATCH), skipDuplicates: true });
    inserted += res.count;
  }
  const total = await prisma.property.count();
  console.log(`  built ${allRows.length} rows | inserted ${inserted} | total props now: ${total}`);
}
async function mergeFundisAndServices() {
  console.log("\n[4] Merging fundis + services as service listings\u2026");
  const users = await prisma.user.findMany({ select: { id: true, phone: true, email: true } });
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k));
  const cats = await prisma.serviceCategory.findMany();
  const catBySlug = new Map(cats.map((c) => [c.slug, c.id]));
  const existing = await prisma.serviceListing.findMany({ select: { userId: true, title: true } });
  const existKey = new Set(existing.map((s) => `${s.userId}::${s.title}`));
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } });
  const now = /* @__PURE__ */ new Date();
  let inserted = 0;
  const add = (ownerPhone, ownerEmail, name, category, location) => {
    const uid = ownerPhone ? idByPhone.get(canonPhone(ownerPhone)) : null;
    if (!uid) return;
    const catSlug = CATEGORY_SLUG[catFromText(category)] || "general";
    const catId = catBySlug.get(catSlug) || catBySlug.get("general");
    const city = titleCasePlace(String(location || "Kenya").split(" \u2022 ")[0].split(",")[0]);
    const title = `${name} \u2014 ${category} in ${city || "Kenya"}`;
    if (existKey.has(`${uid}::${title}`)) return;
    const description = `${name} offers ${category.toLowerCase()} services in ${city || "Kenya"}.`;
    return prisma.serviceListing.create({
      data: { userId: uid, categoryId: catId, title, description, price: null, currency: "KES", pricePeriod: "TOTAL", location: city, city, region: city, images: [], status: "ACTIVE", moderationStatus: "APPROVED", reviewedAt: now, reviewedBy: admin?.id || null }
    });
  };
  for (const f of data.fundis) {
    try {
      await add(f.phone, f.email, f.name, f.specialty || "General Fundi", "Kenya");
      inserted++;
    } catch (e) {
    }
  }
  const svcUsers = await prisma.user.findMany({ where: { userTypes: { has: "SERVICE_PROVIDER" } }, select: { id: true, phone: true, companyName: true, category: true, specialties: true } });
  const svcIdByPhone = new Map(svcUsers.map((u) => [u.phone ? canonPhone(u.phone) : "", u]).filter(([k]) => k));
  for (const s of data.services) {
    continue;
  }
  const total = await prisma.serviceListing.count();
  console.log(`  inserted ${inserted} fundi listings | total services now: ${total}`);
}
async function mergeKyc() {
  console.log("\n[5] Merging KYC documents\u2026");
  const users = await prisma.user.findMany({ select: { id: true, phone: true, email: true } });
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k));
  const idByEmail = new Map(users.map((u) => [u.email ? u.email.toLowerCase() : "", u.id]).filter(([k]) => k));
  const existing = new Set((await prisma.kycDocument.findMany({ select: { userId: true, documentNumber: true } })).map((k) => `${k.userId}::${k.documentNumber}`));
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } });
  let inserted = 0;
  for (const u of data.users) {
    if (!u.documents || !u.documents.length) continue;
    let uid = u.phone ? idByPhone.get(canonPhone(u.phone)) : void 0;
    if (!uid && u.email) uid = idByEmail.get(String(u.email).toLowerCase());
    if (!uid) continue;
    const front = u.documents.find((d) => /front/i.test(d.type));
    const back = u.documents.find((d) => /back/i.test(d.type));
    const passport = u.documents.find((d) => /passport/i.test(d.type));
    if (!front && !back && !passport) continue;
    const docNum = `OLD-${u.id}`;
    const key = `${uid}::${docNum}`;
    if (existing.has(key)) continue;
    const verified = String(u.status || "").toLowerCase() === "approved";
    try {
      await prisma.kycDocument.create({
        data: {
          userId: uid,
          documentType: "NATIONAL_ID",
          documentNumber: docNum,
          frontImage: absOldUrl((front || passport || back).url),
          backImage: back ? absOldUrl(back.url) : null,
          businessPermit: passport && passport !== front ? absOldUrl(passport.url) : null,
          status: verified ? "VERIFIED" : "PENDING",
          verifiedAt: verified ? /* @__PURE__ */ new Date() : null,
          verifiedBy: verified ? admin?.id || null : null,
          bioData: { migratedId: u.id }
        }
      });
      inserted++;
    } catch (e) {
    }
  }
  const total = await prisma.kycDocument.count();
  console.log(`  inserted ${inserted} KYC | total KYC now: ${total}`);
}
async function main() {
  console.log("RESYNC-APPLY \u2014 incremental merge (no wipe)");
  console.log("source:", data.source);
  await ensureCats();
  await mergeReps();
  await mergeUsers();
  await mergeProperties();
  await mergeFundisAndServices();
  await mergeKyc();
  console.log("\n=== RESYNC-APPLY COMPLETE ===");
  console.log(`users: ${await prisma.user.count()} | reps: ${await prisma.aplAgent.count()} | props: ${await prisma.property.count()} | svcs: ${await prisma.serviceListing.count()} | kyc: ${await prisma.kycDocument.count()}`);
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error("RESYNC-APPLY FAILED:", e);
  process.exit(1);
});
