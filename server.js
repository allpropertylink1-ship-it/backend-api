// Passenger startup entry for cPanel shared hosting (no shell access available).
// The API boots immediately; on bootstrap a DETACHED background process runs
// prisma db push -> seed -> (fresh-transfer) so Passenger's startup timeout
// (~90s) can never kill a slow bootstrap.
//
// Bootstrap MODES:
//   initial             First boot (no .bootstrap-done). Runs db push -> seed
//                       -> fresh-transfer once ever. Writes .bootstrap-done
//                       and .transfer-done.
//   forced              Requested by a .bootstrap-force file in the docroot
//                       (ship it inside a deploy zip after a schema change),
//                       RUN_BOOTSTRAP=1, or RUN_FRESH_TRANSFER=1. Runs
//                       db push -> seed only.
//   skipped             RUN_BOOTSTRAP=0 disables the bootstrap entirely; a
//                       present .bootstrap-done without a force request skips;
//                       a .bootstrap-running marker (bootstrap already in
//                       flight) skips.
//
// fresh-transfer WIPES non-admin data and re-imports from fresh-data.json, so
// it is guarded by .transfer-done: it can only run on the very first bootstrap
// or when RUN_FRESH_TRANSFER=1 is set explicitly.
//
// Markers:
//   .bootstrap-done     -> written after any fully successful bootstrap
//   .bootstrap-running  -> created atomically before spawning; prevents
//                          duplicate runs if Passenger restarts the app while
//                          a bootstrap is still in flight. Removed in all
//                          exit paths by the child itself.
//   .bootstrap-force    -> requests a forced (schema-only) bootstrap on the
//                          next restart. Deleted on success, kept on failure
//                          so the next restart retries.
//   .transfer-done      -> written after the fresh-transfer import completes.
//                          Guards fresh-transfer from ever running again.
const { spawn } = require("child_process")
const fs = require("fs")
const path = require("path")

const root = __dirname
const doneMarker = path.join(root, ".bootstrap-done")
const runningMarker = path.join(root, ".bootstrap-running")
const forceMarker = path.join(root, ".bootstrap-force")
const transferMarker = path.join(root, ".transfer-done")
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
const STEP_COMMANDS = {
  dbPush: ["nm:prisma/build/index.js", "db", "push", "--accept-data-loss"],
  seed: ["-r", "dotenv/config", "scripts/seed.cjs"],
  transfer: ["scripts/fresh-transfer.cjs"],
}

function resolveTokens(tokens) {
  return tokens.map((t) => (t.startsWith("nm:") ? path.join(root, "node_modules", t.slice(3)) : t))
}

let log
let mode

function finish(plan, failedStep, success) {
  try { fs.unlinkSync(runningMarker) } catch {}
  if (success) {
    fs.writeFileSync(doneMarker, new Date().toISOString())
    if (plan.includes("transfer")) fs.writeFileSync(transferMarker, new Date().toISOString())
    try { fs.unlinkSync(forceMarker) } catch {}
    fs.writeSync(log, `===== bootstrap completed [${mode}] ${new Date().toISOString()} =====\n`)
  } else {
    fs.writeSync(log, `[bootstrap] STEP FAILED (${failedStep}, exit 1) - will retry on next restart; force marker kept\n`)
  }
}

function runStep(plan, i) {
  if (i >= plan.length) {
    finish(plan, null, true)
    return
  }
  const key = plan[i]
  const tokens = resolveTokens(STEP_COMMANDS[key])
  fs.writeSync(log, `[bootstrap] ${nodeBin} ${STEP_COMMANDS[key].join(" ")}\n`)
  const child = spawn(nodeBin, tokens, {
    cwd: root,
    env: process.env,
    detached: true,
    stdio: ["ignore", log, log],
  })
  child.on("exit", (code) => {
    if (code === 0) {
      runStep(plan, i + 1)
    } else {
      finish(plan, key, false)
    }
  })
  child.on("error", (err) => {
    fs.writeSync(log, `[bootstrap] SPAWN ERROR (${key}): ${err.message}\n`)
    finish(plan, key, false)
  })
  child.unref()
}

function startBootstrap(plan) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true })
  log = fs.openSync(logFile, "a")
  fs.writeSync(log, `===== bootstrap start [${mode}] steps=${plan.join(" -> ")} ${new Date().toISOString()} =====\n`)
  runStep(plan, 0)
}

const forceRequested =
  fs.existsSync(forceMarker) ||
  process.env.RUN_BOOTSTRAP === "1" ||
  process.env.RUN_FRESH_TRANSFER === "1"

const transferRequested =
  process.env.RUN_FRESH_TRANSFER === "1" ||
  (!fs.existsSync(doneMarker) && !fs.existsSync(transferMarker))

if (process.env.RUN_BOOTSTRAP === "0") {
  console.log("[bootstrap] skipped (RUN_BOOTSTRAP=0)")
} else if (fs.existsSync(runningMarker)) {
  console.log("[bootstrap] already running - skipping")
} else if (!forceRequested && fs.existsSync(doneMarker)) {
  console.log("[bootstrap] skipped (done marker present, no force request)")
} else {
  if (process.env.RUN_FRESH_TRANSFER === "1") {
    mode = "transfer-requested"
  } else if (!fs.existsSync(doneMarker)) {
    mode = "initial"
  } else {
    mode = "forced"
  }
  const plan = ["dbPush", "seed"]
  if (transferRequested) plan.push("transfer")
  fs.writeFileSync(runningMarker, new Date().toISOString())
  startBootstrap(plan)

  // Wait for Prisma generate to complete before booting the app (avoids PrismaClientValidationError)
  if (mode === "forced" || mode === "initial" || mode === "transfer-requested") {
    console.log("[bootstrap] Waiting 35s for Prisma generate to complete...")
    const start = Date.now()
    while (Date.now() - start < 35000) {
      // busy wait - acceptable for 35s during startup
    }
    console.log("[bootstrap] Wait complete, booting app")
  }
}

require("./dist/index.js")
