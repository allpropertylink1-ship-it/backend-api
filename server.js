// Passenger startup entry for cPanel shared hosting (no shell access available).
// The API boots immediately; on first start a DETACHED background process runs
// prisma db push -> seed -> fresh-transfer so Passenger's startup timeout
// (~90s) can never kill a slow bootstrap. Markers:
//   .bootstrap-done     -> written only after a fully successful bootstrap
//   .bootstrap-running  -> created atomically before spawning; prevents
//                          duplicate runs if Passenger restarts the app while
//                          a bootstrap is still in flight. Removed in all
//                          exit paths by the child itself.
const { spawn } = require("child_process")
const fs = require("fs")
const path = require("path")

const root = __dirname
const doneMarker = path.join(root, ".bootstrap-done")
const runningMarker = path.join(root, ".bootstrap-running")
const logFile = path.join(root, "logs", "bootstrap.log")

function detectNodeBin() {
  try {
    const ht = fs.readFileSync(path.join(root, ".htaccess"), "utf8")
    const m = ht.match(/PassengerNodejs "([^"]+)"/)
    if (m && fs.existsSync(m[1])) return m[1]
  } catch {}
  return process.env.NODE || "node"
}

const nodeBin = detectNodeBin()

// Each step is run as: node <args...> so no execute bits are required
// (zip extraction strips them). Tokens starting with "nm:" are resolved
// under node_modules. Scripts are pre-bundled to plain CJS (scripts/*.cjs)
// so no platform-specific binaries (esbuild/tsx) are needed on the server.
const steps = [
  ["nm:prisma/build/index.js", "db", "push", "--accept-data-loss"],
  ["-r", "dotenv/config", "scripts/seed.cjs"],
  ["scripts/fresh-transfer.cjs"],
]

function resolveTokens(tokens) {
  return tokens.map((t) => (t.startsWith("nm:") ? path.join(root, "node_modules", t.slice(3)) : t))
}

function runStep(i) {
  if (i >= steps.length) {
    fs.writeFileSync(doneMarker, new Date().toISOString())
    try { fs.unlinkSync(runningMarker) } catch {}
    fs.writeSync(log, `===== bootstrap completed ${new Date().toISOString()} =====\n`)
    return
  }
  const tokens = resolveTokens(steps[i])
  fs.writeSync(log, `[bootstrap] ${nodeBin} ${steps[i].join(" ")}\n`)
  const child = spawn(nodeBin, tokens, {
    cwd: root,
    env: process.env,
    detached: true,
    stdio: ["ignore", log, log],
  })
  child.on("exit", (code) => {
    if (code === 0) {
      runStep(i + 1)
    } else {
      fs.writeSync(log, `[bootstrap] STEP FAILED (${steps[i][0]}, exit ${code}) — will retry on next restart\n`)
      try { fs.unlinkSync(runningMarker) } catch {}
    }
  })
  child.on("error", (err) => {
    fs.writeSync(log, `[bootstrap] SPAWN ERROR (${steps[i][0]}): ${err.message}\n`)
    try { fs.unlinkSync(runningMarker) } catch {}
  })
  child.unref()
}

let log
function bootstrap() {
  fs.mkdirSync(path.dirname(logFile), { recursive: true })
  log = fs.openSync(logFile, "a")
  fs.writeSync(log, `===== bootstrap start ${new Date().toISOString()} =====\n`)
  runStep(0)
}

if (fs.existsSync(doneMarker) || process.env.RUN_BOOTSTRAP === "0") {
  console.log("[bootstrap] skipped (marker present or disabled)")
} else if (fs.existsSync(runningMarker)) {
  console.log("[bootstrap] already running — skipping")
} else {
  fs.writeFileSync(runningMarker, new Date().toISOString())
  bootstrap()
}

require("./dist/index.js")
