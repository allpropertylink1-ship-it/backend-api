// bootstrap-sim.test.cjs — regression test for server.js bootstrap logic.
// Runs server.js inside a sandbox docroot with stub steps and asserts marker
// behavior. Run: node scripts/bootstrap-sim.test.cjs
const assert = require("assert")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

const NODE = process.execPath
const SERVER_JS = path.join(__dirname, "..", "server.js")
const MARKERS = [".bootstrap-done", ".bootstrap-running", ".bootstrap-force", ".transfer-done"]

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function markerExists(dir, name) {
  return fs.existsSync(path.join(dir, name))
}

async function waitFor(fn, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true
    await sleep(100)
  }
  return false
}

function makeSandbox({ failSeed = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apl-boot-"))
  fs.mkdirSync(path.join(dir, "node_modules", "prisma", "build"), { recursive: true })
  fs.mkdirSync(path.join(dir, "node_modules", "dotenv"), { recursive: true })
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true })
  fs.mkdirSync(path.join(dir, "dist"), { recursive: true })
  const runLog = path.join(dir, "run.log")
  fs.writeFileSync(path.join(dir, ".htaccess"), `PassengerNodejs "${NODE.replace(/\\/g, "/")}"\n`)
  fs.writeFileSync(path.join(dir, "node_modules", "prisma", "build", "index.js"), "process.exit(0)\n")
  fs.writeFileSync(path.join(dir, "node_modules", "dotenv", "config.js"), "module.exports={}\n")
  fs.writeFileSync(path.join(dir, "node_modules", "dotenv", "package.json"), JSON.stringify({ name: "dotenv", main: "config.js" }))
  fs.writeFileSync(path.join(dir, "dist", "index.js"), "// stub api - keep parent alive so the detached bootstrap chain can complete\nsetTimeout(() => process.exit(0), 8000)\n")
  fs.copyFileSync(SERVER_JS, path.join(dir, "server.js"))
  const mkStep = (name, extra) => {
    const label = name.replace(/\.cjs$/, "")
    fs.writeFileSync(
      path.join(dir, "scripts", name),
      `const fs=require("fs");fs.appendFileSync(${JSON.stringify(runLog)},"${label}\\n");` +
        (extra || "process.exit(0)\n")
    )
  }
  mkStep("seed.cjs", failSeed ? "process.exit(1)\n" : undefined)
  mkStep("fresh-transfer.cjs")
  return dir
}

function runServer(dir, env) {
  const res = spawnSync(NODE, [path.join(dir, "server.js")], {
    cwd: dir,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 20000,
  })
  return res
}

async function runToIdle(dir, env) {
  runServer(dir, env)
  const idle = await waitFor(() => !markerExists(dir, ".bootstrap-running"))
  assert.ok(idle, "bootstrap never finished (running marker stuck)")
}

function runLog(dir) {
  return fs.existsSync(path.join(dir, "run.log")) ? fs.readFileSync(path.join(dir, "run.log"), "utf8") : ""
}

function logLines(dir) {
  return runLog(dir).trim().split("\n").filter(Boolean)
}

async function main() {
  const scenarios = []

  scenarios.push({
    name: "initial bootstrap runs db push + seed + transfer and writes both done markers",
    setup: () => makeSandbox(),
    run: async (dir) => {
      await runToIdle(dir)
      assert.ok(markerExists(dir, ".bootstrap-done"), ".bootstrap-done missing after initial bootstrap")
      assert.ok(markerExists(dir, ".transfer-done"), ".transfer-done missing after initial bootstrap")
      assert.ok(!markerExists(dir, ".bootstrap-running"), "running marker left behind")
      assert.deepStrictEqual(logLines(dir), ["seed", "fresh-transfer"], "initial bootstrap should run seed then transfer")
    },
  })

  scenarios.push({
    name: "force marker re-runs db push + seed but NEVER fresh-transfer",
    setup: () => {
      const dir = makeSandbox()
      fs.writeFileSync(path.join(dir, ".bootstrap-done"), "x")
      fs.writeFileSync(path.join(dir, ".transfer-done"), "x")
      fs.writeFileSync(path.join(dir, ".bootstrap-force"), "x")
      return dir
    },
    run: async (dir) => {
      await runToIdle(dir)
      assert.ok(!markerExists(dir, ".bootstrap-force"), "force marker should be consumed on success")
      assert.deepStrictEqual(logLines(dir), ["seed"], "forced bootstrap must NOT run fresh-transfer")
    },
  })

  scenarios.push({
    name: "no force marker + done marker -> bootstrap skipped entirely",
    setup: () => {
      const dir = makeSandbox()
      fs.writeFileSync(path.join(dir, ".bootstrap-done"), "x")
      fs.writeFileSync(path.join(dir, ".transfer-done"), "x")
      return dir
    },
    run: async (dir) => {
      runServer(dir)
      await sleep(1500)
      assert.strictEqual(runLog(dir), "", "bootstrap should not have run")
    },
  })

  scenarios.push({
    name: "transfer-done gate holds even if bootstrap-done is lost (data wipe protection)",
    setup: () => {
      const dir = makeSandbox()
      fs.writeFileSync(path.join(dir, ".transfer-done"), "x")
      return dir
    },
    run: async (dir) => {
      await runToIdle(dir)
      assert.ok(markerExists(dir, ".bootstrap-done"), ".bootstrap-done missing")
      assert.deepStrictEqual(logLines(dir), ["seed"], "fresh-transfer must NOT run when .transfer-done exists")
    },
  })

  scenarios.push({
    name: "RUN_BOOTSTRAP=0 skips everything and keeps the force marker",
    setup: () => {
      const dir = makeSandbox()
      fs.writeFileSync(path.join(dir, ".bootstrap-force"), "x")
      return dir
    },
    run: async (dir) => {
      runServer(dir, { RUN_BOOTSTRAP: "0" })
      await sleep(1500)
      assert.strictEqual(runLog(dir), "", "bootstrap should not have run")
      assert.ok(markerExists(dir, ".bootstrap-force"), "force marker must be kept for a later restart")
    },
  })

  scenarios.push({
    name: "failed forced bootstrap keeps force marker (retry on next restart) and clears running marker",
    setup: () => {
      const dir = makeSandbox({ failSeed: true })
      fs.writeFileSync(path.join(dir, ".bootstrap-done"), "x")
      fs.writeFileSync(path.join(dir, ".transfer-done"), "x")
      fs.writeFileSync(path.join(dir, ".bootstrap-force"), "x")
      return dir
    },
    run: async (dir) => {
      await runToIdle(dir)
      assert.ok(markerExists(dir, ".bootstrap-force"), "force marker must be kept on failure")
      assert.ok(!markerExists(dir, ".bootstrap-running"), "running marker must be cleared on failure")
    },
  })

  scenarios.push({
    name: "RUN_FRESH_TRANSFER=1 forces a bootstrap with transfer (explicit escape hatch)",
    setup: () => {
      const dir = makeSandbox()
      fs.writeFileSync(path.join(dir, ".bootstrap-done"), "x")
      fs.writeFileSync(path.join(dir, ".transfer-done"), "x")
      return dir
    },
    run: async (dir) => {
      await runToIdle(dir, { RUN_FRESH_TRANSFER: "1" })
      assert.deepStrictEqual(logLines(dir), ["seed", "fresh-transfer"], "explicit transfer re-run should run seed + transfer")
    },
  })

  let failures = 0
  for (const s of scenarios) {
    const dir = s.setup()
    try {
      await s.run(dir)
      console.log(`PASS  ${s.name}`)
    } catch (err) {
      failures++
      console.log(`FAIL  ${s.name}`)
      console.log(`      ${err.message}`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} scenario(s) FAILED`)
    process.exit(1)
  }
  console.log("\nAll bootstrap scenarios passed")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

