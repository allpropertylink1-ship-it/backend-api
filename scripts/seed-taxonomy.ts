/**
 * Idempotent taxonomy seed — 17 sector roots + canonical specialty children.
 * Run: npx tsx scripts/seed-taxonomy.ts
 * Safe to re-run (upserts by slug). Data-only: no schema change, no bootstrap-force.
 */
import { PrismaClient } from "@prisma/client";
import {
  SECTORS,
  SPECIALTY_ALIASES,
  categorySlugForSpecialty,
} from "../src/lib/service-taxonomy";

const prisma = new PrismaClient();

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

async function main() {
  let roots = 0;
  let children = 0;
  for (const sector of SECTORS) {
    const rootSlug = sector.id === "OTHER" ? "other-services" : slugify(sector.name);
    const root = await prisma.serviceCategory.upsert({
      where: { slug: rootSlug },
      update: { name: sector.name, type: sector.persona },
      create: {
        name: sector.name,
        slug: rootSlug,
        description: `${sector.name} services`,
        type: sector.persona,
      },
    });
    roots++;
    for (const sp of sector.specialties) {
      // Aliases share the canonical shelf — no duplicate child.
      if (SPECIALTY_ALIASES[sp.code]) continue;
      const slug = sp.code === "OTHER_CUSTOM" ? "other" : categorySlugForSpecialty(sp.code);
      await prisma.serviceCategory.upsert({
        where: { slug },
        update: { name: sp.label, type: sector.persona, parentId: root.id },
        create: {
          name: sp.label,
          slug,
          description: `${sp.label} services`,
          type: sector.persona,
          parentId: root.id,
        },
      });
      children++;
    }
  }
  console.log(`taxonomy seed: ${roots} roots, ${children} children`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
