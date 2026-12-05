// push-delta.mjs — Push ONLY rows added since the pre-delta backup.
// Diffs prisma/resync-data/resync-data.json against
// prisma/resync-data/resync-data.json.bak-pre-delta by old ID and POSTs the
// delta through /api/admin/sync-resync (users/properties/services/kyc).
// Idempotent: every section dedupes server-side; safe to re-run.
//
//   $env:ADMIN_EMAIL / $env:ADMIN_PASSWORD (+ optional API_BASE)
//   node scripts/push-delta.mjs
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const HERE = dirname(fileURLToPath(import.meta.url));
const API = process.env.API_BASE || "https://api.allpropertylink.co.ke";
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required");
  process.exit(1);
}
const stripBom = (s) => s.replace(/^\uFEFF/, "");
const CUR = JSON.parse(stripBom(readFileSync(resolve(HERE, "../prisma/resync-data/resync-data.json"), "utf8")));
const BAK_PATH = resolve(HERE, "../prisma/resync-data/resync-data.json.bak-pre-delta");
if (!existsSync(BAK_PATH)) {
  console.error("backup file missing: " + BAK_PATH);
  process.exit(1);
}
const BAK = JSON.parse(stripBom(readFileSync(BAK_PATH, "utf8")));

const diffById = (cur, bak) => {
  const known = new Set((bak || []).map((x) => x.id));
  return (cur || []).filter((x) => !known.has(x.id));
};
const delta = {
  users: diffById(CUR.users, BAK.users),
  properties: diffById(CUR.properties, BAK.properties),
  airbnbs: diffById(CUR.airbnbs, BAK.airbnbs),
  land: diffById(CUR.land, BAK.land),
  fundis: diffById(CUR.fundis, BAK.fundis),
  services: diffById(CUR.services, BAK.services),
};
console.log("[delta] new users=" + delta.users.length,
  "props=" + delta.properties.length,
  "airbnbs=" + delta.airbnbs.length,
  "land=" + delta.land.length,
  "fundis=" + delta.fundis.length,
  "services=" + delta.services.length);

let jar = [];
function storeCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of raw) {
    const pair = c.split(";")[0];
    const name = pair.split("=")[0];
    jar = jar.filter((k) => !k.startsWith(name + "="));
    jar.push(pair);
  }
}
const headers = (extra = {}) => ({
  "Content-Type": "application/json",
  ...(jar.length ? { Cookie: jar.join("; ") } : {}),
  ...extra,
});
async function req(method, path, body, csrf) {
  const res = await fetch(API + path, {
    method, headers: headers(csrf ? { "x-csrf-token": csrf } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  storeCookies(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text: text.slice(0, 300) };
}
async function section(name, body, csrf) {
  console.log(`\n[delta] section=${name} ...`);
  const r = await req("POST", "/api/admin/sync-resync", { section: name, source: CUR.source, ...body }, csrf);
  if (r.status !== 200 || !r.json?.success) {
    console.error(`[delta] FAILED section=${name} status=${r.status} body=${r.text}`);
    process.exit(1);
  }
  console.log(`[delta] OK elapsed=${r.json.elapsedSeconds}s report=${JSON.stringify(r.json.report)}`);
}

async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD });
  if (login.status !== 200) {
    console.error("[delta] LOGIN FAILED " + login.text);
    process.exit(1);
  }
  const csrfRes = await req("GET", "/api/auth/admin/csrf-token");
  const csrf = csrfRes.json?.token;
  if (!csrf) {
    console.error("[delta] CSRF FAILED");
    process.exit(1);
  }
  if (delta.users.length) await section("users", { users: delta.users }, csrf);
  if (delta.properties.length || delta.airbnbs.length || delta.land.length) {
    await section("properties", { properties: delta.properties, airbnbs: delta.airbnbs, land: delta.land }, csrf);
  }
  if (delta.fundis.length || delta.services.length) {
    await section("services", { fundis: delta.fundis, services: delta.services }, csrf);
  }
  if (delta.users.length) await section("kyc", { users: delta.users }, csrf);
  await section("finalize", {}, csrf);
  console.log("\n[delta] DONE");
}
main().catch((e) => { console.error("[delta] FATAL:", e); process.exit(1); });
