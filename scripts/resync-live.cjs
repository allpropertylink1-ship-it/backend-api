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

// scripts/resync-live.ts
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

// scripts/lib/seo.ts
var OLD_SITE = "https://allpropertylink.com";
function stripHtml(raw) {
  return String(raw || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"').replace(/&rsquo;|&lsquo;/gi, "'").replace(/&ndash;|&mdash;/gi, "-").replace(/\s{2,}/g, " ").trim();
}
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

// scripts/resync-live.ts
var BASE = "https://allpropertylink.com";
var ADMIN_IDENTIFIER = process.env.OLD_ADMIN_IDENTIFIER || "admin@example.com";
var ADMIN_PASSWORD = process.env.OLD_ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) throw new Error("OLD_ADMIN_PASSWORD env required");
var OUT = path.resolve(__dirname, "../prisma/resync-data");
var SID = "";
async function login() {
  const r = await fetch(BASE + "/auth/login_handler.php", {
    method: "POST",
    redirect: "manual",
    headers: { "User-Agent": "Mozilla/5.0", "Content-Type": "application/x-www-form-urlencoded" },
    body: `identifier=${encodeURIComponent(ADMIN_IDENTIFIER)}&password=${encodeURIComponent(ADMIN_PASSWORD)}&ret=`
  });
  const sc = r.headers.get("set-cookie") || "";
  const m = sc.match(/APLSESSID=([^;]+)/);
  if (!m) throw new Error("login failed \u2014 no APLSESSID");
  if (r.status !== 302) throw new Error("login failed \u2014 status " + r.status);
  return m[1];
}
async function get(path2, retries = 4, backoff = 900) {
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(BASE + path2, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36", Cookie: "APLSESSID=" + SID },
        signal: AbortSignal.timeout(45e3)
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.text();
    } catch (e) {
      last = e;
      if (i < retries - 1) await new Promise((s) => setTimeout(s, backoff * (i + 1)));
    }
  }
  throw last;
}
async function getPublic(path2, retries = 3, backoff = 700) {
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(BASE + path2, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36" },
        signal: AbortSignal.timeout(3e4)
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.text();
    } catch (e) {
      last = e;
      if (i < retries - 1) await new Promise((s) => setTimeout(s, backoff * (i + 1)));
    }
  }
  throw last;
}
async function mapLimit(items, conc, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx]);
      } catch (e) {
        out[idx] = void 0;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(conc, items.length || 1) }, () => worker()));
  return out;
}
var REPS = [
  { fullName: "Sophia Kawira", phone: "+254720611032", email: "muriukisophia@gmail.com", agentCode: "APL-SOP-008-08/26" },
  { fullName: "Loise Kimaru", phone: "+254743522155", email: "loisekimaru57@gmail.com", agentCode: "APL-LOI-005-08/26" },
  { fullName: "Florentina Nyakara", phone: "+254715469172", email: "florentinanyakara@gmail.com", agentCode: "APL-FLO-003-08/26" },
  { fullName: "Winfred Nzomo", phone: "+254719374164", email: "winnynzomo20@gmail.com", agentCode: "APL-WIN-010-08/26" },
  { fullName: "Gitonga Wathanga", phone: "+254736682428", email: "wamuchau@gmail.com", agentCode: "APL-GIT-001-08/26" },
  { fullName: "Lucy Wamaitha", phone: "+254712713887", email: "mubealucy1735@gmail.com", agentCode: "APL-LUC-006-08/26" },
  { fullName: "Margaret Njoki", phone: "+254798813982", email: "margaret.njoki@apl.co.ke", agentCode: "APL-MAR-007-08/26" },
  { fullName: "Tabitha Mwalukumbi", phone: "+254722214388", email: "tabitha.mwalukumbi@apl.co.ke", agentCode: "APL-TAB-009-08/26" },
  { fullName: "Faith Ng'endo", phone: "+254114266003", email: "faithngendo00@gmail.com", agentCode: "APL-FAI-002-08/26" },
  { fullName: "Leah Wangui", phone: "+254703315660", email: "leahwangui60@gmail.com", agentCode: "APL-LEA-004-08/26" },
  { fullName: "Faith Mwangi", phone: "+254769688033", email: "wangechifaithofficial@gmail.com", agentCode: "APL-FAI-012-09/26" }
];
function parseUserCard(block) {
  const idM = block.match(/<div class="name">([\s\S]*?)<span class="sub">#(\d+)<\/span>/);
  if (!idM) return null;
  const id = parseInt(idM[2]);
  const displayName = stripHtml(idM[1]).replace(/\s{2,}/g, " ").trim();
  const biz = block.match(/<div class="sub clip">([\s\S]*?)<\/div>/);
  const badges = [...block.matchAll(/<span class="tag[^"]*">([^<]+)<\/span>/g)].map((m) => m[1].trim().toLowerCase());
  const role = badges[0] || "";
  const status = badges[1] || "";
  const rows = {};
  for (const rm of block.matchAll(/<div class="row">\s*<div class="label">([\s\S]*?)<\/div>\s*<div class="val[^"]*">([\s\S]*?)<\/div>/gi)) {
    const label = stripHtml(rm[1]).trim();
    const val = stripHtml(rm[2]).replace(/&amp;/g, "&").trim();
    if (label) rows[label.toLowerCase()] = val;
  }
  const docs = [...block.matchAll(/<a class="doc-tile"[^>]*href="([^"]+)"[^>]*title="([^"]*)"/g)].map((m) => ({ type: m[2].toLowerCase().replace(/ /g, "_"), url: m[1] }));
  return {
    id,
    displayName,
    businessName: biz ? stripHtml(biz[1]).trim() : "",
    role,
    status,
    phone: rows["phone"] || "",
    email: rows["email"] && rows["email"] !== "\u2014" ? rows["email"] : "",
    website: rows["website"] && rows["website"] !== "\u2014" ? rows["website"] : "",
    location: rows["location"] || "",
    estate: rows["estate"] || "",
    specialty: rows["specialty"] || "",
    referee: rows["referee"] || "",
    aplRepName: rows["apl rep. name"] || rows["apl rep name"] || "",
    aplRepPhone: rows["apl rep. phone no."] || rows["apl rep phone no."] || "",
    joinedAt: rows["joined"] || "",
    documents: docs
  };
}
async function scrapeUsers() {
  const all = [];
  const seen = /* @__PURE__ */ new Set();
  for (let page = 1; page <= 100; page++) {
    const html = await get(`/dashboard/admin/users.php?page=${page}&q=&role=`);
    let count = 0;
    let idx = 0;
    while (true) {
      const start = html.indexOf('class="card"', idx);
      if (start === -1) break;
      const cardStart = html.lastIndexOf('<div class="card"', start);
      if (cardStart === -1) break;
      const cardEnd = html.indexOf("<!-- END CARD -->", cardStart);
      if (cardEnd === -1) break;
      const block = html.slice(cardStart, cardEnd);
      const u = parseUserCard(block);
      if (u) {
        if (!seen.has(u.id)) {
          seen.add(u.id);
          all.push(u);
          count++;
        }
      }
      idx = cardEnd + 20;
    }
    console.log(`  users page ${page}: +${count} (total ${all.length})`);
    if (count === 0) break;
  }
  return all;
}
async function propTableIds() {
  const html = await get("/dashboard/admin/properties.php");
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
  const rows = [];
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (tds.length < 5) continue;
    const id = parseInt(stripHtml(tds[0])) || 0;
    if (!id) continue;
    const imgM = tds[4].match(/src="([^"]+)"/);
    rows.push({ id, title: stripHtml(tds[1]), town: stripHtml(tds[2]), type: stripHtml(tds[3]).toLowerCase(), image: imgM ? absOldUrl(imgM[1]) : "" });
  }
  return rows;
}
async function propDetail(id) {
  const html = await getPublic(`/property.php?id=${id}`);
  const title = stripHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  if (!title) return null;
  const priceText = stripHtml(html.match(/>Price<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "");
  const { price, period } = parsePriceText(priceText);
  const type = stripHtml(html.match(/>Type<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "");
  const category = stripHtml(html.match(/>Category<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "");
  const locationText = stripHtml(html.match(/>Location<\/div>\s*<div class="font-medium">([\s\S]*?)<\/div>/i)?.[1] || "");
  const descM = html.match(/<h3[^>]*>Description<\/h3>\s*<div[^>]*>([\s\S]*?)<\/div>/i);
  const description = descM ? stripHtml(descM[1]) : "";
  let images = [...html.matchAll(/apl-thumb[^>]*data-img="([^"]+)/g)].map((m) => absOldUrl(m[1]));
  if (!images.length) {
    const cover = html.match(/<img src="([^"]+)"[^>]*class="w-full/);
    if (cover) images = [absOldUrl(cover[1])];
  }
  const agent = {
    company: stripHtml(html.match(/Listing Agent<\/div>\s*<div class="font-semibold">\s*([\s\S]*?)\s*<\/div>/i)?.[1] || ""),
    phone: (html.match(/Phone number[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || "",
    email: (html.match(/Email Address[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || "",
    contactPerson: (html.match(/Contact Person[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || ""
  };
  return { id, title, price, period, type, category, locationText, description, images, agent };
}
async function airbnbRows() {
  const html = await get("/dashboard/admin/airbnbs.php?per_page=100");
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
  const rows = [];
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim());
    const id = parseInt(stripHtml(tr[1].match(/name="ids\[\]" value="(\d+)"/)?.[1] || "")) || parseInt(tds[1]);
    if (!id) continue;
    const imgM = tr[1].match(/<img[^>]+src="([^"]+)"/);
    rows.push({ id, image: imgM ? absOldUrl(imgM[1]) : "", title: tds[3] || "", location: tds[4] || "", beds: tds[5] || "", price: tds[6] || "", agent: tds[7] || "", createdAt: tds[8] || "" });
  }
  return rows;
}
async function landRows() {
  const html = await get("/dashboard/admin/land.php?per_page=100");
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
  const rows = [];
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim());
    const id = parseInt(stripHtml(tr[1].match(/name="ids\[\]" value="(\d+)"/)?.[1] || "")) || parseInt(tds[1]);
    if (!id) continue;
    const imgM = tr[1].match(/<img[^>]+src="([^"]+)"/);
    rows.push({ id, image: imgM ? absOldUrl(imgM[1]) : "", title: tds[3] || "", location: tds[4] || "", unit: tds[5] || "", price: tds[6] || "", agent: tds[7] || "", status: tds[8] || "", createdAt: tds[9] || "" });
  }
  return rows;
}
async function fundiRows() {
  const html = await get("/dashboard/admin/fundis.php?per_page=100");
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
  const rows = [];
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim());
    const id = parseInt(tds[0]) || 0;
    if (!id) continue;
    rows.push({ id, name: tds[4] || "", specialty: tds[5] || "", phone: tds[6] || "", email: tds[7] || "", createdAt: tds[8] || "" });
  }
  return rows;
}
async function serviceRows() {
  const html = await get("/dashboard/admin/services.php?per_page=100");
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
  const ids = [...tbody.matchAll(/<td>(\d+)<\/td>/g)].map((m) => parseInt(m[1]));
  const out = [...new Set(ids)].map((id) => ({ id }));
  return out;
}
async function main() {
  console.log("Logging into old admin\u2026");
  SID = await login();
  console.log("  SID", SID.slice(0, 8) + "\u2026");
  console.log("\nScraping users\u2026");
  const users = await scrapeUsers();
  console.log("  users total:", users.length);
  console.log("\nScraping property IDs from admin\u2026");
  const propRows = await propTableIds();
  console.log("  properties in admin:", propRows.length);
  console.log("Enriching property details (public pages)\u2026");
  const details = await mapLimit(propRows, 8, async (p) => ({ id: p.id, d: await propDetail(p.id) }));
  const detailById = new Map(details.filter((x) => x.d).map((x) => [x.id, x.d]));
  console.log("\nScraping airbnbs\u2026");
  const airbnbs = await airbnbRows();
  console.log("  airbnbs:", airbnbs.length);
  console.log("\nScraping land\u2026");
  const land = await landRows();
  console.log("  land:", land.length);
  console.log("\nScraping fundis\u2026");
  const fundis = await fundiRows();
  console.log("  fundis:", fundis.length);
  console.log("\nScraping service ids\u2026");
  const services = await serviceRows();
  console.log("  services:", services.length);
  const bundle = {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    source: "live-admin-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    reps: REPS,
    users,
    properties: propRows.map((p) => ({ ...p, detail: detailById.get(p.id) || null })),
    airbnbs,
    land,
    fundis,
    services
  };
  fs.mkdirSync(OUT, { recursive: true });
  const outPath = path.join(OUT, "resync-data.json");
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2));
  console.log("\nWrote", outPath, "(" + (fs.statSync(outPath).size / 1024 / 1024).toFixed(2) + " MB)");
  console.log("SUMMARY: users", users.length, "| props", propRows.length, "| airbnbs", airbnbs.length, "| land", land.length, "| fundis", fundis.length, "| services", services.length);
}
main().catch((e) => {
  console.error("RESYNC-LIVE FAILED:", e);
  process.exit(1);
});
