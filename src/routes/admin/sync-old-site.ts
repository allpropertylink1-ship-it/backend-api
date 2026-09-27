import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { invalidateCache } from "../../lib/cache-invalidate"
import bcrypt from "bcryptjs"

const router = Router()

function getUploadsDir(): string {
  return path.resolve(process.cwd(), "uploads")
}

function extFromContentType(ct: string, fallbackUrl: string): string {
  const c = (ct || "").toLowerCase()
  if (c.includes("png")) return ".png"
  if (c.includes("webp")) return ".webp"
  if (c.includes("gif")) return ".gif"
  const m = fallbackUrl.match(/\.(jpe?g|png|webp|gif)(\?|$)/i)
  return m ? `.${m[1].toLowerCase()}` : ".jpg"
}

const OLD = "https://allpropertylink.com"
const FETCH_TIMEOUT = 40000
const DETAIL_CONCURRENCY = 6

/* ============================== helpers ============================== */

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
}

function clean(s: string): string {
  return decodeHtml(s)
    .replace(/\s+/g, " ")
    .trim()
}

function absUrl(u: string): string {
  if (!u) return u
  if (u.startsWith("http")) return u
  return OLD + (u.startsWith("/") ? u : "/" + u)
}

function digits(phone: string): string {
  return phone.replace(/\D/g, "")
}

function phoneVariants(phone: string): string[] {
  const d = digits(phone)
  if (!d) return []
  const variants = [d, "+" + d]
  if (d.startsWith("254")) variants.push("0" + d.slice(3))
  else if (d.startsWith("0")) variants.push("254" + d.slice(1))
  else if (d.length === 9) variants.push("254" + d, "0" + d)
  return [...new Set(variants)]
}

async function get(url: string): Promise<string> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT)
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    })
    clearTimeout(timeout)
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`)
    return await resp.text()
  } finally {
    clearTimeout(timeout)
  }
}

async function getWithRetry(url: string, attempts = 3): Promise<string> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await get(url)
    } catch (e) {
      lastErr = e
      if (i < attempts - 1) await new Promise(r => setTimeout(r, 1500 * (i + 1)))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

function parsePrice(s: string): { price: number | null; period: string } {
  if (!s || s === "—" || s === "-") return { price: null, period: "TOTAL" }
  const m = s.match(/[\d,]+(?:\.\d+)?/)
  if (!m) return { price: null, period: "TOTAL" }
  const price = parseFloat(m[0].replace(/,/g, ""))
  let period = "TOTAL"
  if (/\/mo|month/i.test(s)) period = "PER_MONTH"
  else if (/\/night/i.test(s)) period = "PER_NIGHT"
  else if (/\/week/i.test(s)) period = "PER_WEEK"
  else if (/\/sqm/i.test(s)) period = "PER_SQM"
  return { price, period }
}

function purposeFromType(t: string): string {
  const v = t.toLowerCase()
  if (v.includes("rent")) return "FOR_RENT_LONG_TERM"
  if (v.includes("short")) return "FOR_RENT_SHORT_TERM"
  if (v.includes("sale") || v.includes("sell")) return "FOR_SALE"
  if (v.includes("airbnb") || v.includes("stay")) return "FOR_RENT_SHORT_TERM"
  return "FOR_SALE"
}

function propertyTypeFromCategory(cat: string): string {
  const v = cat.toLowerCase()
  if (/bedsitter|studio|room|apartment|flat|unit|duplex|penthouse|mansionette/.test(v)) return "APARTMENT"
  if (/villa|house|bungalow|cottage|maisonette|home/.test(v)) return "HOUSE"
  if (/land|plot|parcel|acre|suit/.test(v)) return "LAND"
  if (/shop|office|warehouse|commercial|retail|factory|garage|kiosk|restaurant|store/.test(v)) return "COMMERCIAL"
  return "APARTMENT"
}

function landStatus(s: string): string {
  const v = s.toLowerCase()
  if (v.includes("sold")) return "SOLD"
  if (v.includes("rented") || v.includes("leased")) return "RENTED"
  return "AVAILABLE"
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/)
  if (parts.length === 0) return { first: "Old Site", last: "User" }
  if (parts.length === 1) return { first: parts[0], last: parts[0] }
  const last = parts.pop()!
  return { first: parts.join(" "), last }
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
}

async function downloadToLocal(url: string, folder: string): Promise<string | null> {
  try {
    if (!url) return null
    if (url.startsWith("/uploads/")) return url
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)
    const resp = await fetch(url, { signal: controller.signal })
    clearTimeout(timeout)
    if (!resp.ok) return null
    const buf = Buffer.from(await resp.arrayBuffer())
    const ct = resp.headers.get("content-type") || "image/jpeg"
    const ext = extFromContentType(ct, url)
    const destDir = path.join(getUploadsDir(), folder)
    await fs.promises.mkdir(destDir, { recursive: true })
    const filename = `${crypto.randomUUID()}${ext}`
    await fs.promises.writeFile(path.join(destDir, filename), buf)
    return `/uploads/${folder}/${filename}`
  } catch (err) {
    console.error(`[SYNC-OLD] Download failed: ${url?.slice(0, 100)}`, err instanceof Error ? err.message : err)
    return null
  }
}

async function uploadMany(urls: string[], folder: string, concurrency: number, report: Report): Promise<string[]> {
  const out: string[] = []
  let i = 0
  const worker = async () => {
    while (i < urls.length) {
      const idx = i++
      const url = urls[idx]
      if (url.startsWith("/uploads/")) { out[idx] = url; continue }
      const saved = await downloadToLocal(url, folder)
      if (saved) { out[idx] = saved; report.imagesUploaded++ } else { out[idx] = url; report.imagesFailed++ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()))
  return out.filter(Boolean)
}

function keyBy<T>(items: T[], fn: (t: T) => string): Map<string, T> {
  const m = new Map<string, T>()
  for (const item of items) m.set(fn(item), item)
  return m
}

/* ============================== scrapers ============================== */

interface Card { id: number; title?: string; badge?: string; town?: string; area?: string; estate?: string; priceText?: string; image?: string; location?: string; description?: string; status?: string; category?: string; name?: string; phone?: string; photo?: string; beds?: string }

interface Detail {
  title: string
  priceText?: string
  price?: number | null
  period?: string
  type?: string
  category?: string
  locationText?: string
  description?: string
  images: string[]
  agent?: { company?: string; phone?: string; email?: string; contactPerson?: string; photo?: string }
  status?: string
  beds?: string
  area?: string
}

async function scrapePropertyCards(): Promise<Card[]> {
  const cards: Card[] = []
  for (let page = 1; page <= 60; page++) {
    const html = await getWithRetry(`${OLD}/properties.php?page=${page}`)
    const blocks = html.match(/<article class="border rounded-xl overflow-hidden hover:shadow transition">([\s\S]*?)<\/article>/g) || []
    if (blocks.length === 0) break
    for (const b of blocks) {
      const idM = b.match(/property\.php\?id=(\d+)/)
      if (!idM) continue
      const id = parseInt(idM[1])
      const title = b.match(/<h3 class="font-semibold line-clamp-1">(.*?)<\/h3>/s)?.[1]
      const badge = b.match(/bg-slate-900 text-white">(.*?)<\/span>/)?.[1]
      const loc = b.match(/<p class="text-sm text-slate-600 line-clamp-1">(.*?)<\/p>/s)?.[1]
      const priceText = b.match(/font-semibold mt-1">(.*?)<\/p>/s)?.[1]
      const image = b.match(/<img src="([^"]+)"/)?.[1]
      const parts = loc ? loc.split("•").map(x => clean(x)) : []
      cards.push({ id, title: clean(title || ""), badge: clean(badge || ""), town: parts[0], area: parts[1], estate: parts[2], priceText: clean(priceText || ""), image: absUrl(image || "") })
    }
  }
  return cards
}

async function scrapePropertyDetail(id: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/property.php?id=${id}`)
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<h1 class="text-2xl md:text-3xl font-bold">(.*?)<\/h1>/s)?.[1] || "")
  if (!d.title) return null
  d.priceText = clean(html.match(/>Price<\/div>\s*<div class="font-semibold">(.*?)<\/div>/s)?.[1] || "")
  const { price, period } = parsePrice(d.priceText)
  d.price = price
  d.period = period
  d.type = clean(html.match(/>Type<\/div>\s*<div class="font-semibold">(.*?)<\/div>/s)?.[1] || "")
  d.category = clean(html.match(/>Category<\/div>\s*<div class="font-semibold">(.*?)<\/div>/s)?.[1] || "")
  d.locationText = clean(html.match(/>Location<\/div>\s*<div class="font-medium">(.*?)<\/div>/s)?.[1] || "")
  const descM = html.match(/<h3 class="text-lg font-semibold mb-2">Description<\/h3>\s*<div class="text-slate-700 whitespace-pre-line leading-relaxed">\s*([\s\S]*?)\s*<\/div>/)
  if (descM) {
    d.description = decodeHtml(descM[1]).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim()
  }
  const coverMatch = html.match(/<div class="border rounded-xl overflow-hidden mb-6">\s*<img src="([^"]+)"/)
  const coverUrl = coverMatch ? absUrl(coverMatch[1]) : null
  const thumbs = [...html.matchAll(/class="apl-thumb" data-img="([^"]+)"/g)].map(m => absUrl(m[1]))
  if (coverUrl && thumbs.length > 0) {
    const dedup = new Set<string>([coverUrl])
    const rest = thumbs.filter(u => !dedup.has(u))
    d.images = [coverUrl, ...rest]
  } else if (thumbs.length > 0) {
    d.images = thumbs
  } else if (coverUrl) {
    d.images = [coverUrl]
  } else {
    d.images = []
  }
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  agent.company = clean(html.match(/>Listing Agent<\/div>\s*<div class="font-semibold">\s*(.*?)\s*<\/div>/s)?.[1] || "")
  agent.phone = clean(html.match(/Phone number:<\/span>\s*<span class="font-medium">\s*(.*?)\s*<\/span>/s)?.[1] || "")
  agent.email = clean(html.match(/Email Address:<\/span>\s*<span class="font-medium">\s*(.*?)\s*<\/span>/s)?.[1] || "")
  agent.contactPerson = clean(html.match(/Contact Person:<\/span>\s*<span class="font-medium">\s*(.*?)\s*<\/span>/s)?.[1] || "")
  const photoM = html.match(/agent-photo-wrap[^"]*">\s*<img src="([^"]+)"/)
  agent.photo = absUrl(photoM?.[1] || "")
  d.agent = agent
  return d
}

async function scrapeStayCards(): Promise<Card[]> {
  const cards: Card[] = []
  const seen = new Set<number>()
  const html = await getWithRetry(`${OLD}/airbnb.php`)
  const blocks = html.match(/<article class="border rounded-xl overflow-hidden hover:shadow transition bg-white">([\s\S]*?)<\/article>/g) || []
  for (const b of blocks) {
    const idM = b.match(/stay\.php\?id=(\d+)/)
    if (!idM) continue
    const id = parseInt(idM[1])
    if (seen.has(id)) continue
    seen.add(id)
    const title = b.match(/<h3 class="font-semibold line-clamp-1">(.*?)<\/h3>/s)?.[1]
    const loc = b.match(/<p class="text-sm text-slate-600">(.*?)<\/p>/s)?.[1]
    const priceText = b.match(/font-semibold mt-1">(.*?)<\/p>/s)?.[1]
    const image = b.match(/<img src="([^"]+)"/)?.[1]
    const parts = loc ? loc.split("•").map(x => clean(x)) : []
    cards.push({
      id, title: clean(title || ""), town: parts[0], area: parts[1]?.replace(/Beds:\s*\d+/i, "").trim(),
      beds: loc?.match(/Beds:\s*(\d+)/i)?.[1], priceText: clean(priceText || ""), image: absUrl(image || ""),
    })
  }
  return cards
}

async function scrapeStayDetail(id: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/stay.php?id=${id}`)
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<h1 class="text-2xl md:text-3xl font-bold">(.*?)<\/h1>/s)?.[1] || "")
  if (!d.title) return null
  d.priceText = clean(html.match(/KES\s*[\d,]+(?:\/night)?/)?.[0] || "").replace(/"/g, "")
  const pills = [...html.matchAll(/<span class="meta-pill">([\s\S]*?)<\/span>/g)].map(m => clean(m[1]))
  d.beds = pills.find(p => /^\d+\s*beds?$/i.test(p))?.match(/\d+/)?.[0]
  const pricePill = pills.find(p => /^KES/i.test(p))
  if (pricePill) d.priceText = pricePill
  else if (pills.some(p => /price on request/i.test(p))) { d.price = null; d.period = "PER_NIGHT" }
  const locPill = pills.find(p => !/^(price on request|KES|\d+\s*beds?)/i.test(p))
  if (locPill) {
    const parts = locPill.split("•").map(x => x.trim())
    d.locationText = parts.join(" • ")
    d.type = "Shortlet"
  }
  const descM = html.match(/<p class="text-slate-700 leading-relaxed">([\s\S]*?)<\/p>/)
  if (descM) d.description = clean(descM[1])
  const stayCoverMatch = html.match(/<img src="([^"]+)"[^>]*class="w-full max-h-\[420px\] object-cover"/)
  const stayCover = stayCoverMatch ? absUrl(stayCoverMatch[1]) : null
  const stayThumbs = [...html.matchAll(/class="apl-thumb" data-img="([^"]+)"/g)].map(m => absUrl(m[1]))
  if (stayCover && stayThumbs.length > 0) {
    const dedup = new Set<string>([stayCover])
    d.images = [stayCover, ...stayThumbs.filter(u => !dedup.has(u))]
  } else if (stayThumbs.length > 0) {
    d.images = stayThumbs
  } else if (stayCover) {
    d.images = [stayCover]
  } else {
    d.images = []
  }
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  const nameM = html.match(/agent-company[^>]*>\s*([\s\S]*?)\s*<\/div>/)
  agent.company = clean(nameM?.[1] || "")
  const phoneM = html.match(/Phone number:<\/span>\s*([^<]+)/)
  if (phoneM) agent.phone = clean(phoneM[1])
  const emailM = html.match(/Email address:<\/span>\s*([^<]+)/)
  if (emailM) agent.email = clean(emailM[1])
  const personM = html.match(/contact-name[^>]*>\s*([\s\S]*?)\s*<\/span>/s)
  agent.contactPerson = clean(personM?.[1] || "")
  const photoM = html.match(/src="([^"]+)"[\s\S]{0,200}?alt="Contact Person Photo"/)
  agent.photo = absUrl(photoM?.[1] || "")
  d.agent = agent
  return d
}

async function scrapeLandCards(): Promise<Card[]> {
  const cards: Card[] = []
  for (let page = 1; page <= 40; page++) {
    const html = await getWithRetry(`${OLD}/land.php?page=${page}`)
    const blocks = html.match(/<article class="[^"]*apl-card[^"]*">([\s\S]*?)<\/article>/g) || []
    if (blocks.length === 0) break
    for (const b of blocks) {
      const idM = b.match(/land_single\.php\?id=(\d+)/)
      if (!idM) continue
      const id = parseInt(idM[1])
      const title = b.match(/<a class="apl-title"[^>]*>(.*?)<\/a>/s)?.[1]
      const sub = b.match(/<div class="apl-sub">([\s\S]*?)<\/div>/)?.[1]
      const desc = b.match(/<div class="apl-desc">([\s\S]*?)<\/div>/)?.[1]
      const priceText = b.match(/KES\s*[\d,]+(?:\.\d+)?/)?.[0]
      const status = b.match(/(Available|Sold|Pending|Rented|Booked)/i)?.[1]
      const image = b.match(/<img[^>]+src="([^"]+)"/)?.[1]
      const descClean = desc ? decodeHtml(desc).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim() : ""
      cards.push({
        id, title: clean(title || ""), location: clean(sub || ""),
        description: descClean, priceText: priceText || "", status,
        image: absUrl(image || ""),
      })
    }
  }
  return cards
}

async function scrapeLandDetail(id: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/land_single.php?id=${id}`)
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<h1 class="apl-title">\s*([\s\S]*?)\s*<\/h1>/s)?.[1] || "")
  if (!d.title) return null
  d.locationText = clean(html.match(/<div class="apl-sub">\s*([\s\S]*?)\s*<\/div>/s)?.[1] || "")
  d.priceText = html.match(/KES\s*[\d,]+(?:\.\d+)?/)?.[0] || ""
  const { price, period } = parsePrice(d.priceText)
  d.price = price
  d.period = period
  d.status = html.match(/(Available|Sold|Pending|Rented|Booked)/i)?.[1] || "Available"
  const detM = html.match(/<h3[^>]*>Property Details<\/h3>\s*<div[^>]*>([\s\S]*?)<\/div>/)
  if (detM) d.description = decodeHtml(detM[1]).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim()
  const landThumbsA = [...html.matchAll(/class="apl-thumb[^"]*"[^>]*data-img="([^"]+)"/g)].map(m => absUrl(m[1]))
  const landThumbsB = landThumbsA.length === 0 ? [...html.matchAll(/class="apl-thumb[^"]*"[^>]*>\s*<img[^>]+src="([^"]+)"/g)].map(m => absUrl(m[1])) : landThumbsA
  const landHeroMatch = html.match(/class="apl-hero[^"]*"[^>]*>\s*<img[^>]+src="([^"]+)"/)
  const landHero = landHeroMatch ? absUrl(landHeroMatch[1]) : null
  if (landHero && landThumbsB.length > 0) {
    const dedup = new Set<string>([landHero])
    d.images = [landHero, ...landThumbsB.filter(u => !dedup.has(u))]
  } else if (landThumbsB.length > 0) {
    d.images = landThumbsB
  } else if (landHero) {
    d.images = [landHero]
  } else {
    d.images = []
  }
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  agent.company = clean(html.match(/agent-company[^>]*>\s*([\s\S]*?)\s*<\/div>/s)?.[1] || "")
  agent.phone = clean(html.match(/<strong>Phone:<\/strong>[\s\S]*?tel:([^"]+)/)?.[1] || "")
  agent.email = clean(html.match(/<strong>Email:<\/strong>[\s\S]*?mailto:([^"]+)/)?.[1] || "")
  const personM = html.match(/contact-person-photo[^"]*"[^>]*src="([^"]+)"/)
  agent.photo = absUrl(personM?.[1] || "")
  const nameM = html.match(/contact-name[^>]*>\s*([\s\S]*?)\s*<\/div>/s)
  agent.contactPerson = clean(nameM?.[1] || "")
  d.agent = agent
  return d
}

async function scrapeFundiCards(): Promise<Card[]> {
  const html = await getWithRetry(`${OLD}/fundis.php`)
  const cards: Card[] = []
  const blocks = html.split('<div class="bg-white rounded-xl shadow hover:shadow-2xl transition overflow-hidden">')
  for (const b of blocks.slice(1)) {
    const idM = b.match(/fundi\.php\?id=(\d+)/)
    if (!idM) continue
    const id = parseInt(idM[1])
    const name = b.match(/<h2 class="font-semibold text-lg">([\s\S]*?)<\/h2>/)?.[1]
    const specialty = b.match(/<p class="text-slate-600">([\s\S]*?)<\/p>/)?.[1]
    const location = b.match(/<p class="text-slate-600 text-sm">([\s\S]*?)<\/p>/)?.[1]
    const photo = b.match(/<img src="([^"]+)"/)?.[1]
    cards.push({
      id, name: clean(name || ""), category: clean(specialty || ""),
      location: clean((location || "").replace(/[^\x20-\x7E]/g, "").trim()),
      photo: absUrl(photo || ""),
    })
  }
  return cards
}

async function scrapeFundiDetail(id: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/fundi.php?id=${id}`)
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/s)?.[1] || "")
  if (!d.title) return null
  const cover = html.match(/<img[^>]+src="([^"]+)"[^>]+class="w-full max-h-\[420px\]/)?.[1] || html.match(/class="w-full max-h-\[420px\] object-cover"[^>]+src="([^"]+)"/)?.[1]
  if (cover) d.images = [absUrl(cover)]
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  agent.contactPerson = d.title
  const phoneM = html.match(/Phone:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  if (phoneM) agent.phone = clean(phoneM[1])
  else {
    const altPhone = html.match(/tel:([^"]+)/)
    if (altPhone) agent.phone = altPhone[1]
  }
  const locM = html.match(/Location:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  if (locM) agent.company = clean(locM[1])
  const avatar = html.match(/<img[^>]+src="([^"]+)"[^>]+class="[^"]*w-16 h-16 rounded-full/)?.[1]
  if (avatar) agent.photo = absUrl(avatar)
  d.agent = agent
  return d
}

async function scrapeProviderCards(): Promise<Card[]> {
  const cards: Card[] = []
  const html = await getWithRetry(`${OLD}/services.php`)
  const blocks = html.match(/<article class="border rounded-xl overflow-hidden bg-white shadow-sm hover:shadow-md transition">([\s\S]*?)<\/article>/g) || []
  for (const b of blocks) {
    const idM = b.match(/provider_detail\.php\?user_id=(\d+)/)
    if (!idM) continue
    const name = b.match(/<h3 class="font-semibold text-base line-clamp-1">\s*(.*?)\s*<\/h3>/s)?.[1]
    const locP = b.match(/<p class="text-sm text-slate-600">\s*(.*?)\s*<\/p>/s)?.[1]
    const estateP = b.match(/<p class="text-xs text-slate-500">\s*(.*?)\s*<\/p>/s)?.[1]
    const catP = b.match(/bg-amber-100 text-amber-700">\s*(.*?)\s*<\/span>/s)?.[1]
    const contactP = b.match(/<p class="text-xs text-slate-400 mt-2">\s*(.*?)\s*<\/p>/s)?.[1]
    const tel = b.match(/tel:([^"]+)/)?.[1]
    const photoM = b.match(/background-image:url\('([^']+)'\)/)
    cards.push({
      id: parseInt(idM[1]), name: clean(name || ""), town: clean(locP || ""), estate: clean(estateP || ""),
      category: clean(catP || ""), area: clean((contactP || "").replace(/•.*$/, "")).trim(),
      phone: tel ? clean(tel) : "", photo: photoM ? absUrl(photoM[1]) : "",
    })
  }
  return cards
}

async function probeProvider(userId: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/provider_detail.php?user_id=${userId}`)
  if (!html.includes(">Name:</span>") || !html.includes("Provider Contact")) return null
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<span class="text-slate-500">Name:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  if (!d.title) return null
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  agent.company = clean(html.match(/<span class="text-slate-500">Company:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  agent.phone = clean(html.match(/<span class="text-slate-500">Phone:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  agent.contactPerson = d.title
  const locM = html.match(/Registered Location:<\/span>\s*<a class="font-medium"[^>]*>\s*([^<]+?)\s*<\/a>/s)
  if (locM) d.locationText = clean(locM[1])
  const estateM = html.match(/Estate:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  if (estateM) d.area = clean(estateM[1])
  const specM = html.match(/Specialty:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  if (specM) d.category = clean(specM[1])
  const photo = html.match(/alt="Provider photo"[^>]*src="([^"]+)"/)?.[1] || html.match(/src="([^"]+)"[^>]*alt="Provider photo"/)?.[1]
  if (photo) d.images = [absUrl(photo)]
  d.agent = agent
  return d
}

function range(start: number, end: number): number[] {
  const out: number[] = []
  for (let i = start; i <= end; i++) out.push(i)
  return out
}

async function scanMissing<T>(ids: number[], fetchFn: (id: number) => Promise<T | null>, report: Report, label: string): Promise<Map<number, T>> {
  const out = new Map<number, T>()
  await runMap(ids, DETAIL_CONCURRENCY, async (id) => {
    try {
      const r = await fetchFn(id)
      if (r) out.set(id, r)
    } catch (e) {
      report.errors.push(`${label}#${id}: ${e instanceof Error ? e.message : e}`)
    }
  })
  return out
}

async function scrapeProviderDetail(userId: number): Promise<Detail | null> {
  const html = await getWithRetry(`${OLD}/provider_detail.php?user_id=${userId}`)
  const d: Detail = { title: "", images: [] }
  d.title = clean(html.match(/<span class="text-slate-500">Name:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  if (!d.title) return null
  const agent = { company: "", phone: "", email: "", contactPerson: "", photo: "" }
  agent.company = clean(html.match(/<span class="text-slate-500">Company:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  agent.phone = clean(html.match(/<span class="text-slate-500">Phone:<\/span>\s*([^<]+)<\/div>/s)?.[1] || "")
  agent.contactPerson = d.title
  const locM = html.match(/Registered Location:<\/span>\s*<a class="font-medium"[^>]*>\s*([^<]+?)\s*<\/a>/s)
  if (locM) d.locationText = clean(locM[1])
  const estateM = html.match(/Estate:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  if (estateM) d.area = clean(estateM[1])
  const photo = html.match(/alt="Provider photo"[^>]*src="([^"]+)"/)?.[1] || html.match(/src="([^"]+)"[^>]*alt="Provider photo"/)?.[1]
  if (photo) d.images = [absUrl(photo)]
  d.agent = agent
  return d
}

/* ============================== sync ============================== */

interface Report {
  properties: Record<string, number>
  stays: Record<string, number>
  land: Record<string, number>
  fundis: Record<string, number>
  providers: Record<string, number>
  users: { created: number; matched: number }
  imagesUploaded: number
  imagesFailed: number
  duplicatesRemoved: number
  garbageServicesDeleted: number
  changes: string[]
  errors: string[]
}

function bump(stats: Record<string, number>, key: string) {
  stats[key] = (stats[key] || 0) + 1
}

function diffField(field: string, oldV: unknown, newV: unknown): string | null {
  const o = oldV === null || oldV === undefined || oldV === "" ? null : String(oldV)
  const n = newV === null || newV === undefined || newV === "" ? null : String(newV)
  if (o === n) return null
  return `${field}: ${o ?? "—"} → ${n ?? "—"}`
}

async function findUserByPhone(phone: string, report: Report): Promise<{ user: any; created: boolean } | null> {
  if (!phone) return null
  const variants = phoneVariants(phone)
  if (variants.length === 0) return null
  let user = await prisma.user.findFirst({
    where: { deletedAt: null, phone: { in: variants } },
  })
  if (user) { report.users.matched++; return { user, created: false } }
  const split = splitName("")
  const email = `migrated_user_${Date.now()}_${Math.floor(Math.random() * 10000)}@allpropertylink.com`
  user = await prisma.user.create({
    data: {
      email,
      passwordHash: bcrypt.hashSync("Migrate@123", 12),
      firstName: split.first,
      lastName: split.last,
      role: "AGENT",
      phone,
      phoneVerified: true,
      userTypes: ["AGENT"],
      primaryUserType: "AGENT",
      accountStatus: "ACTIVE",
      onboardingComplete: true,
      kycStatus: "NONE",
    },
  })
  report.users.created++
  return { user, created: true }
}

async function getOrCreateUser(opts: {
  name: string
  phone?: string
  email?: string
  userType: "AGENT" | "SERVICE_PROVIDER" | "FUNDI"
  location?: string
  company?: string
  contactPerson?: string
  category?: string
  photo?: string
  estate?: string
}, report: Report): Promise<{ user: any; created: boolean }> {
  const split = splitName(opts.name)
  let user: any = null
  // Phase 5b: match strength matters. Phone/email matches may backfill
  // blanks; NAME-ONLY matches must never write to the user row (that is
  // the machine that glued wrong people to wrong listings) and invented
  // emails are banned (blank stays blank).
  let strongMatch = false
  if (opts.phone) {
    const found = await findUserByPhone(opts.phone, report)
    if (found) { user = found.user; strongMatch = true }
  }
  if (!user && opts.email) {
    user = await prisma.user.findFirst({ where: { deletedAt: null, email: opts.email } })
    if (user) { report.users.matched++; strongMatch = true }
  }
  if (!user && opts.name) {
    user = await prisma.user.findFirst({
      where: {
        deletedAt: null,
        firstName: split.first,
        lastName: split.last,
        email: { not: { endsWith: "@example.com" } },
      },
    })
    if (user) report.users.matched++
  }
  if (user) {
    // Phase 5b: never stamp tag soup onto people. Listing-agent blobs from
    // the old pages sometimes arrive as raw HTML — those fills are skipped.
    const noHtml = (s: unknown): s is string => typeof s === "string" && !(s.includes("<") && s.includes(">"))
    const updates: Record<string, unknown> = {}
    if (strongMatch) {
      if (opts.company && noHtml(opts.company) && !user.companyName) updates.companyName = opts.company
      if (opts.contactPerson && noHtml(opts.contactPerson) && !user.contactPerson) updates.contactPerson = opts.contactPerson
      if (opts.category && !user.category) updates.category = opts.category
      if (opts.location && !user.location) updates.location = opts.location
      if (opts.photo && !user.avatar) updates.avatar = opts.photo
      if (opts.estate && !user.estateSubLocation) updates.estateSubLocation = opts.estate
    }
    if (Object.keys(updates).length) await prisma.user.update({ where: { id: user.id }, data: updates })
    return { user, created: false }
  }
  const email = opts.email || null
  user = await prisma.user.create({
    data: {
      email,
      passwordHash: bcrypt.hashSync("Migrate@123", 12),
      firstName: split.first,
      lastName: split.last,
      role: opts.userType === "AGENT" ? "AGENT" : "APPLICANT",
      phone: opts.phone || null,
      phoneVerified: !!opts.phone,
      avatar: opts.photo || null,
      userTypes: [opts.userType],
      primaryUserType: opts.userType as any,
      location: opts.location || null,
      companyName: opts.company || null,
      contactPerson: opts.contactPerson || null,
      category: opts.category || null,
      estateSubLocation: opts.estate || null,
      accountStatus: "ACTIVE",
      onboardingComplete: true,
      kycStatus: "NONE",
    },
  })
  report.users.created++
  return { user, created: true }
}

async function findMigrated(type: "prop" | "airbnb" | "land", oldId: number) {
  const rows = await prisma.property.findMany({
    where: { slug: { startsWith: `migrated-${type}-${oldId}-` }, deletedAt: null },
    orderBy: { createdAt: "asc" },
  })
  return rows
}

async function ensureCategory(name: string, type: string): Promise<string> {
  const slug = slugify(name) || "general"
  let cat = await prisma.serviceCategory.findUnique({ where: { slug } })
  if (cat) return cat.id
  // Taxonomy routing: known specialty labels resolve to their canonical shelf
  // (alias-aware) instead of spawning a duplicate; true strays collect under
  // the Other root instead of sprawling top-level.
  try {
    const { sanitizeSpecialtyCode, canonicalCode, categorySlugForSpecialty } =
      await import("../../lib/service-taxonomy");
    const code = canonicalCode(sanitizeSpecialtyCode(name));
    const taxSlug = categorySlugForSpecialty(code);
    if (taxSlug && taxSlug !== slug) {
      const taxCat = await prisma.serviceCategory.findUnique({ where: { slug: taxSlug } });
      if (taxCat) return taxCat.id;
    }
  } catch { /* taxonomy optional — fall through to legacy behavior */ }
  const otherRoot = await prisma.serviceCategory.findUnique({ where: { slug: "other-services" } });
  cat = await prisma.serviceCategory.create({
    data: { name, slug, type, ...(otherRoot ? { parentId: otherRoot.id } : {}) },
  });
  return cat.id
}

const FUNDI_CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/plumb/i, "plumbing"],
  [/electr/i, "electrical"],
  [/carpent|wood|joiner/i, "carpentry"],
  [/paint|spray|panel/i, "painting"],
  [/weld|fabricat/i, "welding"],
  [/mason|tile|build/i, "masonry"],
  [/roof/i, "roofing"],
  [/ceiling/i, "ceiling-works"],
  [/repair|fix/i, "general-repair"],
  [/mechanic|auto/i, "auto-mechanic-general"],
  [/security/i, "security"],
  [/clean/i, "cleaning"],
  [/landscap|garden/i, "landscaping"],
  [/event|mc|decor|dj/i, "dj"],
  [/phone|mobile|electronics|electronics/i, "electrical"],
]

async function categoryIdForFundi(specialty: string): Promise<string> {
  for (const [re, slug] of FUNDI_CATEGORY_KEYWORDS) {
    if (re.test(specialty)) {
      const existing = await prisma.serviceCategory.findUnique({ where: { slug } })
      if (existing) return existing.id
    }
  }
  return ensureCategory(specialty.trim() || "General Fundi", "FUNDI")
}

async function syncProperty(card: Card, detail: Detail, report: Report) {
  const rows = await findMigrated("prop", card.id)
  const images = detail.images.length > 0
    ? await uploadMany(detail.images, "properties", 2, report)
    : null
  const purpose = purposeFromType(detail.type || card.badge || "")
  const pType = propertyTypeFromCategory(detail.category || card.title || "")
  const parts = (detail.locationText || `${card.town || ""} • ${card.area || ""} • ${card.estate || ""}`).split("•").map(x => clean(x))
  const city = parts[0] || card.town || ""
  const region = parts[1] || parts[0] || ""
  const address = [city, parts[1], parts[2]].filter(Boolean).join(", ")
  const description = detail.description || card.title
  const title = detail.title || card.title

  let agentId: string | null = null
  const agentName = detail.agent?.contactPerson || detail.agent?.company || ""
  if (detail.agent && (detail.agent.phone || detail.agent.email || agentName)) {
    const res = await getOrCreateUser({
      name: agentName || detail.agent.company || "Old Site Agent",
      phone: detail.agent.phone || undefined,
      email: detail.agent.email || undefined,
      userType: "AGENT",
      location: city,
      company: detail.agent.company || undefined,
      contactPerson: detail.agent.contactPerson || undefined,
      photo: detail.agent.photo || undefined,
    }, report)
    agentId = res.user.id
  }

  const coverImage = images && images.length > 0 ? images[0] : null
  const data: Record<string, unknown> = {
    title, description,
    price: detail.price === null ? null : detail.price,
    pricePeriod: detail.period || "TOTAL",
    listingPurpose: purpose,
    propertyType: pType,
    subType: clean(detail.category || "") || null,
    address, city, region,
    bedrooms: detail.beds ? parseInt(detail.beds) : undefined,
    images: images ?? undefined,
    coverImage: coverImage ?? undefined,
    agentId,
    moderationStatus: "APPROVED",
    isPublished: true,
  }
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k]

  if (rows.length === 0) {
    const slug = `migrated-prop-${card.id}-${Date.now()}-${Math.floor(Math.random() * 100000)}`
    await prisma.property.create({ data: { ...data, slug } as any })
    bump(report.properties, "created")
    return
  }
  const existing = rows[0]
  for (let i = 1; i < rows.length; i++) {
    await prisma.property.update({ where: { id: rows[i].id }, data: { deletedAt: new Date() } })
    report.duplicatesRemoved++
  }
  const changes: string[] = []
  const check = (field: string, oldV: unknown, newV: unknown) => {
    const d = diffField(field, oldV, newV)
    if (d) changes.push(`prop#${card.id} ${d}`)
  }
  check("title", existing.title, title)
  check("price", existing.price, data.price)
  check("pricePeriod", existing.pricePeriod, data.pricePeriod)
  check("listingPurpose", existing.listingPurpose, data.listingPurpose)
  check("propertyType", existing.propertyType, data.propertyType)
  check("subType", existing.subType, data.subType)
  check("address", existing.address, data.address)
  check("city", existing.city, data.city)
  check("region", existing.region, data.region)
  check("description", existing.description, data.description)
  const oldImgs = (existing.images as string[]) || []
  if (images && images.length !== oldImgs.length) changes.push(`prop#${card.id} images: ${oldImgs.length} → ${images.length}`)
  if (existing.agentId !== agentId) changes.push(`prop#${card.id} agentId changed`)

  if (changes.length > 0) {
    await prisma.property.update({ where: { id: existing.id }, data: { ...data } as any })
    report.changes.push(...changes)
    bump(report.properties, "updated")
  } else {
    bump(report.properties, "noChange")
  }
}

async function syncStay(card: Card, detail: Detail, report: Report) {
  const rows = await findMigrated("airbnb", card.id)
  const images = detail.images.length > 0
    ? await uploadMany(detail.images, "properties", 2, report)
    : null
  const parts = (detail.locationText || `${card.town || ""} • ${card.area || ""}`).split("•").map(x => clean(x))
  const city = parts[0] || card.town || ""
  const region = parts[1] || city
  const address = parts.filter(Boolean).join(", ")
  const title = detail.title || card.title || ""
  const pType = /villa|house|bedsitter|studio/i.test(title) ? "HOUSE" : "APARTMENT"
  const description = (detail.description || `Short-term stay in ${city}.`) as string

  let agentId: string | null = null
  const agentName = detail.agent?.contactPerson || detail.agent?.company || ""
  if (detail.agent && (detail.agent.phone || detail.agent.email || agentName)) {
    const res = await getOrCreateUser({
      name: agentName || detail.agent.company || "Old Site Agent",
      phone: detail.agent.phone || undefined,
      email: detail.agent.email || undefined,
      userType: "AGENT",
      location: city,
      company: detail.agent.company || undefined,
      contactPerson: detail.agent.contactPerson || undefined,
      photo: detail.agent.photo || undefined,
    }, report)
    agentId = res.user.id
  }

  const coverImage = images && images.length > 0 ? images[0] : null
  const data: Record<string, unknown> = {
    title, description,
    price: detail.price === null ? null : detail.price,
    pricePeriod: detail.period || "PER_NIGHT",
    listingPurpose: "FOR_RENT_SHORT_TERM",
    propertyType: pType,
    subType: "Shortlet",
    address, city, region,
    bedrooms: detail.beds ? parseInt(detail.beds) : undefined,
    images: images ?? undefined,
    coverImage: coverImage ?? undefined,
    agentId,
    moderationStatus: "APPROVED",
    isPublished: true,
  }
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k]

  if (rows.length === 0) {
    const slug = `migrated-airbnb-${card.id}-${Date.now()}-${Math.floor(Math.random() * 100000)}`
    await prisma.property.create({ data: { ...data, slug } as any })
    bump(report.stays, "created")
    return
  }
  const existing = rows[0]
  for (let i = 1; i < rows.length; i++) {
    await prisma.property.update({ where: { id: rows[i].id }, data: { deletedAt: new Date() } })
    report.duplicatesRemoved++
  }
  const changes: string[] = []
  const check = (field: string, oldV: unknown, newV: unknown) => {
    const d = diffField(field, oldV, newV)
    if (d) changes.push(`stay#${card.id} ${d}`)
  }
  check("title", existing.title, title)
  check("price", existing.price, data.price)
  check("pricePeriod", existing.pricePeriod, data.pricePeriod)
  check("address", existing.address, data.address)
  check("city", existing.city, data.city)
  check("region", existing.region, data.region)
  check("description", existing.description, data.description)
  check("bedrooms", existing.bedrooms, data.bedrooms)
  const oldImgs = (existing.images as string[]) || []
  if (images && images.length !== oldImgs.length) changes.push(`stay#${card.id} images: ${oldImgs.length} → ${images.length}`)
  if (existing.agentId !== agentId) changes.push(`stay#${card.id} agentId changed`)

  if (changes.length > 0) {
    await prisma.property.update({ where: { id: existing.id }, data: { ...data } as any })
    report.changes.push(...changes)
    bump(report.stays, "updated")
  } else {
    bump(report.stays, "noChange")
  }
}

async function syncLand(card: Card, detail: Detail, report: Report) {
  const rows = await findMigrated("land", card.id)
  const images = detail.images.length > 0
    ? await uploadMany(detail.images, "properties", 2, report)
    : null
  const location = detail.locationText || card.location || ""
  const parts = location.split("•").map(x => clean(x))
  const city = parts[0] || ""
  const region = parts[1] || city
  const address = parts.filter(Boolean).join(", ")
  const title = detail.title || card.title
  const description = detail.description || card.description || title
  const status = landStatus(detail.status || card.status || "")

  let agentId: string | null = null
  const agentName = detail.agent?.contactPerson || detail.agent?.company || ""
  if (detail.agent && (detail.agent.phone || detail.agent.email || agentName)) {
    const res = await getOrCreateUser({
      name: agentName || detail.agent.company || "Old Site Agent",
      phone: detail.agent.phone || undefined,
      email: detail.agent.email || undefined,
      userType: "AGENT",
      location: city,
      company: detail.agent.company || undefined,
      contactPerson: detail.agent.contactPerson || undefined,
      photo: detail.agent.photo || undefined,
    }, report)
    agentId = res.user.id
  }

  const coverImage = images && images.length > 0 ? images[0] : null
  const data: Record<string, unknown> = {
    title, description,
    price: detail.price === null ? null : detail.price,
    pricePeriod: detail.period || "TOTAL",
    listingPurpose: "FOR_SALE",
    propertyType: "LAND",
    subType: "Land",
    address, city, region,
    status,
    images: images ?? undefined,
    coverImage: coverImage ?? undefined,
    agentId,
    moderationStatus: "APPROVED",
    isPublished: true,
  }
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k]

  if (rows.length === 0) {
    const slug = `migrated-land-${card.id}-${Date.now()}-${Math.floor(Math.random() * 100000)}`
    await prisma.property.create({ data: { ...data, slug } as any })
    bump(report.land, "created")
    return
  }
  const existing = rows[0]
  for (let i = 1; i < rows.length; i++) {
    await prisma.property.update({ where: { id: rows[i].id }, data: { deletedAt: new Date() } })
    report.duplicatesRemoved++
  }
  const changes: string[] = []
  const check = (field: string, oldV: unknown, newV: unknown) => {
    const d = diffField(field, oldV, newV)
    if (d) changes.push(`land#${card.id} ${d}`)
  }
  check("title", existing.title, title)
  check("price", existing.price, data.price)
  check("address", existing.address, data.address)
  check("city", existing.city, data.city)
  check("region", existing.region, data.region)
  check("description", existing.description, data.description)
  check("status", existing.status, data.status)
  const oldImgs = (existing.images as string[]) || []
  if (images && images.length !== oldImgs.length) changes.push(`land#${card.id} images: ${oldImgs.length} → ${images.length}`)
  if (existing.agentId !== agentId) changes.push(`land#${card.id} agentId changed`)

  if (changes.length > 0) {
    await prisma.property.update({ where: { id: existing.id }, data: { ...data } as any })
    report.changes.push(...changes)
    bump(report.land, "updated")
  } else {
    bump(report.land, "noChange")
  }
}

async function syncFundi(card: Card, detail: Detail, report: Report) {
  const specialty = card.category || "General Fundi"
  const name = detail.title || card.name || ""
  const phone = detail.agent?.phone || card.phone || ""
  const location = detail.agent?.company || card.location || ""
  const title = `${specialty} Services by ${name}`

  const res = await getOrCreateUser({
    name,
    phone: phone || undefined,
    userType: "SERVICE_PROVIDER",
    location: location || undefined,
    category: specialty,
    contactPerson: name,
    photo: detail.agent?.photo || undefined,
  }, report)
  const userId = res.user.id
  const categoryId = await categoryIdForFundi(specialty)

  const photo = detail.agent?.photo || card.photo || ""
  let images: string[] | null = null
  if (photo) {
    const uploaded = await downloadToLocal(photo, "services")
    report.imagesUploaded++
    images = [uploaded || photo]
  }

  const existing = await prisma.serviceListing.findFirst({
    where: { userId },
  })
  const data = {
    title,
    description: `${specialty} services offered by ${name}. Contact ${phone || "via the platform"} for inquiries.`,
    price: null,
    categoryId,
    location: location || null,
    city: location || null,
    region: location || null,
    images: images ?? undefined,
    moderationStatus: "APPROVED",
  }
  for (const k of Object.keys(data)) if ((data as any)[k] === undefined) delete (data as any)[k]

  if (existing) {
    await prisma.serviceListing.update({ where: { id: existing.id }, data: data as any })
    bump(report.fundis, "updated")
  } else {
    await prisma.serviceListing.create({ data: { ...data, userId } as any })
    bump(report.fundis, "created")
  }
}

async function syncProvider(card: Card, detail: Detail, report: Report) {
  const name = detail.title || card.name || ""
  const phone = detail.agent?.phone || card.phone || ""
  const location = detail.locationText || card.town || ""
  const estate = detail.area || card.estate || ""
  const category = card.category || detail.category || "General Fundi"
  const contactPerson = card.area || name

  const res = await getOrCreateUser({
    name,
    phone: phone || undefined,
    userType: "SERVICE_PROVIDER",
    location: location || undefined,
    company: detail.agent?.company || undefined,
    category,
    contactPerson,
    photo: detail.images[0] || card.photo || undefined,
    estate: estate || undefined,
  }, report)
  const userId = res.user.id
  const categoryId = await ensureCategory(category, "SERVICE_PROVIDER")

  let images: string[] | null = null
  const photo = detail.images[0] || card.photo || ""
  if (photo) {
    const uploaded = await downloadToLocal(photo, "services")
    report.imagesUploaded++
    images = [uploaded || photo]
  }

  const existing = await prisma.serviceListing.findFirst({
    where: { userId },
  })
  const data = {
    title: name,
    description: `${category} services. Contact ${contactPerson}${phone ? ` at ${phone}` : ""}.`,
    price: null,
    categoryId,
    location: estate || location || null,
    city: location || null,
    region: location || null,
    images: images ?? undefined,
    moderationStatus: "APPROVED",
  }
  for (const k of Object.keys(data)) if ((data as any)[k] === undefined) delete (data as any)[k]

  if (existing) {
    await prisma.serviceListing.update({ where: { id: existing.id }, data: data as any })
    bump(report.providers, "updated")
  } else {
    await prisma.serviceListing.create({ data: { ...data, userId } as any })
    bump(report.providers, "created")
  }
}

async function deleteGarbageServices(report: Report) {
  const garbage = await prisma.serviceListing.findMany({
    where: { title: "Service" },
    select: { id: true },
  })
  for (const g of garbage) {
    await prisma.serviceListing.delete({ where: { id: g.id } })
    report.garbageServicesDeleted++
  }
}

async function runMap<T, R>(items: T[], concurrency: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let i = 0
  const worker = async () => {
    while (i < items.length) {
      const idx = i++
      results[idx] = await fn(items[idx], idx)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, () => worker()))
  return results
}

/* ============================== route ============================== */

router.post("/", requireAdmin, async (req: Request, res: Response) => {
  const report: Report = {
    properties: {}, stays: {}, land: {}, fundis: {}, providers: {},
    users: { created: 0, matched: 0 },
    imagesUploaded: 0, imagesFailed: 0,
    duplicatesRemoved: 0, garbageServicesDeleted: 0,
    changes: [], errors: [],
  }
  const startedAt = Date.now()
  const body = (req.body || {}) as {
    properties?: { card: Card; detail: Detail }[]
    stays?: { card: Card; detail: Detail }[]
    land?: { card: Card; detail: Detail }[]
    fundis?: { card: Card; detail: Detail }[]
    providers?: { card: Card; detail: Detail }[]
    finalize?: boolean
  }
  const fromDump = !!body.properties || !!body.stays || !!body.land || !!body.fundis || !!body.providers
  try {
    console.log(`[SYNC-OLD] Starting old-site re-sync (${fromDump ? "from dump" : "live scrape"})…`)

    if (body.finalize) {
      const keep = new Set<number>()
      for (const arr of [body.properties, body.stays, body.land]) {
        if (arr) for (const { card } of arr) keep.add(card.id)
      }
      const stale: { id: string; slug: string }[] = []
      for (const [type, prefix] of [["prop", "migrated-prop-"], ["airbnb", "migrated-airbnb-"], ["land", "migrated-land-"]] as const) {
        const rows = await prisma.property.findMany({
          where: { slug: { startsWith: prefix }, deletedAt: null },
          select: { id: true, slug: true },
        })
        for (const r of rows) {
          const m = r.slug.match(new RegExp(`^${prefix}(\\d+)-`))
          if (!m) continue
          const oldId = parseInt(m[1])
          if (!keep.has(oldId)) stale.push(r)
        }
      }
      report.duplicatesRemoved = stale.length
      for (const s of stale) {
        await prisma.property.update({ where: { id: s.id }, data: { deletedAt: new Date() } })
        report.changes.push(`stale-deleted ${s.slug}`)
      }
      await invalidateCache("properties", "services")
      const elapsed = Math.round((Date.now() - startedAt) / 1000)
      console.log(`[SYNC-OLD] Finalize done in ${elapsed}s — stale deleted: ${stale.length}`)
      res.json({ success: true, elapsedSeconds: elapsed, report })
      return
    }

    /* properties: cards + id-range scan for gaps/newer */
    let propAll: { card: Card; detail: Detail }[] = []
    if (body.properties) {
      propAll = body.properties
    } else if (fromDump) {
      console.log("[SYNC-OLD] skipping properties (dump mode, section not provided)")
    } else {
      const propCards = await scrapePropertyCards()
      const propIds = new Set(propCards.map(c => c.id))
      const propScanned = await scanMissing(range(1, 320).filter(id => !propIds.has(id)), scrapePropertyDetail, report, "property")
      for (const c of propCards) {
        try {
          const detail = await scrapePropertyDetail(c.id)
          if (detail) propAll.push({ card: c, detail })
          else bump(report.properties, "failed")
        } catch (e) {
          report.errors.push(`property#${c.id}: ${e instanceof Error ? e.message : e}`)
          bump(report.properties, "failed")
        }
      }
      for (const [id, detail] of propScanned) propAll.push({ card: { id, title: detail.title }, detail })
    }
    for (const { card, detail } of propAll) {
      await syncProperty(card, detail, report)
    }

    /* stays: cards + id-range scan */
    let stayAll: { card: Card; detail: Detail }[] = []
    if (body.stays) {
      stayAll = body.stays
    } else if (fromDump) {
      console.log("[SYNC-OLD] skipping stays (dump mode, section not provided)")
    } else {
      const stayCards = await scrapeStayCards()
      const stayIds = new Set(stayCards.map(c => c.id))
      const stayScanned = await scanMissing(range(1, 150).filter(id => !stayIds.has(id)), scrapeStayDetail, report, "stay")
      for (const c of stayCards) {
        try {
          const detail = await scrapeStayDetail(c.id)
          if (detail) stayAll.push({ card: c, detail })
          else bump(report.stays, "failed")
        } catch (e) {
          report.errors.push(`stay#${c.id}: ${e instanceof Error ? e.message : e}`)
          bump(report.stays, "failed")
        }
      }
      for (const [id, detail] of stayScanned) stayAll.push({ card: { id, title: detail.title }, detail })
    }
    for (const { card, detail } of stayAll) {
      await syncStay(card, detail, report)
    }

    /* land: cards + id-range scan */
    let landAll: { card: Card; detail: Detail }[] = []
    if (body.land) {
      landAll = body.land
    } else if (fromDump) {
      console.log("[SYNC-OLD] skipping land (dump mode, section not provided)")
    } else {
      const landCards = await scrapeLandCards()
      const landIds = new Set(landCards.map(c => c.id))
      const landScanned = await scanMissing(range(1, 80).filter(id => !landIds.has(id)), scrapeLandDetail, report, "land")
      for (const c of landCards) {
        try {
          const detail = await scrapeLandDetail(c.id)
          if (detail) landAll.push({ card: c, detail })
          else bump(report.land, "failed")
        } catch (e) {
          report.errors.push(`land#${c.id}: ${e instanceof Error ? e.message : e}`)
          bump(report.land, "failed")
        }
      }
      for (const [id, detail] of landScanned) landAll.push({ card: { id, title: detail.title }, detail })
    }
    for (const { card, detail } of landAll) {
      await syncLand(card, detail, report)
    }

    /* fundis: single list page */
    let fundiAll: { card: Card; detail: Detail }[] = []
    if (body.fundis) {
      fundiAll = body.fundis
    } else if (fromDump) {
      console.log("[SYNC-OLD] skipping fundis (dump mode, section not provided)")
    } else {
      const fundiCards = await scrapeFundiCards()
      for (const c of fundiCards) {
        try {
          const detail = await scrapeFundiDetail(c.id)
          if (detail) fundiAll.push({ card: c, detail })
          else bump(report.fundis, "failed")
        } catch (e) {
          report.errors.push(`fundi#${c.id}: ${e instanceof Error ? e.message : e}`)
          bump(report.fundis, "failed")
        }
      }
    }
    for (const { card, detail } of fundiAll) {
      await syncFundi(card, detail, report)
    }

    /* providers: visible cards + full user-id scan (services.php pagination is broken) */
    let providerAll: { card: Card; detail: Detail }[] = []
    if (body.providers) {
      providerAll = body.providers
    } else if (fromDump) {
      console.log("[SYNC-OLD] skipping providers (dump mode, section not provided)")
    } else {
      const providerCards = await scrapeProviderCards()
      const providerIds = new Set(providerCards.map(c => c.id))
      const providerScanned = await scanMissing(range(1, 700).filter(id => !providerIds.has(id)), probeProvider, report, "provider")
      for (const c of providerCards) {
        try {
          const detail = await scrapeProviderDetail(c.id)
          if (detail) providerAll.push({ card: c, detail })
          else bump(report.providers, "failed")
        } catch (e) {
          report.errors.push(`provider#${c.id}: ${e instanceof Error ? e.message : e}`)
          bump(report.providers, "failed")
        }
      }
      for (const [id, detail] of providerScanned) {
        providerAll.push({ card: { id, name: detail.title, area: detail.area }, detail })
      }
    }
    for (const { card, detail } of providerAll) {
      await syncProvider(card, detail, report)
    }

    await deleteGarbageServices(report)
    await invalidateCache("properties", "services")

    report.properties.found = (body.properties || propAll).length
    report.stays.found = (body.stays || stayAll).length
    report.land.found = (body.land || landAll).length
    report.fundis.found = (body.fundis || fundiAll).length
    report.providers.found = (body.providers || providerAll).length

    const elapsed = Math.round((Date.now() - startedAt) / 1000)
    console.log(`[SYNC-OLD] Done in ${elapsed}s — props ${JSON.stringify(report.properties)} stays ${JSON.stringify(report.stays)} land ${JSON.stringify(report.land)} fundis ${JSON.stringify(report.fundis)} providers ${JSON.stringify(report.providers)}`)
    res.json({ success: true, elapsedSeconds: elapsed, report })
  } catch (error: any) {
    console.error("[SYNC-OLD] Failed:", error)
    res.status(500).json({ error: error.message, elapsedSeconds: Math.round((Date.now() - startedAt) / 1000), report })
  }
})

export default router
