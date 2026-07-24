export function extractPublicId(url: string): string | null {
  if (!url) return null
  const match = url.match(/\/v\d+\/(.+?)\.(jpg|jpeg|png|gif|webp|pdf)/)
  return match ? match[1] : null
}
