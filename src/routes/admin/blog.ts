import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"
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

/** GET /api/admin/blog/posts — list all posts (drafts included) */
router.get("/", requireAdmin, requirePermission("blog", "read"), async (_req: Request, res: Response) => {
  try {
    const { status, search, page = "1", limit = "20" } = _req.query
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
    const limitNum = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 20))
    const skip = (pageNum - 1) * limitNum

    const where: Record<string, unknown> = { deletedAt: null }
    if (status && typeof status === "string") where.status = status
    if (search && typeof search === "string" && search.trim()) {
      const term = search.trim()
      where.OR = [
        { title: { contains: term, mode: "insensitive" } },
        { excerpt: { contains: term, mode: "insensitive" } },
        { authorName: { contains: term, mode: "insensitive" } },
      ]
    }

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
router.post("/", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const { title, excerpt, content, coverImage, coverImageAlt, categoryId, status, seoTitle, seoDescription, featured, featuredUntil } = req.body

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
      publishedAt: postStatus === "PUBLISHED" ? new Date() : null,
    }

    if (postStatus === "PUBLISHED") {
      data.previewToken = require("crypto").randomBytes(32).toString("hex")
      data.previewExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    }

    const post = await prisma.blogPost.create({ data: data as Prisma.BlogPostCreateInput })
    await prisma.auditLog.create({
      data: {
        action: "CREATE_BLOG_POST",
        entityType: "BLOG_POST",
        entityId: post.id,
        newData: { slug: post.slug, title: post.title, status: post.status, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    await invalidateCache("blog", "blog:*")
    res.status(201).json({ post })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/blog/posts/:id — update post */
router.patch("/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { title, excerpt, content, coverImage, coverImageAlt, categoryId, status, seoTitle, seoDescription, featured, featuredUntil, slug } = req.body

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
        data.publishedAt = new Date()
        data.previewToken = require("crypto").randomBytes(32).toString("hex")
        data.previewExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
      if (status === "ARCHIVED") {
        data.publishedAt = null
        data.previewToken = null
        data.previewExpires = null
      }
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }

    const updated = await prisma.blogPost.update({ where: { id }, data: data as Prisma.BlogPostUpdateInput })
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
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/blog/posts/:id/publish — publish a draft */
router.post("/:id/publish", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)

    const post = await prisma.blogPost.findUnique({ where: { id } })
    if (!post || post.deletedAt !== null) {
      res.status(404).json({ error: "Post not found" })
      return
    }

    const updated = await prisma.blogPost.update({
      where: { id },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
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
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/BLOG/POSTS]", "Publish error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/blog/posts/:id — soft delete */
router.delete("/:id", requireAdmin, requirePermission("blog", "write"), async (req: Request, res: Response) => {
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
    if (color !== undefined) data.color = color ? String(color) : null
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
    const postCount = await prisma.blogPost.count({ where: { categoryId: id } })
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

export default router
