import { prisma } from "./prisma"

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
}

/**
 * URL-safe city slug. MUST mirror the main-site implementation in
 * allpropertylink/lib/seo.ts so alert/notification links resolve to the
 * same canonicalized paths the frontend generates.
 */
export function slugifyCity(city: string): string {
  return city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export async function uniqueSlug(base: string): Promise<string> {
  const slug = slugify(base) || "property"
  let candidate = slug
  let n = 2
  while (
    (await prisma.property.findUnique({ where: { slug: candidate } })) ||
    (await prisma.purgedSlug.findUnique({ where: { slug: candidate } }))
  ) {
    candidate = `${slug}-${n}`
    n += 1
  }
  return candidate
}