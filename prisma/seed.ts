import { PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"

const prisma = new PrismaClient()

async function main() {
  console.log("Seeding admin accounts...")

  const existing = await prisma.admin.findUnique({ where: { email: "admin@allpropertylink.com" } })
  if (!existing) {
    const hash = await bcrypt.hash("Admin@123", 12)
    await prisma.admin.create({
      data: {
        email: "admin@allpropertylink.com",
        passwordHash: hash,
        fullName: "Super Admin",
        role: "SUPER_ADMIN",
      },
    })
    console.log("  Created admin@allpropertylink.com")
  } else {
    console.log("  admin@allpropertylink.com already exists")
  }

  const existing2 = await prisma.admin.findUnique({ where: { email: "allpropertylink1@gmail.com" } })
  if (!existing2) {
    const hash = await bcrypt.hash("Admin@123", 12)
    await prisma.admin.create({
      data: {
        email: "allpropertylink1@gmail.com",
        passwordHash: hash,
        fullName: "All Property Link Admin",
        role: "SUPER_ADMIN",
      },
    })
    console.log("  Created allpropertylink1@gmail.com")
  } else {
    console.log("  allpropertylink1@gmail.com already exists")
  }

  console.log("Seed complete.")
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
