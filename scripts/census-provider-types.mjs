// census-provider-types.mjs — Read-only FUNDI vs SERVICE_PROVIDER census for the
// account-merge decision. Uses ONLY public admin GET endpoints (no DB access,
// no mutations). Follows the pull-images.mjs login pattern.
//
//   $env:ADMIN_EMAIL='admin@allpropertylink.com'
//   $env:ADMIN_PASSWORD='...'
//   node scripts/census-provider-types.mjs
//
// Output: user counts (FUNDI-only / SP-only / both / typeless-proxy), service
// tab counts, category inventory by type. Exit 0 on success, 1 on failure.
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

async function getJson(path) {
  const res = await fetch(API + path, { method: "GET", headers: headers() });
  storeCookies(res);
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

console.log("[census] login ...");
let res = await fetch(API + "/api/auth/admin-login", {
  method: "POST", headers: headers(), body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
storeCookies(res);
if (res.status !== 200) {
  console.error("[census] LOGIN FAILED status=" + res.status + " body=" + (await res.text()).slice(0, 200));
  process.exit(1);
}
console.log("[census] login ok");

// --- Users by type (limit=1 => totals only, no row transfer) ---
const fundi = await getJson("/api/admin/users?userType=FUNDI&pageSize=1");
const sp = await getJson("/api/admin/users?userType=SERVICE_PROVIDER&pageSize=1");
const all = await getJson("/api/admin/users?pageSize=1");

// Dual-holders: fetch ids for both types (pageSize=100) and intersect.
// Bounded: takes min(total, 500) ids per type — enough at current scale (~300 users).
async function collectIds(userType, cap = 500) {
  const ids = new Set();
  let page = 1;
  for (;;) {
    const data = await getJson(`/api/admin/users?userType=${userType}&page=${page}&pageSize=100`);
    for (const u of data.users || []) ids.add(u.id);
    const totalPages = data.totalPages || 1;
    if (page >= totalPages || ids.size >= cap) break;
    page += 1;
  }
  return ids;
}
const fundiIds = await collectIds("FUNDI");
const spIds = await collectIds("SERVICE_PROVIDER");
let both = 0;
for (const id of fundiIds) if (spIds.has(id)) both += 1;

// --- Services tab counts (limit=1 totals) ---
const svcAll = await getJson("/api/admin/services?limit=1");
const svcFundi = await getJson("/api/admin/services?userType=FUNDI&limit=1");
const svcSp = await getJson("/api/admin/services?userType=SERVICE_PROVIDER&limit=1");
const svcStats = await getJson("/api/admin/services/stats");

// --- Categories inventory by type ---
const cats = await getJson("/api/admin/categories");
const byType = { FUNDI: 0, SERVICE_PROVIDER: 0, BOTH: 0, OTHER: 0 };
for (const c of cats.categories || []) {
  if (byType[c.type] !== undefined) byType[c.type] += 1;
  else byType.OTHER += 1;
}

const out = {
  users: {
    total: all.total,
    fundiHas: fundi.total,
    serviceProviderHas: sp.total,
    both: both,
    fundiOnly: fundi.total - both,
    spOnly: sp.total - both,
  },
  services: {
    total: svcAll.pagination?.total ?? svcStats.total,
    fundiTab: svcFundi.pagination?.total,
    spTab: svcSp.pagination?.total,
    byModeration: { draft: svcStats.draft, pendingReview: svcStats.pendingReview, approved: svcStats.approved, rejected: svcStats.rejected },
  },
  categories: { total: cats.total, byType },
};
console.log(JSON.stringify(out, null, 2));
