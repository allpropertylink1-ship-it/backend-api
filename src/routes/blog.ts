import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

/** GET /api/blog/posts — ?category=, ?search=, ?page=, ?limit= */
router.get("/", async (_req: Request, res: Response) => {
  try {
    const { category, search, page = "1", limit = "12" } = _req.query
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
    const limitNum = Math.min(50, Math.max(1, parseInt(String(limit), 10) || 12))
    const skip = (pageNum - 1) * limitNum

    const where: Record<string, unknown> = {
      status: "PUBLISHED",
      deletedAt: null,
      publishedAt: { lte: new Date() },
    }

    if (category && typeof category === "string") {
      where.category = { slug: category }
    }

    if (search && typeof search === "string" && search.trim()) {
      const term = search.trim()
      where.OR = [
        { title: { contains: term, mode: "insensitive" } },
        { excerpt: { contains: term, mode: "insensitive" } },
        { content: { contains: term, mode: "insensitive" } },
      ]
    }

    const [posts, total] = await Promise.all([
      prisma.blogPost.findMany({
        where,
        orderBy: { publishedAt: "desc" },
        skip,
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
      }),
      prisma.blogPost.count({ where }),
    ])

    res.json({ posts, total, page: pageNum, pageSize: limitNum, totalPages: Math.ceil(total / limitNum) })
  } catch (error) {
    console.error("[BLOG/POSTS]", "List error:", error instanceof Error ? error.message : error)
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
      res.status(404).json({ error: "Post not found" })
      return
    }

    await prisma.blogPost.update({
      where: { id: post.id },
      data: { viewCount: { increment: 1 } },
    })

    res.json({ post: { ...post, viewCount: post.viewCount + 1 } })
  } catch (error) {
    console.error("[BLOG/POST]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/blog/preview/:token — draft preview by secret token (no auth) */
router.get("/preview/:token", async (req: Request, res: Response) => {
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

export default router
