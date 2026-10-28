// push-resync.mjs — Local trigger for POST /api/admin/sync-resync.
// Logs in as admin, fetches a CSRF token, then pushes each section from
// backend/prisma/resync-data/resync-data.json (+ the sync/providers.json
// fallback merged client-side). No DB access from here — the server merges.
//
//   $env:API_BASE='https://api.allpropertylink.co.ke'
//   $env:ADMIN_EMAIL='admin@allpropertylink.com'
//   $env:ADMIN_PASSWORD='...'
//   node scripts/push-resync.mjs [reps|users|properties|services|kyc|finalize|all]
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
const DATA_FILE = resolve(HERE, "../prisma/resync-data/resync-data.json");
const FB_FILE = resolve(HERE, "../../scraped-data/sync/providers.json");
const stripBom = (s) => s.replace(/^\uFEFF/, "");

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
    method,
    headers: headers({ ...(csrf ? { "x-csrf-token": csrf } : {}), ...(body ? {} : {}) }),
    body: body ? JSON.stringify(body) : undefined,
  });
  storeCookies(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text: text.slice(0, 300) };
}

async function section(name, body, csrf) {
  console.log(`\n[push] section=${name} ...`);
  const r = await req("POST", "/api/admin/sync-resync", { section: name, ...body }, csrf);
  if (r.status !== 200 || !r.json?.success) {
    console.error(`[push] FAILED section=${name} status=${r.status} body=${r.text}`);
    process.exit(1);
  }
  console.log(`[push] OK section=${name} elapsed=${r.json.elapsedSeconds}s report=${JSON.stringify(r.json.report)}`);
}

async function main() {
  const only = process.argv[2] || "all";
  const data = JSON.parse(stripBom(readFileSync(DATA_FILE, "utf8")));

  // fallback providers merged client-side (fresh detail wins on id)
  let services = [...(data.services || [])];
  try {
    if (existsSync(FB_FILE)) {
      const fb = JSON.parse(stripBom(readFileSync(FB_FILE, "utf8")));
      const freshIds = new Set(services.map((s) => s.id));
      let n = 0;
      for (const p of fb) {
        if (p?.detail && !freshIds.has(p.card?.id ?? p.id)) {
          services.push({ id: p.card?.id ?? p.id, card: p.card || null, detail: p.detail, fallback: true });
          n++;
        }
      }
      console.log(`[push] fallback providers merged: ${n} (fresh ${services.length - n})`);
    }
  } catch (e) {
    console.log("[push] fallback skipped: " + String(e.message || e).slice(0, 80));
  }

  console.log("[push] login ...");
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD });
  if (login.status !== 200) {
    console.error("[push] LOGIN FAILED status=" + login.status + " body=" + login.text);
    process.exit(1);
  }
  console.log("[push] logged in as " + (login.json?.user?.email || EMAIL));

  const csrfRes = await req("GET", "/api/auth/admin/csrf-token");
  const csrf = csrfRes.json?.token;
  if (!csrf) {
    console.error("[push] CSRF FAILED status=" + csrfRes.status + " body=" + csrfRes.text);
    process.exit(1);
  }
  console.log("[push] csrf ok");

  const want = (s) => only === "all" || only === s;
  // Original insert window of the first push (createdAt fingerprint for relink).
  const WINDOW = { windowStart: "2026-09-28T06:35:00Z", windowEnd: "2026-09-28T06:55:00Z" };
  if (want("relink")) {
    await section("relink", { properties: data.properties, airbnbs: data.airbnbs, land: data.land, source: data.source, ...WINDOW }, csrf);
  }
  if (want("reps")) await section("reps", { reps: data.reps, source: data.source }, csrf);
  if (want("users")) await section("users", { users: data.users, source: data.source }, csrf);
  if (want("properties")) await section("properties", { properties: data.properties, airbnbs: data.airbnbs, land: data.land, source: data.source }, csrf);
  if (want("services")) await section("services", { fundis: data.fundis, services, source: data.source }, csrf);
  if (want("kyc")) await section("kyc", { users: data.users, source: data.source }, csrf);
  if (want("sync-covers")) await section("sync-covers", {}, csrf);
  if (want("finalize")) await section("finalize", {}, csrf);
  console.log("\n[push] DONE");
}

main().catch((e) => { console.error("[push] FATAL:", e); process.exit(1); });
