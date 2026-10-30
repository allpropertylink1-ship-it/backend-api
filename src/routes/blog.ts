import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { config } from "../config"
import { rateLimitMiddleware } from "../middleware/rate-limit"

const router = Router()

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** GET /api/blog/posts — ?category=, ?search=, ?featured=, ?page=, ?limit=, ?cursor= */
router.get("/posts", async (_req: Request, res: Response) => {
  try {
    const { category, search, featured, page = "1", limit = "12", cursor } = _req.query
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
    const limitNum = Math.min(50, Math.max(1, parseInt(String(limit), 10) || 12))
    const skip = (pageNum - 1) * limitNum
    const cursorDate = cursor && typeof cursor === "string" ? new Date(cursor) : null

    if (cursorDate && isNaN(cursorDate.getTime())) {
      res.status(400).json({ error: "cursor must be a valid ISO date string" })
      return
    }

    const hasSearch = search && typeof search === "string" && search.trim()

    if (hasSearch) {
      // Full-text search via PostgreSQL to_tsvector/plainto_tsquery (no schema migration needed)
      const term = String(search).trim()
      let query = `
        SELECT bp."id", bp."slug", bp."title", bp."excerpt", bp."content", bp."coverImage", bp."coverImageAlt",
               bp."authorId", bp."authorName", bp."authorAvatar", bp."categoryId", bp."status", bp."seoTitle",
               bp."seoDescription", bp."readTime", bp."viewCount", bp."featured", bp."deletedAt", bp."publishedAt",
               bp."previewToken", bp."previewExpires", bp."createdAt", bp."updatedAt",
               bc."id" as "category.id", bc."name" as "category.name", bc."slug" as "category.slug", bc."color" as "category.color",
               bc."description" as "category.description", bc."createdAt" as "category.createdAt", bc."updatedAt" as "category.updatedAt"
        FROM "blog_posts" bp
        LEFT JOIN "blog_categories" bc ON bp."categoryId" = bc."id"
        WHERE bp."status" = 'PUBLISHED' AND bp."deletedAt" IS NULL AND bp."publishedAt" <= NOW()`
      const params: unknown[] = []
      let pIdx = 1

      if (category && typeof category === "string") {
        query += ` AND bc."slug" = $${pIdx++}`
        params.push(category)
      }

      if (featured === "true") {
        query += ` AND bp."featured" = true`
      }

      query += ` AND to_tsvector('english', coalesce(bp."title", '') || ' ' || coalesce(bp."excerpt", '') || ' ' || coalesce(bp."content", ''))) @@ plainto_tsquery('english', $${pIdx++})`
      params.push(term)

      query += ` ORDER BY bp."publishedAt" DESC LIMIT $${pIdx++} OFFSET $${pIdx++}`
      params.push(limitNum, skip)

      const countQuery = `
        SELECT COUNT(*) FROM "blog_posts" bp
        LEFT JOIN "blog_categories" bc ON bp."categoryId" = bc."id"
        WHERE bp."status" = 'PUBLISHED' AND bp."deletedAt" IS NULL AND bp."publishedAt" <= NOW()
      `
      const countParams: unknown[] = []
      let cIdx = 1
      let countSql = countQuery
      if (category && typeof category === "string") {
        countSql += ` AND bc."slug" = $${cIdx++}`
        countParams.push(category)
      }
      if (featured === "true") {
        countSql += ` AND bp."featured" = true`
      }
      countSql += ` AND to_tsvector('english', coalesce(bp."title", '') || ' ' || coalesce(bp."excerpt", '') || ' ' || coalesce(bp."content", ''))) @@ plainto_tsquery('english', $${cIdx++})`
      countParams.push(term)

      const [rows, countResult] = await Promise.all([
        prisma.$queryRawUnsafe(query, ...params),
        prisma.$queryRawUnsafe(countSql, ...countParams),
      ])

      const posts = rows as any[]
      const total = Number((countResult as any[])[0].count)

      res.json({
        posts,
        total,
        page: pageNum,
        pageSize: limitNum,
        totalPages: Math.ceil(total / limitNum),
      })
      return
    }

    // Non-search path: existing Prisma query
    const where: Record<string, unknown> = {
      status: "PUBLISHED",
      deletedAt: null,
      publishedAt: { lte: new Date() },
    }

    if (category && typeof category === "string") {
      where.category = { slug: category }
    }

    if (featured === "true") {
      where.featured = true
    }

    // Cursor-based pagination (optional alternative to page/skip)
    if (cursorDate) {
      where.publishedAt = { lte: new Date(), lt: cursorDate }
    }

    const posts = await prisma.blogPost.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      ...(cursorDate ? {} : { skip }),
      take: limitNum,
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        coverImage: true,
        coverImageAlt: true,
        authorName: true,
        authorAvatar: true,
        categoryId: true,
        category: { select: { id: true, name: true, slug: true, color: true } },
        readTime: true,
        viewCount: true,
        featured: true,
        deletedAt: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    const total = await prisma.blogPost.count({ where })

    const nextCursor = posts.length === limitNum && posts[limitNum - 1]?.publishedAt
      ? posts[limitNum - 1].publishedAt
      : null

    res.json({
      posts,
      total,
      page: pageNum,
      pageSize: limitNum,
      totalPages: Math.ceil(total / limitNum),
      nextCursor,
    })
    return
  } catch (error) {
    console.error("[BLOG/POSTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/posts/:slug/comments — approved comments for a post */
router.get("/posts/:slug/comments", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug)
    const post = await prisma.blogPost.findUnique({
      where: { slug },
      select: { id: true },
    })
    if (!post) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    const comments = await prisma.blogComment.findMany({
      where: { postId: post.id, status: "APPROVED" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, authorName: true, authorEmail: true, content: true, status: true,
        parentId: true, createdAt: true, updatedAt: true,
      },
    })

    res.json({ comments })
  } catch (error) {
    console.error("[BLOG/COMMENTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/featured — featured posts */
router.get("/featured", async (_req: Request, res: Response) => {
  try {
    const posts = await prisma.blogPost.findMany({
      where: {
        status: "PUBLISHED",
        deletedAt: null,
        publishedAt: { lte: new Date() },
        featured: true,
        OR: [
          { featuredUntil: null },
          { featuredUntil: { gte: new Date() } },
        ],
      },
      orderBy: { featuredUntil: "desc" },
      take: 6,
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        coverImage: true,
        coverImageAlt: true,
        authorName: true,
        category: { select: { id: true, name: true, slug: true, color: true } },
        readTime: true,
        publishedAt: true,
      },
    })
    res.json({ posts })
  } catch (error) {
    console.error("[BLOG/FEATURED]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/categories — all categories with post counts */
router.get("/categories", async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.blogCategory.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        color: true,
        _count: { select: { posts: { where: { status: "PUBLISHED", deletedAt: null } } } },
      },
    })
    res.json({ categories, total: categories.length })
  } catch (error) {
    console.error("[BLOG/CATEGORIES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/posts/:slug — single published post; increments viewCount */
router.get("/:slug", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug)
    const post = await prisma.blogPost.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        content: true,
        coverImage: true,
        coverImageAlt: true,
        authorId: true,
        authorName: true,
        authorAvatar: true,
        categoryId: true,
        category: { select: { id: true, name: true, slug: true, color: true } },
        status: true,
        seoTitle: true,
        seoDescription: true,
        readTime: true,
        viewCount: true,
        featured: true,
        deletedAt: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    if (!post || post.status !== "PUBLISHED" || post.deletedAt !== null || (post.publishedAt && post.publishedAt > new Date())) {
      // Check for a slug redirect before returning 404 (canonical slug changed)
      const redirect = await prisma.blogSlugRedirect.findUnique({ where: { fromSlug: slug } })
      if (redirect) {
        const targetPost = await prisma.blogPost.findUnique({
          where: { id: redirect.postId },
          select: { slug: true },
        })
        if (targetPost) {
          res.redirect(308, `/api/blog/posts/${targetPost.slug}`)
          return
        }
      }
      res.status(404).json({ error: "Post not found" })
      return
    }

    const updated = await prisma.blogPost.update({
      where: { id: post.id },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    })

    res.json({ post: { ...post, viewCount: updated.viewCount } })
  } catch (error) {
    console.error("[BLOG/POST]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/preview/:token — draft preview by secret token (no auth) */
router.get("/preview/:token", rateLimitMiddleware({ max: 30, windowMs: 60000, name: "blog-preview" }), async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token)
    const post = await prisma.blogPost.findUnique({
      where: { previewToken: token },
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        content: true,
        coverImage: true,
        coverImageAlt: true,
        authorId: true,
        authorName: true,
        authorAvatar: true,
        categoryId: true,
        category: { select: { id: true, name: true, slug: true, color: true } },
        status: true,
        seoTitle: true,
        seoDescription: true,
        readTime: true,
        viewCount: true,
        featured: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
        previewExpires: true,
        deletedAt: true,
      },
    })

    if (!post) {
      res.status(404).json({ error: "Preview link not found" })
      return
    }
    if (post.deletedAt !== null) {
      res.status(404).json({ error: "Preview link not found" })
      return
    }
    if (!post.previewExpires || post.previewExpires <= new Date()) {
      res.status(410).json({ error: "Preview link expired" })
      return
    }

    res.json({ post, isPreview: true })
  } catch (error) {
    console.error("[BLOG/PREVIEW]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/feed — RSS 2.0 feed of latest published posts */
router.get("/feed", async (_req: Request, res: Response) => {
  try {
    const posts = await prisma.blogPost.findMany({
      where: {
        status: "PUBLISHED",
        deletedAt: null,
        publishedAt: { lte: new Date() },
      },
      orderBy: { publishedAt: "desc" },
      take: 50,
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        content: true,
        authorName: true,
        category: { select: { name: true } },
        publishedAt: true,
        updatedAt: true,
      },
    })

    const baseUrl = config.frontendUrl
    const feedDate = new Date().toUTCString()

    const items = posts
      .map((p) => {
        const pubDate = (p.publishedAt ?? new Date()).toUTCString()
        const link = `${baseUrl}/blog/${p.slug}`
        const description = xmlEscape(p.excerpt || "")
        const content = p.content ? `<![CDATA[${xmlEscape(p.content)}]]>` : ""
        const category = p.category ? `<category>${xmlEscape(p.category.name)}</category>` : ""
        return `
    <item>
      <title>${xmlEscape(p.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="false">${p.id}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${description}</description>
      <content:encoded>${content}</content:encoded>
      <author>${xmlEscape(p.authorName)}</author>
      ${category}
    </item>`
      })
      .join("")

    const rss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>All Property Link Blog</title>
    <link>${baseUrl}/blog</link>
    <description>Market trends, home buying and selling tips, property news, and community stories from Kenya.</description>
    <lastBuildDate>${feedDate}</lastBuildDate>
    <atom:link href="${baseUrl}/api/blog/feed" rel="self" type="application/rss+xml" />
    ${items}
  </channel>
</rss>`

    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8")
    res.setHeader("Cache-Control", "public, max-age=300")
    res.send(rss)
  } catch (error) {
    console.error("[BLOG/FEED]", "Feed error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/blog/posts/:slug/comments — submit a comment (public, moderated) */
router.post("/posts/:slug/comments", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "blog-comment" }), async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug)
    const { authorName, authorEmail, content, parentId } = req.body

    if (!authorName || typeof authorName !== "string" || !authorName.trim()) {
      res.status(400).json({ error: "authorName is required" })
      return
    }
    if (!content || typeof content !== "string" || !content.trim()) {
      res.status(400).json({ error: "content is required" })
      return
    }
    if (authorEmail !== undefined && authorEmail !== null && authorEmail !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(authorEmail))) {
      res.status(400).json({ error: "authorEmail must be a valid email address" })
      return
    }
    if (parentId !== undefined && parentId !== null && parentId !== "") {
      const parent = await prisma.blogComment.findUnique({ where: { id: String(parentId) } })
      if (!parent) {
        res.status(400).json({ error: "Invalid parentId" })
        return
      }
    }

    const post = await prisma.blogPost.findUnique({
      where: { slug },
      select: { id: true, status: true, deletedAt: true, publishedAt: true },
    })
    if (!post || post.status !== "PUBLISHED" || post.deletedAt !== null || (post.publishedAt && post.publishedAt > new Date())) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    const comment = await prisma.blogComment.create({
      data: {
        postId: post.id,
        authorName: authorName.trim(),
        authorEmail: authorEmail ? String(authorEmail).trim() : null,
        content: content.trim(),
        status: "PENDING",
        parentId: parentId ? String(parentId) : null,
      },
      select: {
        id: true, postId: true, authorName: true, authorEmail: true, content: true, status: true, parentId: true, createdAt: true,
      },
    })

    res.status(201).json({ comment })
  } catch (error) {
    console.error("[BLOG/COMMENTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/blog/posts/:slug/view — record a page view (analytics beacon) */
router.post("/posts/:slug/view", rateLimitMiddleware({ max: 60, windowMs: 60000, name: "blog-view" }), async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug)
    const { referrer } = req.body

    const post = await prisma.blogPost.findUnique({
      where: { slug },
      select: { id: true, status: true, deletedAt: true, publishedAt: true },
    })
    if (!post || post.status !== "PUBLISHED" || post.deletedAt !== null || (post.publishedAt && post.publishedAt > new Date())) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    await prisma.blogView.create({
      data: {
        postId: post.id,
        referrer: referrer && typeof referrer === "string" ? referrer : null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
        userAgent: req.get("user-agent") || null,
      },
    })

    res.status(204).end()
  } catch (error) {
    console.error("[BLOG/VIEW]", "Record error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
