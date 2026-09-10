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

// scripts/migrate-images-server.ts
var import_config = require("dotenv/config");
var import_client = require("@prisma/client");
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

// scripts/lib/seo.ts
var OLD_SITE = "https://allpropertylink.com";
function absOldUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//.test(url)) return url;
  if (url.startsWith("//")) return `https:${url}`;
  return `${OLD_SITE}${url.startsWith("/") ? "" : "/"}${url}`;
}

// scripts/migrate-images-server.ts
var prisma = new import_client.PrismaClient();
var UPLOADS_BASE = "/home/uurpnicr/public_html/api.allpropertylink.co.ke/uploads";
var PROPERTIES_UPLOAD_DIR = path.join(UPLOADS_BASE, "properties");
function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
var slugifyPub = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image";
function getExtFromMime(mime) {
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  if (mime.includes("png")) return ".png";
  if (mime.includes("webp")) return ".webp";
  if (mime.includes("gif")) return ".gif";
  return ".jpg";
}
async function main() {
  console.log("=== LOCAL IMAGE MIGRATION (cPanel uploads) ===");
  ensureDir(PROPERTIES_UPLOAD_DIR);
  const props = await prisma.property.findMany({ select: { id: true, title: true, slug: true, images: true } });
  console.log(`Properties to check: ${props.length}`);
  let migrated = 0, skipped = 0, failed = 0;
  for (const p of props) {
    const imgs = Array.isArray(p.images) ? p.images : typeof p.images === "string" ? JSON.parse(p.images) : [];
    if (!imgs.length) {
      skipped++;
      continue;
    }
    const newImgs = [];
    for (let i = 0; i < imgs.length; i++) {
      const url = imgs[i];
      if (!url) {
        newImgs.push("");
        continue;
      }
      if (url.startsWith("/uploads/")) {
        newImgs.push(url);
        skipped++;
        continue;
      }
      if (url.includes("via.placeholder.com") || url.includes("placeholder")) {
        newImgs.push(url);
        skipped++;
        continue;
      }
      const abs = absOldUrl(url);
      if (!abs) {
        newImgs.push(url);
        failed++;
        continue;
      }
      try {
        console.log(`  [${p.slug}] Fetching ${abs.slice(0, 70)}...`);
        const resp = await fetch(abs, { signal: AbortSignal.timeout(3e4) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = Buffer.from(await resp.arrayBuffer());
        const mime = resp.headers.get("content-type") || "image/jpeg";
        const ext = getExtFromMime(mime);
        const filename = `${slugifyPub(p.title)}-${i + 1}-${p.slug.slice(0, 12)}${ext}`;
        const localPath = path.join(PROPERTIES_UPLOAD_DIR, filename);
        const relativePath = `/uploads/properties/${filename}`;
        fs.writeFileSync(localPath, buf);
        newImgs.push(relativePath);
        migrated++;
        console.log(`    \u2713 ${relativePath}`);
      } catch (e) {
        console.error(`    \u2717 ${abs.slice(0, 60)} \u2014 ${e.message}`);
        newImgs.push(url);
        failed++;
      }
    }
    if (JSON.stringify(newImgs) !== JSON.stringify(imgs)) {
      await prisma.property.update({ where: { id: p.id }, data: { images: newImgs } });
    }
  }
  console.log(`
=== MIGRATION COMPLETE ===`);
  console.log(`Migrated: ${migrated} | Skipped: ${skipped} | Failed: ${failed}`);
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error("MIGRATION FAILED:", e);
  process.exit(1);
});
