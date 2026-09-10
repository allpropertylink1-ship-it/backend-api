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

// scripts/resync-reconcile.ts
var import_config = require("dotenv/config");
var import_client = require("@prisma/client");
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

// scripts/lib/seo.ts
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

// scripts/resync-reconcile.ts
var prisma = new import_client.PrismaClient();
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
async function main() {
  console.log("RESYNC-RECONCILE \u2014 rebuild properties to old-site parity (427)");
  const before = await prisma.property.count();
  console.log("properties before rebuild:", before);
  await prisma.property.deleteMany({});
  console.log("properties wiped");
  const users = await prisma.user.findMany({ select: { id: true, phone: true } });
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k));
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } });
  const now = /* @__PURE__ */ new Date();
  const usedSlugs = /* @__PURE__ */ new Set();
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
    const slug = uniqueSlug(`${typeLabel} ${verb} ${titleCasePlace(city)} ${city} ${price ? formatPrice(price, periodFix) : ""}`, usedSlugs);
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
  const allRows = [];
  for (const p of data.properties) allRows.push(...build(p, "property"));
  for (const a of data.airbnbs) allRows.push(...build(a, "airbnb"));
  for (const l of data.land) allRows.push(...build(l, "land"));
  console.log("built rows:", allRows.length);
  const BATCH = 20;
  let inserted = 0;
  for (let i = 0; i < allRows.length; i += BATCH) {
    const res = await prisma.property.createMany({ data: allRows.slice(i, i + BATCH), skipDuplicates: true });
    inserted += res.count;
  }
  const total = await prisma.property.count();
  console.log(`inserted ${inserted} | total properties now: ${total}`);
  console.log("\n=== RESYNC-RECONCILE COMPLETE ===");
  console.log(`props: ${total} (expected 427) | users: ${await prisma.user.count()} | reps: ${await prisma.aplAgent.count()} | svcs: ${await prisma.serviceListing.count()} | kyc: ${await prisma.kycDocument.count()}`);
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error("RESYNC-RECONCILE FAILED:", e);
  process.exit(1);
});
