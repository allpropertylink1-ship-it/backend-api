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

// scripts/migrate-images-to-cpanel.ts
var import_config = require("dotenv/config");
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));
var import_client = require("@prisma/client");
var prisma = new import_client.PrismaClient();
var DATA_FILE = path.resolve(__dirname, "../prisma/fresh-data/fresh-data.json");
var UPLOADS_DIR = path.resolve(__dirname, "../../uploads");
var DRY_RUN = process.argv.includes("--dry-run");
var LIMIT_ARG = process.argv.find((a) => a.startsWith("--limit="));
var LIMIT = LIMIT_ARG ? parseInt(LIMIT_ARG.split("=")[1], 10) : 0;
var slugifyPub = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image";
function absOldUrl(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `https://allpropertylink.com${url}`;
  return `https://allpropertylink.com/${url}`;
}
async function downloadAndSave(oldUrl, type, filename) {
  const abs = absOldUrl(oldUrl);
  if (!abs) return null;
  if (oldUrl.startsWith("/uploads/")) return oldUrl;
  if (oldUrl.includes("res.cloudinary.com")) {
    return null;
  }
  const destDir = path.join(UPLOADS_DIR, type);
  const destPath = path.join(destDir, filename);
  if (DRY_RUN) {
    try {
      const resp = await fetch(abs, { signal: AbortSignal.timeout(1e4), method: "HEAD" });
      if (!resp.ok) {
        console.error(`  HEAD fail ${abs.slice(0, 70)} \uFFFD HTTP ${resp.status}`);
        return null;
      }
      return `/uploads/${type}/${filename}`;
    } catch (e) {
      console.error(`  HEAD fail ${abs.slice(0, 70)} \uFFFD ${e.message?.slice(0, 50)}`);
      return null;
    }
  }
  try {
    const resp = await fetch(abs, { signal: AbortSignal.timeout(3e4) });
    if (!resp.ok) {
      console.error(`  dl fail ${abs.slice(0, 70)} \uFFFD HTTP ${resp.status}`);
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    await fs.promises.mkdir(destDir, { recursive: true });
    await fs.promises.writeFile(destPath, buf);
    return `/uploads/${type}/${filename}`;
  } catch (e) {
    console.error(`  dl fail ${abs.slice(0, 70)} \uFFFD ${e.message?.slice(0, 60)}`);
    return null;
  }
}
async function migrateProperties(propMap) {
  console.log("\n[PROPS] Migrating properties...");
  const props = await prisma.property.findMany({ select: { id: true, slug: true, title: true, images: true } });
  console.log(`  Found ${props.length} properties in DB`);
  let updated = 0, skipped = 0, failed = 0;
  const toProcess = LIMIT ? props.slice(0, LIMIT) : props;
  for (const prop of toProcess) {
    const oldUrls = propMap.get(prop.slug);
    if (!oldUrls || oldUrls.length === 0) {
      skipped++;
      continue;
    }
    const newUrls = [];
    let idx = 1;
    for (const oldUrl of oldUrls) {
      const filename = `${slugifyPub(prop.title)}-${idx++}.jpg`;
      const localUrl = await downloadAndSave(oldUrl, "properties", filename);
      if (localUrl) newUrls.push(localUrl);
      else {
        failed++;
        newUrls.push(oldUrl);
      }
    }
    const currentImgs = prop.images;
    if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
      if (!DRY_RUN) {
        await prisma.property.update({ where: { id: prop.id }, data: { images: newUrls } });
      }
      updated++;
      if (updated % 20 === 0) console.log(`  ${updated} updated...`);
    }
  }
  console.log(`  Props: ${updated} updated, ${skipped} skipped (no mapping), ${failed} dl failed`);
}
async function migrateServices(svcMap) {
  console.log("\n[SERVICES] Migrating services...");
  const svcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, images: true } });
  const allSvcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, images: true } });
  console.log(`  Found ${allSvcs.length} services in DB`);
  let updated = 0, skipped = 0, failed = 0;
  const toProcess = LIMIT ? allSvcs.slice(0, LIMIT) : allSvcs;
  for (const svc of toProcess) {
    const slug = slugifyPub(svc.title);
    const oldUrls = svcMap.get(slug);
    if (!oldUrls || oldUrls.length === 0) {
      skipped++;
      continue;
    }
    const newUrls = [];
    let idx = 1;
    for (const oldUrl of oldUrls) {
      const filename = `${slugifyPub(svc.title)}-${idx++}.jpg`;
      const localUrl = await downloadAndSave(oldUrl, "services", filename);
      if (localUrl) newUrls.push(localUrl);
      else {
        failed++;
        newUrls.push(oldUrl);
      }
    }
    const currentImgs = svc.images || [];
    if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
      if (!DRY_RUN) {
        await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newUrls } });
      }
      updated++;
    }
  }
  console.log(`  Services: ${updated} updated, ${skipped} skipped, ${failed} dl failed`);
}
async function migrateKyc(kycMap) {
  console.log("\n[KYC] Migrating KYC documents...");
  const kycs = await prisma.kycDocument.findMany({ select: { id: true, documentNumber: true, frontImage: true, backImage: true, businessPermit: true } });
  console.log(`  Found ${kycs.length} KYC docs in DB`);
  let updated = 0, skipped = 0, failed = 0;
  const toProcess = LIMIT ? kycs.slice(0, LIMIT) : kycs;
  for (const kyc of toProcess) {
    const src = kycMap.get(kyc.documentNumber);
    if (!src) {
      skipped++;
      continue;
    }
    const updates = {};
    const tasks = [
      { key: "frontImage", oldUrl: src.front, suffix: "front" },
      { key: "backImage", oldUrl: src.back, suffix: "back" },
      { key: "businessPermit", oldUrl: src.permit, suffix: "permit" }
    ];
    let changed = false;
    for (const t of tasks) {
      if (!t.oldUrl) continue;
      const filename = `${kyc.documentNumber}-${t.suffix}.jpg`;
      const localUrl = await downloadAndSave(t.oldUrl, "kyc", filename);
      if (localUrl) {
        if (kyc[t.key] !== localUrl) {
          updates[t.key] = localUrl;
          changed = true;
        }
      } else {
        failed++;
      }
    }
    if (changed) {
      if (!DRY_RUN) {
        await prisma.kycDocument.update({ where: { id: kyc.id }, data: updates });
      }
      updated++;
      if (updated % 30 === 0) console.log(`  ${updated} KYC updated...`);
    }
  }
  console.log(`  KYC: ${updated} updated, ${skipped} skipped, ${failed} dl failed`);
}
async function main() {
  console.log(`=== MIGRATE IMAGES TO CPANEL === ${DRY_RUN ? "(DRY RUN)" : ""} ${LIMIT ? `(LIMIT ${LIMIT})` : ""}`);
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`DATA_FILE missing: ${DATA_FILE}`);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  const propMap = /* @__PURE__ */ new Map();
  for (const p of data.properties || []) {
    if (!p.slug || !p.images) continue;
    const urls = Array.isArray(p.images) ? p.images : String(p.images).split(/\s+/).filter(Boolean);
    if (urls.length) propMap.set(p.slug, urls);
  }
  console.log(`  Prop map: ${propMap.size} entries, ${[...propMap.values()].reduce((s, a) => s + a.length, 0)} URLs`);
  const svcMap = /* @__PURE__ */ new Map();
  for (const s of data.services || []) {
    if (!s.images) continue;
    const urls = Array.isArray(s.images) ? s.images : String(s.images).split(/\s+/).filter(Boolean);
    if (urls.length) {
      const slug = slugifyPub(s.title || "");
      svcMap.set(slug, urls);
      if (s.title) svcMap.set(s.title, urls);
    }
  }
  console.log(`  Service map: ${svcMap.size} entries`);
  const kycMap = /* @__PURE__ */ new Map();
  for (const k of data.kyc || []) {
    if (!k.documentNumber) continue;
    kycMap.set(k.documentNumber, { front: k.frontImage, back: k.backImage || null, permit: k.businessPermit || null });
  }
  console.log(`  KYC map: ${kycMap.size} entries`);
  console.log(`  Uploads dir: ${UPLOADS_DIR}`);
  if (!DRY_RUN) await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
  await migrateProperties(propMap);
  await migrateServices(svcMap);
  await migrateKyc(kycMap);
  const propCount = await prisma.property.count();
  const svcCount = await prisma.serviceListing.count();
  const kycCount = await prisma.kycDocument.count();
  console.log(`
=== DONE === ${DRY_RUN ? "(DRY RUN \uFFFD no changes)" : ""}`);
  console.log(`DB counts: props ${propCount} | svcs ${svcCount} | kyc ${kycCount}`);
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error("MIGRATION FAILED:", e);
  process.exit(1);
});
