const { PrismaClient } = require("@prisma/client")
const bcrypt = require("bcryptjs")

const prisma = new PrismaClient()

const SECTIONS = [
  "dashboard", "users", "properties", "services", "agents",
  "claims", "disputes", "kyc", "approvals", "reports", "audit", "settings",
]

function fullPerms() {
  const p = {}
  for (const s of SECTIONS) p[s] = { read: true, write: true }
  return p
}

async function main() {
  const hash = await bcrypt.hash("Admin@123", 12)
  await prisma.admin.upsert({
    where: { email: "admin@allpropertylink.com" },
    update: { passwordHash: hash, role: "ADMIN", permissions: fullPerms(), fullName: "Admin User" },
    create: { email: "admin@allpropertylink.com", passwordHash: hash, role: "ADMIN", permissions: fullPerms(), fullName: "Admin User" },
  })
  await prisma.admin.upsert({
    where: { email: "allpropertylink1@gmail.com" },
    update: { passwordHash: hash, role: "SUPER_ADMIN", permissions: fullPerms(), fullName: "All Property Link Super Admin" },
    create: { email: "allpropertylink1@gmail.com", passwordHash: hash, role: "SUPER_ADMIN", permissions: fullPerms(), fullName: "All Property Link Super Admin" },
  })
  const rows = await prisma.admin.findMany({ select: { email: true, role: true, permissions: true } })
  console.log("ADMIN_ROWS:", JSON.stringify(rows.map(r => ({ email: r.email, role: r.role, permCount: r.permissions ? Object.keys(r.permissions).length : 0 }))))
  console.log("FIX_ADMINS_OK")
}

main()
  .catch((e) => { console.error("FIX_ADMINS_FAIL:", e.message); process.exit(1) })
  .finally(() => prisma.$disconnect())
