#!/usr/bin/env node
// canary-watch — polls health + CORS for all origins, logs to console
// Run: node scripts/canary-watch.cjs  (or via cron every 2 min)
// Uses backend/.env CORS_ORIGINS; fails open.

const https = require("https")
const http = require("http")

const ORIGINS = (process.env.CORS_ORIGINS || "https://allpropertylink.co.ke,https://www.allpropertylink.co.ke,https://admin.allpropertylink.co.ke,https://allpropertylink-amber.vercel.app,https://admin-panel-eight-tawny.vercel.app").split(",").map(s => s.trim()).filter(Boolean)
const HEALTH_URL = process.env.HEALTH_URL || "https://api.allpropertylink.co.ke/api/health"
const VERIFY_URL = HEALTH_URL.replace("/api/health", "/api/auth/login")

function fetchOnce(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const lib = u.protocol === "https:" ? https : http
    const req = lib.request(url, { method: opts.method || "GET", headers: opts.headers || {}, timeout: 8000 }, res => {
      let data = ""
      res.on("data", c => data += c)
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }))
    })
    req.on("error", reject)
    req.on("timeout", () => { req.destroy(new Error("timeout")) })
    if (opts.body) req.write(opts.body)
    req.end()
  })
}

async function run() {
  console.log(`[canary] ${new Date().toISOString()} health=${HEALTH_URL} origins=${ORIGINS.length}`)
  try {
    const h = await fetchOnce(HEALTH_URL)
    const ok = h.status === 200 && h.body.includes('"status":"ok"')
    console.log(`[canary] health ${h.status} ${ok ? "OK" : "FAIL"} body=${h.body.slice(0,120)}`)
    if (!ok) process.exitCode = 2
  } catch (e) {
    console.error("[canary] health FAIL", e.message)
    process.exitCode = 2
  }

  for (const origin of ORIGINS) {
    try {
      const r = await fetchOnce(VERIFY_URL, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "Content-Type, x-csrf-token" } })
      const allowOrigin = r.headers["access-control-allow-origin"]
      const allowCreds = r.headers["access-control-allow-credentials"]
      const ok = r.status === 204 && allowOrigin === origin && allowCreds === "true"
      console.log(`[canary] OPTIONS ${origin} -> ${r.status} allow-origin=${allowOrigin} creds=${allowCreds} ${ok ? "OK" : "FAIL"}`)
      if (!ok) process.exitCode = 2
    } catch (e) {
      console.error(`[canary] OPTIONS ${origin} FAIL`, e.message)
      process.exitCode = 2
    }
  }

  // Auth 401 smoke: correct CORS even on error
  try {
    const r = await fetchOnce(VERIFY_URL.replace("/login","/login"), { method: "POST", headers: { Origin: ORIGINS[0], "Content-Type": "application/json" }, body: JSON.stringify({ email:"canary@example.com", password:"wrong" }) })
    const allowOrigin = r.headers["access-control-allow-origin"]
    console.log(`[canary] POST 401 allow-origin=${allowOrigin} status=${r.status} ${allowOrigin ? "OK" : "FAIL"}`)
    if (!allowOrigin) process.exitCode = 2
  } catch (e) {
    console.error("[canary] POST FAIL", e.message)
    process.exitCode = 2
  }

  if (process.exitCode === 2) console.error("[canary] ❌ FAIL — investigate CORS/backend")
  else console.log("[canary] ✅ all checks passed")
}

run()
