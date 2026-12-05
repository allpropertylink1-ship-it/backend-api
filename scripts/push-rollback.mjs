// push-rollback.mjs — Preview (default) or execute (CONFIRM=1) the
// sync-resync rollback section for a createdAt window.
//   $env:ADMIN_EMAIL / $env:ADMIN_PASSWORD
//   node scripts/push-rollback.mjs <windowStartISO> <windowEndISO> [expectedCount] [CONFIRM=1]
// Refuses to execute unless count matches expectedCount and no row has views.
const API = process.env.API_BASE || "https://api.allpropertylink.co.ke";
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
const [windowStart, windowEnd, expectedRaw] = process.argv.slice(2);
const CONFIRM = process.env.CONFIRM === "1";
if (!EMAIL || !PASSWORD || !windowStart || !windowEnd) {
  console.error("usage: ADMIN_EMAIL=.. ADMIN_PASSWORD=.. [CONFIRM=1] node scripts/push-rollback.mjs <windowStartISO> <windowEndISO> [expectedCount]");
  process.exit(1);
}
const expectedCount = expectedRaw !== undefined ? parseInt(expectedRaw) : undefined;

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
  return { status: res.status, json, text: text.slice(0, 500) };
}
async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD });
  if (login.status !== 200) {
    console.error("[rollback] LOGIN FAILED " + login.text);
    process.exit(1);
  }
  const csrfRes = await req("GET", "/api/auth/admin/csrf-token");
  const csrf = csrfRes.json?.token;
  if (!csrf) {
    console.error("[rollback] CSRF FAILED");
    process.exit(1);
  }
  const r = await req("POST", "/api/admin/sync-resync", {
    section: "rollback", windowStart, windowEnd, confirm: CONFIRM,
    ...(expectedCount !== undefined ? { expectedCount } : {}),
  }, csrf);
  console.log(`[rollback] confirm=${CONFIRM} status=${r.status}`);
  console.log(JSON.stringify(r.json || r.text, null, 1));
}
main().catch((e) => { console.error("[rollback] FATAL:", e); process.exit(1); });
