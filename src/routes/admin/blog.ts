import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"
import { sendBlogPublishedEmail } from "../../services/email"
import { Prisma } from "@prisma/client"

const router = Router()

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

function computeReadTime(content: string): number {
  const words = content
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
  return Math.max(1, Math.ceil(words / 200))
}

const VALID_COLORS = new Set([
  // Standard Tailwind colors
  "slate", "gray", "zinc", "neutral", "stone",
  "red", "orange", "amber", "yellow", "lime",
  "green", "emerald", "teal", "cyan", "sky",
  "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
  // Custom theme colors (tailwind.config.ts)
  "primary", "error", "accent", "whatsapp", "success", "warning",
  "surface", "text", "border", "badgeFundi", "badgeProvider", "badgeBoth",
  // Seed data
  "gold",
])

function isValidColor(color: string | null | undefined): boolean {
  if (!color) return true // null/undefined is allowed (no color)
  if (VALID_COLORS.has(color)) return true
  // Allow hex colors #RRGGBB or #RGB
  return /^#[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(color)
}

async function notifyBlogPostPublished(post: { id: string; slug: string; title: string; excerpt: string | null; authorName: string }): Promise<void> {
  try {
    const signups = await prisma.newsletterSignup.findMany({
      where: { unsubscribedAt: null },
      select: { email: true },
    })
    await Promise.allSettled(
      signups.map((s) =>
        sendBlogPublishedEmail({
          to: s.email,
          title: post.title,
          slug: post.slug,
          excerpt: post.excerpt,
          authorName: post.authorName,
        }),
      ),
    )
  } catch (error) {
    console.error("[BLOG/NOTIFY]", "Failed to notify newsletter subscribers:", error instanceof Error ? error.message : error)
  }
}

/** GET /api/admin/blog/posts — list all posts (drafts included) */
router.get("/posts", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const { status, search, page = "1", limit = "20" } = _req.query
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
    const limitNum = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 20))
    const skip = (pageNum - 1) * limitNum

    const hasSearch = search && typeof search === "string" && search.trim()

    if (hasSearch) {
      // Full-text search via PostgreSQL to_tsvector/plainto_tsquery
      const term = String(search).trim()
      let query = `
        SELECT bp."id", bp."slug", bp."title", bp."excerpt", bp."coverImage",
               bp."authorName", bp."categoryId", bp."status", bp."featured",
               bp."publishedAt", bp."createdAt", bp."updatedAt",
               bc."id" as "category.id", bc."name" as "category.name", bc."slug" as "category.slug"
        FROM "blog_posts" bp
        LEFT JOIN "blog_categories" bc ON bp."categoryId" = bc."id"
        WHERE bp."deletedAt" IS NULL`
      const params: unknown[] = []
      let pIdx = 1

      if (status && typeof status === "string") {
        query += ` AND bp."status" = $${pIdx++}`
        params.push(status)
      }

      query += ` AND to_tsvector('english', coalesce(bp."title", '') || ' ' || coalesce(bp."excerpt", '') || ' ' || coalesce(bp."content", '') || ' ' || coalesce(bp."authorName", ''))) @@ plainto_tsquery('english', $${pIdx++})`
      params.push(term)

      query += ` ORDER BY bp."updatedAt" DESC LIMIT $${pIdx++} OFFSET $${pIdx++}`
      params.push(limitNum, skip)

      const countQuery = `SELECT COUNT(*) FROM "blog_posts" bp WHERE bp."deletedAt" IS NULL`
      const countParams: unknown[] = []
      let cIdx = 1
      let countSql = countQuery
      if (status && typeof status === "string") {
        countSql += ` AND bp."status" = $${cIdx++}`
        countParams.push(status)
      }
      countSql += ` AND to_tsvector('english', coalesce(bp."title", '') || ' ' || coalesce(bp."excerpt", '') || ' ' || coalesce(bp."content", '') || ' ' || coalesce(bp."authorName", ''))) @@ plainto_tsquery('english', $${cIdx++})`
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
    const where: Record<string, unknown> = { deletedAt: null }
    if (status && typeof status === "string") where.status = status

    const [posts, total] = await Promise.all([
      prisma.blogPost.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip,
        take: limitNum,
        select: {
          id: true, slug: true, title: true, excerpt: true, coverImage: true,
          authorName: true, categoryId: true, status: true, featured: true,
          publishedAt: true, createdAt: true, updatedAt: true,
          category: { select: { id: true, name: true, slug: true } },
        },
      }),
      prisma.blogPost.count({ where }),
    ])

    res.json({ posts, total, page: pageNum, pageSize: limitNum, totalPages: Math.ceil(total / limitNum) })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/posts — create post */
router.post("/posts", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const { title, excerpt, content, coverImage, coverImageAlt, categoryId, status, seoTitle, seoDescription, featured, featuredUntil, publishedAt } = req.body

    if (!title || typeof title !== "string" || !title.trim()) {
      res.status(400).json({ error: "title is required" })
      return
    }

    const slug = (req.body.slug && typeof req.body.slug === "string" && req.body.slug.trim())
      ? slugify(req.body.slug)
      : slugify(title)

    const existing = await prisma.blogPost.findUnique({ where: { slug } })
    if (existing) {
      res.status(409).json({ error: "A post with this slug already exists" })
      return
    }

    if (categoryId) {
      const category = await prisma.blogCategory.findUnique({ where: { id: String(categoryId) } })
      if (!category) {
        res.status(400).json({ error: "Invalid categoryId" })
        return
      }
    }

    const readTime = content && typeof content === "string" ? computeReadTime(content) : null
    const postStatus = status && ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status) ? status : "DRAFT"

    if (postStatus === "PUBLISHED" && (!content || typeof content !== "string" || !content.trim())) {
      res.status(400).json({ error: "content is required when status is PUBLISHED" })
      return
    }

    const data: Record<string, unknown> = {
      slug,
      title: title.trim(),
      excerpt: excerpt ? String(excerpt).trim() : null,
      content: content ? String(content) : "",
      coverImage: coverImage ? String(coverImage) : null,
      coverImageAlt: coverImageAlt ? String(coverImageAlt) : null,
      authorId: req.adminId!,
      authorName: req.adminEmail || "Admin",
      authorAvatar: null,
      categoryId: categoryId ? String(categoryId) : null,
      status: postStatus,
      seoTitle: seoTitle ? String(seoTitle) : null,
      seoDescription: seoDescription ? String(seoDescription) : null,
      readTime,
      featured: featured === true,
      featuredUntil: featuredUntil ? new Date(String(featuredUntil)) : null,
      publishedAt: postStatus === "PUBLISHED" ? (publishedAt ? new Date(String(publishedAt)) : new Date()) : null,
    }

    if (postStatus === "PUBLISHED") {
      data.previewToken = require("crypto").randomBytes(32).toString("hex")
      data.previewExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    }

    let post
    try {
      post = await prisma.$transaction(async (tx) => {
        const created = await tx.blogPost.create({ data: data as Prisma.BlogPostCreateInput })
        await tx.auditLog.create({
          data: {
            action: "CREATE_BLOG_POST",
            entityType: "BLOG_POST",
            entityId: created.id,
            newData: { slug: created.slug, title: created.title, status: created.status, adminId: req.adminId, adminEmail: req.adminEmail },
          },
        })
        return created
      })
    } catch (error: any) {
      if (error?.code === "P2002") {
        res.status(409).json({ error: "A post with this slug already exists" })
        return
      }
      throw error
    }

    await invalidateCache("blog", "blog:*")
    res.status(201).json({ post })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/blog/posts/:id — update post */
router.patch("/posts/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { title, excerpt, content, coverImage, coverImageAlt, categoryId, status, seoTitle, seoDescription, featured, featuredUntil, slug, publishedAt } = req.body

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt !== null) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    const data: Record<string, unknown> = {}
    const oldData = { ...post }

    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim()) {
        res.status(400).json({ error: "title must be a non-empty string" })
        return
      }
      data.title = title.trim()
    }
    if (excerpt !== undefined) data.excerpt = excerpt ? String(excerpt).trim() : null
    if (content !== undefined) data.content = String(content)
    if (coverImage !== undefined) data.coverImage = coverImage ? String(coverImage) : null
    if (coverImageAlt !== undefined) data.coverImageAlt = coverImageAlt ? String(coverImageAlt) : null
    if (categoryId !== undefined) {
      if (categoryId === null || categoryId === "") {
        data.categoryId = null
      } else {
        const category = await prisma.blogCategory.findUnique({ where: { id: String(categoryId) } })
        if (!category) {
          res.status(400).json({ error: "Invalid categoryId" })
          return
        }
        data.categoryId = category.id
      }
    }
    if (seoTitle !== undefined) data.seoTitle = seoTitle ? String(seoTitle) : null
    if (seoDescription !== undefined) data.seoDescription = seoDescription ? String(seoDescription) : null
    if (featured !== undefined) data.featured = featured === true
    if (featuredUntil !== undefined) data.featuredUntil = featuredUntil ? new Date(String(featuredUntil)) : null
    if (content !== undefined && typeof content === "string") data.readTime = computeReadTime(content)

    // Slug change
    if (slug !== undefined && typeof slug === "string" && slug.trim()) {
      const newSlug = slugify(slug)
      if (newSlug !== post.slug) {
        const existing = await prisma.blogPost.findUnique({ where: { slug: newSlug } })
        if (existing) {
          res.status(409).json({ error: "A post with this slug already exists" })
          return
        }
        data.slug = newSlug
      }
    }

    // Status transition to PUBLISHED
    if (status !== undefined && ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) {
      data.status = status
      if (status === "PUBLISHED" && post.status !== "PUBLISHED") {
        data.publishedAt = publishedAt ? new Date(String(publishedAt)) : new Date()
        data.previewToken = require("crypto").randomBytes(32).toString("hex")
        data.previewExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
      if (status === "ARCHIVED") {
        data.previewToken = null
        data.previewExpires = null
      }
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }

    // Reject publishing with empty content
    const finalStatus = data.status ?? post.status
    const finalContent = data.content ?? post.content
    if (finalStatus === "PUBLISHED" && (!finalContent || typeof finalContent !== "string" || !finalContent.trim())) {
      res.status(400).json({ error: "content is required when status is PUBLISHED" })
      return
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Capture revision before overwriting (title/content changes)
      if (data.title !== undefined || data.content !== undefined || data.excerpt !== undefined) {
        await tx.blogPostRevision.create({
          data: {
            postId: id,
            title: post.title,
            excerpt: post.excerpt,
            content: post.content,
            createdBy: req.adminId,
          },
        })
      }
      const updated = await tx.blogPost.update({ where: { id }, data: data as Prisma.BlogPostUpdateInput })
      return updated
    })
    await prisma.auditLog.create({
      data: {
        action: "UPDATE_BLOG_POST",
        entityType: "BLOG_POST",
        entityId: id,
        oldData,
        newData: { slug: updated.slug, title: updated.title, status: updated.status, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    await invalidateCache("blog", "blog:*")
    if (data.status === "PUBLISHED" && post.status !== "PUBLISHED") {
      await notifyBlogPostPublished(updated)
    }
    // Preserve old slug as a redirect so existing links don't break
    if (data.slug && post.slug !== updated.slug) {
      await prisma.blogSlugRedirect.create({
        data: { fromSlug: post.slug, postId: updated.id },
      }).catch(() => {})
    }
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/posts/:id/publish — publish a draft */
router.post("/posts/:id/publish", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt !== null) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    if (!post.content || typeof post.content !== "string" || !post.content.trim()) {
      res.status(400).json({ error: "Cannot publish: content is empty" })
      return
    }

    const updated = await prisma.blogPost.update({
      where: { id },
      data: {
        status: "PUBLISHED",
        ...(post.publishedAt === null ? { publishedAt: new Date() } : {}),
        previewToken: require("crypto").randomBytes(32).toString("hex"),
        previewExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })
    await prisma.auditLog.create({
      data: {
        action: "PUBLISH_BLOG_POST",
        entityType: "BLOG_POST",
        entityId: id,
        newData: { slug: updated.slug, title: updated.title, publishedAt: updated.publishedAt, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    await invalidateCache("blog", "blog:*")
    await notifyBlogPostPublished(updated)
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Publish error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/blog/posts/:id — soft delete */
router.delete("/posts/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt !== null) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    await prisma.blogPost.update({
      where: { id },
      data: { deletedAt: new Date(), status: "ARCHIVED", previewToken: null, previewExpires: null },
    })
    await prisma.auditLog.create({
      data: {
        action: "DELETE_BLOG_POST",
        entityType: "BLOG_POST",
        entityId: id,
        oldData: { slug: post.slug, title: post.title, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    await invalidateCache("blog", "blog:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/posts/:id/restore — restore a soft-deleted post */
router.post("/posts/:id/restore", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt === null) {
      res.status(404).json({ error: "Post not found or not deleted" })
      return
    }

    const updated = await prisma.blogPost.update({
      where: { id },
      data: {
        deletedAt: null,
        status: "DRAFT",
        previewToken: null,
        previewExpires: null,
      },
    })
    await prisma.auditLog.create({
      data: {
        action: "RESTORE_BLOG_POST",
        entityType: "BLOG_POST",
        entityId: id,
        newData: { slug: updated.slug, title: updated.title, status: updated.status, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    await invalidateCache("blog", "blog:*")
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/blog/categories — list all categories (admin view) */
router.get("/categories", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.blogCategory.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, slug: true, description: true, color: true, createdAt: true, updatedAt: true,
        _count: { select: { posts: true } },
      },
    })
    res.json({ categories, total: categories.length })
  } catch (error) {
    console.error("[ADMIN/BLOG/CATEGORIES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/categories — create category */
router.post("/categories", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const { name, description, color } = req.body
    if (!name || typeof name !== "string" || !name.trim()) {
      res.status(400).json({ error: "name is required" })
      return
    }
    if (color !== undefined && color !== null && !isValidColor(color)) {
      res.status(400).json({ error: `Invalid color: "${color}"` })
      return
    }
    const slug = slugify(name)
    const existing = await prisma.blogCategory.findUnique({ where: { slug } })
    if (existing) {
      res.status(409).json({ error: "A category with this slug already exists" })
      return
    }
    const category = await prisma.blogCategory.create({
      data: {
        name: name.trim(),
        slug,
        description: description ? String(description) : null,
        color: color ? String(color) : null,
      },
    })
    await invalidateCache("blog", "blog:*")
    res.status(201).json({ category })
  } catch (error) {
    console.error("[ADMIN/BLOG/CATEGORIES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/blog/categories/:id — update category */
router.patch("/categories/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { name, description, color } = req.body
    const data: Record<string, unknown> = {}
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        res.status(400).json({ error: "name must be a non-empty string" })
        return
      }
      data.name = name.trim()
      data.slug = slugify(name)
    }
    if (description !== undefined) data.description = description ? String(description) : null
    if (color !== undefined) {
      if (!isValidColor(color)) {
        res.status(400).json({ error: `Invalid color: "${color}"` })
        return
      }
      data.color = color ? String(color) : null
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }
    const category = await prisma.blogCategory.update({ where: { id }, data })
    await invalidateCache("blog", "blog:*")
    res.json({ category })
  } catch (error) {
    console.error("[ADMIN/BLOG/CATEGORIES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/blog/categories/:id — delete category */
router.delete("/categories/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const postCount = await prisma.blogPost.count({ where: { categoryId: id, deletedAt: null } })
    if (postCount > 0) {
      res.status(400).json({ error: `Cannot delete: ${postCount} post(s) use this category` })
      return
    }
    await prisma.blogCategory.delete({ where: { id } })
    await invalidateCache("blog", "blog:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/BLOG/CATEGORIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/categories/seed — idempotent default category rollout */
router.post("/categories/seed", requireAdmin, requirePermission("blog", "write"), async (_req: Request, res: Response) => {
  try {
    const defaults = [
      { name: "Market Trends", slug: "market-trends", color: "teal", description: "Real estate market analysis and price trends" },
      { name: "Home Tips", slug: "home-tips", color: "gold", description: "Buying, selling, and maintaining property" },
      { name: "Community News", slug: "community-news", color: "amber", description: "Neighborhood stories and local developments" },
      { name: "Investor Corner", slug: "investor-corner", color: "emerald", description: "Property investment guidance" },
      { name: "Legal & Regulations", slug: "legal-regulations", color: "rose", description: "Kenyan property law and compliance" },
    ]

    let created = 0
    for (const d of defaults) {
      const existing = await prisma.blogCategory.findUnique({ where: { slug: d.slug } })
      if (!existing) {
        await prisma.blogCategory.create({ data: d })
        created++
      }
    }

    await invalidateCache("blog", "blog:*")
    res.json({ created, total: defaults.length })
  } catch (error) {
    console.error("[ADMIN/BLOG/CATEGORIES]", "Seed error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/blog/export — export all posts as CSV or JSON */
router.get("/export", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const format = String(_req.query.format || "json")

    const posts = await prisma.blogPost.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        slug: true,
        title: true,
        excerpt: true,
        status: true,
        publishedAt: true,
        authorName: true,
        viewCount: true,
        featured: true,
        categoryId: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { name: true, slug: true } },
      },
    })

    if (format === "csv") {
      const escapeCsv = (value: unknown): string => {
        if (value === null || value === undefined) return ""
        const s = String(value)
        if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
        return s
      }

      const headers = [
        "id", "slug", "title", "status", "publishedAt",
        "authorName", "category", "categorySlug",
        "viewCount", "featured", "excerpt", "createdAt", "updatedAt",
      ]

      const lines = [headers.join(",")]
      for (const p of posts) {
        const row = [
          escapeCsv(p.id),
          escapeCsv(p.slug),
          escapeCsv(p.title),
          escapeCsv(p.status),
          escapeCsv(p.publishedAt?.toISOString() || ""),
          escapeCsv(p.authorName),
          escapeCsv(""),
          escapeCsv(p.category?.name || ""),
          escapeCsv(p.category?.slug || ""),
          escapeCsv(p.viewCount),
          escapeCsv(p.featured),
          escapeCsv(p.excerpt || ""),
          escapeCsv(p.createdAt.toISOString()),
          escapeCsv(p.updatedAt.toISOString()),
        ]
        lines.push(row.join(","))
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8")
      res.setHeader("Content-Disposition", `attachment; filename="blog-posts-${new Date().toISOString().slice(0, 10)}.csv"`)
      res.send(lines.join("\n"))
    } else {
      res.json({ posts, total: posts.length, exportedAt: new Date().toISOString() })
    }
  } catch (error) {
    console.error("[ADMIN/BLOG/EXPORT]", "Export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/blog/tags — list all tags */
router.get("/tags", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const tags = await prisma.blogTag.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, color: true, createdAt: true, updatedAt: true },
    })
    res.json({ tags, total: tags.length })
  } catch (error) {
    console.error("[ADMIN/BLOG/TAGS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/tags — create tag */
router.post("/tags", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const { name, color } = req.body
    if (!name || typeof name !== "string" || !name.trim()) {
      res.status(400).json({ error: "name is required" })
      return
    }
    if (color !== undefined && color !== null && !isValidColor(color)) {
      res.status(400).json({ error: `Invalid color: "${color}"` })
      return
    }
    const slug = slugify(name)
    const existing = await prisma.blogTag.findUnique({ where: { slug } })
    if (existing) {
      res.status(409).json({ error: "A tag with this slug already exists" })
      return
    }
    const tag = await prisma.blogTag.create({
      data: { name: name.trim(), slug, color: color ? String(color) : null },
    })
    await invalidateCache("blog", "blog:*")
    res.status(201).json({ tag })
  } catch (error) {
    console.error("[ADMIN/BLOG/TAGS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/blog/tags/:id — update tag */
router.patch("/tags/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { name, color } = req.body
    const data: Record<string, unknown> = {}
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        res.status(400).json({ error: "name must be a non-empty string" })
        return
      }
      data.name = name.trim()
      data.slug = slugify(name)
    }
    if (color !== undefined) {
      if (!isValidColor(color)) {
        res.status(400).json({ error: `Invalid color: "${color}"` })
        return
      }
      data.color = color ? String(color) : null
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }
    const tag = await prisma.blogTag.update({ where: { id }, data })
    await invalidateCache("blog", "blog:*")
    res.json({ tag })
  } catch (error) {
    console.error("[ADMIN/BLOG/TAGS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/blog/tags/:id — delete tag */
router.delete("/tags/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const postCount = await prisma.blogPost.count({ where: { tags: { some: { tagId: id } }, deletedAt: null } })
    if (postCount > 0) {
      res.status(400).json({ error: `Cannot delete: ${postCount} post(s) use this tag` })
      return
    }
    await prisma.blogTag.delete({ where: { id } })
    await invalidateCache("blog", "blog:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/BLOG/TAGS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/blog/comments — list all comments (filter by status/post) */
router.get("/comments", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const { status, postId, page = "1", limit = "50" } = _req.query
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
    const limitNum = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 50))
    const skip = (pageNum - 1) * limitNum

    const where: Record<string, unknown> = {}
    if (status && typeof status === "string") where.status = status
    if (postId && typeof postId === "string") where.postId = postId

    const [comments, total] = await Promise.all([
      prisma.blogComment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limitNum,
        select: { id: true, postId: true, authorName: true, authorEmail: true, content: true, status: true, parentId: true, createdAt: true, updatedAt: true },
      }),
      prisma.blogComment.count({ where }),
    ])

    res.json({ comments, total, page: pageNum, pageSize: limitNum, totalPages: Math.ceil(total / limitNum) })
  } catch (error) {
    console.error("[ADMIN/BLOG/COMMENTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/blog/comments/:id — approve/reject/spam comment */
router.patch("/comments/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { status } = req.body
    if (!status || !["PENDING", "APPROVED", "SPAM"].includes(status)) {
      res.status(400).json({ error: "status must be PENDING, APPROVED, or SPAM" })
      return
    }
    const comment = await prisma.blogComment.update({
      where: { id },
      data: { status },
      select: { id: true, status: true, postId: true },
    })
    await invalidateCache("blog", "blog:*")
    res.json({ comment })
  } catch (error) {
    console.error("[ADMIN/BLOG/COMMENTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/blog/comments/:id — delete comment */
router.delete("/comments/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    await prisma.blogComment.delete({ where: { id } })
    await invalidateCache("blog", "blog:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/BLOG/COMMENTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/blog/posts/:id/revisions — list revisions for a post */
router.get("/posts/:id/revisions", requireAdmin, requirePermission("blog", "read"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const revisions = await prisma.blogPostRevision.findMany({
      where: { postId: id },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, excerpt: true, createdAt: true, createdBy: true },
    })
    res.json({ revisions, total: revisions.length })
  } catch (error) {
    console.error("[ADMIN/BLOG/REVISIONS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/posts/:id/revisions/:revId/restore — restore a revision as current content */
router.post("/posts/:id/revisions/:revId/restore", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id
    const revId = Array.isArray(req.params.revId) ? req.params.revId[0] : req.params.revId

    const revision = await prisma.blogPostRevision.findUnique({ where: { id: revId } })
    if (!revision || revision.postId !== id) {
      res.status(404).json({ error: "Revision not found" })
      return
    }

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt !== null) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    // Capture current state as a new revision before restoring
    await prisma.blogPostRevision.create({
      data: {
        postId: post.id,
        title: post.title,
        excerpt: post.excerpt,
        content: post.content,
        createdBy: req.adminId,
      },
    })

    const updated = await prisma.blogPost.update({
      where: { id },
      data: {
        title: revision.title,
        excerpt: revision.excerpt,
        content: revision.content,
        // If post was published, keep published status; otherwise draft
        ...(post.status === "PUBLISHED" ? { status: "PUBLISHED" } : { status: "DRAFT" }),
      },
    })
    await invalidateCache("blog", "blog:*")
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/REVISIONS]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
