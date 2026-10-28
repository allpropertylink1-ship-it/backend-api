// pull-images.mjs — Trigger POST /api/admin/migrate-images (admin login +
// CSRF like push-resync.mjs). The endpoint scans the whole DB for remote
// image URLs and pulls them into /uploads/. Sequential and slow: run
// repeatedly until stats show nothing but skipped. Idempotent/resumable.
//
//   $env:ADMIN_EMAIL='admin@allpropertylink.com'
//   $env:ADMIN_PASSWORD='...'
//   node scripts/pull-images.mjs
const API = process.env.API_BASE || "https://api.allpropertylink.co.ke";
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required");
  process.exit(1);
}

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

const t0 = Date.now();
console.log("[pull] login ...");
let res = await fetch(API + "/api/auth/admin-login", {
  method: "POST", headers: headers(), body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
storeCookies(res);
if (res.status !== 200) {
  console.error("[pull] LOGIN FAILED status=" + res.status + " body=" + (await res.text()).slice(0, 200));
  process.exit(1);
}
console.log("[pull] logged in");

res = await fetch(API + "/api/auth/admin/csrf-token", { headers: headers() });
storeCookies(res);
const csrf = (await res.json().catch(() => ({})))?.token || "";
console.log("[pull] csrf " + (csrf ? "ok" : "missing (path is exempt, continuing)"));

console.log("[pull] POST /api/admin/migrate-images ... (this takes a long time)");
import https from "https";
const postOnce = () =>
  new Promise((resolve) => {
    const u = new URL(API + "/api/admin/migrate-images");
    const h = headers(csrf ? { "x-csrf-token": csrf } : {});
    const req = https.request(
      { hostname: u.hostname, port: 443, path: u.pathname, method: "POST", headers: { ...h, "Content-Length": 2 }, headersTimeout: 840000 },
      (resp) => {
        let data = "";
        resp.on("data", (c) => { data += c; });
        resp.on("end", () => resolve({ status: resp.statusCode, text: data }));
      }
    );
    req.on("timeout", () => resolve({ status: "CLIENT-TIMEOUT", text: "" }));
    req.on("error", (e) => resolve({ status: "CLIENT-ERROR", text: String(e.message || e).slice(0, 160) }));
    req.setTimeout(840000);
    req.end("{}");
  });
const out = await postOnce();
console.log(`[pull] status=${out.status} elapsed=${Math.round((Date.now() - t0) / 1000)}s`);
console.log(String(out.text || "").slice(0, 2000));
