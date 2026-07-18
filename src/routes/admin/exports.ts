import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { generateExcel } from "../../lib/excel-export"

const router = Router()
const requireAnyRead = (req: any, res: any, next: any) => { const { permissions } = req; if (req.adminRole === "SUPER_ADMIN" || !permissions || Object.values(permissions).some((p: any) => p?.read)) return next(); res.status(403).json({ error: "Insufficient permissions" }) }

function toPlain(obj: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(obj, (_key, value) => (typeof value === "bigint" ? Number(value) : value)))
}

router.get("/commissions", requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const agentId = (req.query.agentId as string) || ""
    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (agentId) where.aplAgentId = agentId

    const commissions = await prisma.commission.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      include: {
        aplAgent: { select: { fullName: true, agentCode: true } },
        property: { select: { title: true, city: true } },
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    })

    const data = commissions.map((c) => toPlain({
      "APL Rep Name": c.aplAgent?.fullName ?? "",
      "APL Rep Code": c.aplAgent?.agentCode ?? "",
      "Property": c.property.title,
      "City": c.property.city,
      "Referred User": `${c.user.firstName} ${c.user.lastName}`,
      "User Email": c.user.email,
      "Amount": Number(c.amount),
      "Currency": c.currency,
      "Status": c.status,
      "Paid At": c.paidAt ? new Date(c.paidAt).toISOString().split("T")[0] : "",
      "Created At": new Date(c.createdAt).toISOString().split("T")[0],
      "Notes": c.notes || "",
    }))

    const buf = await generateExcel([
      { header: "APL Rep Name", key: "APL Rep Name", width: 25 },
      { header: "APL Rep Code", key: "APL Rep Code", width: 18 },
      { header: "Property", key: "Property", width: 35 },
      { header: "City", key: "City", width: 18 },
      { header: "Referred User", key: "Referred User", width: 25 },
      { header: "User Email", key: "User Email", width: 30 },
      { header: "Amount", key: "Amount", width: 15, format: '#,##0.00' },
      { header: "Currency", key: "Currency", width: 10 },
      { header: "Status", key: "Status", width: 12 },
      { header: "Paid At", key: "Paid At", width: 15 },
      { header: "Created At", key: "Created At", width: 15 },
      { header: "Notes", key: "Notes", width: 30 },
    ], data, "Commissions")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="commissions-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Commissions export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/payouts", requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const agentId = (req.query.agentId as string) || ""
    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (agentId) where.aplAgentId = agentId

    const payouts = await prisma.payout.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      include: {
        aplAgent: { select: { fullName: true, agentCode: true } },
      },
    })

    const data = payouts.map((p) => toPlain({
      "APL Rep Name": p.aplAgent?.fullName ?? "",
      "APL Rep Code": p.aplAgent?.agentCode ?? "",
      "Amount": Number(p.amount),
      "Currency": p.currency,
      "Method": p.method,
      "Reference": p.reference || "",
      "Status": p.status,
      "Paid At": p.paidAt ? new Date(p.paidAt).toISOString().split("T")[0] : "",
      "Created At": new Date(p.createdAt).toISOString().split("T")[0],
      "Notes": p.notes || "",
    }))

    const buf = await generateExcel([
      { header: "APL Rep Name", key: "APL Rep Name", width: 25 },
      { header: "APL Rep Code", key: "APL Rep Code", width: 18 },
      { header: "Amount", key: "Amount", width: 15, format: '#,##0.00' },
      { header: "Currency", key: "Currency", width: 10 },
      { header: "Method", key: "Method", width: 12 },
      { header: "Reference", key: "Reference", width: 25 },
      { header: "Status", key: "Status", width: 12 },
      { header: "Paid At", key: "Paid At", width: 15 },
      { header: "Created At", key: "Created At", width: 15 },
      { header: "Notes", key: "Notes", width: 30 },
    ], data, "Payouts")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="payouts-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Payouts export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/claims", requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const where: Record<string, unknown> = {}
    if (status) where.status = status

    const claims = await prisma.paymentClaim.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      include: {
        aplAgent: { select: { fullName: true, agentCode: true, email: true } },
      },
    })

    const data = claims.map((c) => toPlain({
      "APL Rep Name": c.aplAgent?.fullName ?? "",
      "APL Rep Code": c.aplAgent?.agentCode ?? "",
      "APL Rep Email": c.aplAgent?.email ?? "",
      "Amount": Number(c.amount),
      "Currency": c.currency,
      "Period": c.periodLabel || "",
      "Status": c.status,
      "APL Rep Notes": c.notes || "",
      "Admin Notes": c.adminNotes || "",
      "Reviewed At": c.reviewedAt ? new Date(c.reviewedAt).toISOString().split("T")[0] : "",
      "Created At": new Date(c.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "APL Rep Name", key: "APL Rep Name", width: 25 },
      { header: "APL Rep Code", key: "APL Rep Code", width: 18 },
      { header: "APL Rep Email", key: "APL Rep Email", width: 30 },
      { header: "Amount", key: "Amount", width: 15, format: '#,##0.00' },
      { header: "Currency", key: "Currency", width: 10 },
      { header: "Period", key: "Period", width: 15 },
      { header: "Status", key: "Status", width: 12 },
      { header: "APL Rep Notes", key: "APL Rep Notes", width: 30 },
      { header: "Admin Notes", key: "Admin Notes", width: 30 },
      { header: "Reviewed At", key: "Reviewed At", width: 15 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Claims")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="claims-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Claims export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/users", requireAdmin, async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        firstName: true, lastName: true, email: true, phone: true,
        role: true, kycStatus: true, accountStatus: true, isAgent: true,
        category: true, city: true, createdAt: true,
        _count: { select: { properties: true } },
      },
    })

    const data = users.map((u) => toPlain({
      "First Name": u.firstName,
      "Last Name": u.lastName,
      "Email": u.email || "",
      "Phone": u.phone || "",
      "Role": u.role,
      "Category": u.category || "",
      "City": u.city || "",
      "KYC Status": u.kycStatus,
      "Account Status": u.accountStatus,
      "Is Agent": u.isAgent ? "Yes" : "No",
      "Properties": u._count.properties,
      "Created At": new Date(u.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "First Name", key: "First Name", width: 18 },
      { header: "Last Name", key: "Last Name", width: 18 },
      { header: "Email", key: "Email", width: 30 },
      { header: "Phone", key: "Phone", width: 18 },
      { header: "Role", key: "Role", width: 14 },
      { header: "Category", key: "Category", width: 20 },
      { header: "City", key: "City", width: 18 },
      { header: "KYC Status", key: "KYC Status", width: 14 },
      { header: "Account Status", key: "Account Status", width: 18 },
      { header: "Is Agent", key: "Is Agent", width: 10 },
      { header: "Properties", key: "Properties", width: 12 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Users")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="users-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Users export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/properties", requireAdmin, async (req: Request, res: Response) => {
  try {
    const properties = await prisma.property.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        agent: { select: { firstName: true, lastName: true, email: true } },
      },
    })

    const data = properties.map((p) => toPlain({
      "Title": p.title,
      "Slug": p.slug,
      "Price": Number(p.price),
      "Currency": p.currency,
      "Type": p.propertyType,
      "Status": p.status,
      "Moderation": p.moderationStatus,
      "City": p.city,
      "Region": p.region,
      "Bedrooms": p.bedrooms || "",
      "Bathrooms": p.bathrooms || "",
      "Area": p.area || "",
      "Views": p.viewCount,
      "Featured": p.isFeatured ? "Yes" : "No",
      "Published": p.isPublished ? "Yes" : "No",
      "Agent": p.agent ? `${p.agent.firstName} ${p.agent.lastName}` : "",
      "Agent Email": p.agent?.email || "",
      "Created At": new Date(p.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "Title", key: "Title", width: 40 },
      { header: "Price", key: "Price", width: 15, format: '#,##0.00' },
      { header: "Currency", key: "Currency", width: 10 },
      { header: "Type", key: "Type", width: 14 },
      { header: "Status", key: "Status", width: 12 },
      { header: "Moderation", key: "Moderation", width: 16 },
      { header: "City", key: "City", width: 18 },
      { header: "Region", key: "Region", width: 18 },
      { header: "Bedrooms", key: "Bedrooms", width: 10 },
      { header: "Bathrooms", key: "Bathrooms", width: 10 },
      { header: "Area", key: "Area", width: 10 },
      { header: "Views", key: "Views", width: 8 },
      { header: "Featured", key: "Featured", width: 10 },
      { header: "Published", key: "Published", width: 10 },
      { header: "Agent", key: "Agent", width: 25 },
      { header: "Agent Email", key: "Agent Email", width: 30 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Properties")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="properties-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Properties export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/kyc", requireAdmin, async (req: Request, res: Response) => {
  try {
    const kycDocs = await prisma.kycDocument.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
      },
    })

    const data = kycDocs.map((k) => toPlain({
      "User": `${k.user.firstName} ${k.user.lastName}`,
      "Email": k.user.email,
      "Phone": k.user.phone || "",
      "Document Type": k.documentType,
      "Document Number": k.documentNumber,
      "Status": k.status,
      "Bio Data": k.bioData ? JSON.stringify(k.bioData) : "",
      "Rejection Reason": k.rejectionReason || "",
      "Admin Notes": k.adminNotes || "",
      "Verified By": k.verifiedBy || "",
      "Verified At": k.verifiedAt ? new Date(k.verifiedAt).toISOString().split("T")[0] : "",
      "Created At": new Date(k.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "User", key: "User", width: 25 },
      { header: "Email", key: "Email", width: 30 },
      { header: "Phone", key: "Phone", width: 18 },
      { header: "Document Type", key: "Document Type", width: 20 },
      { header: "Document Number", key: "Document Number", width: 22 },
      { header: "Status", key: "Status", width: 14 },
      { header: "Bio Data", key: "Bio Data", width: 40 },
      { header: "Rejection Reason", key: "Rejection Reason", width: 30 },
      { header: "Admin Notes", key: "Admin Notes", width: 30 },
      { header: "Verified By", key: "Verified By", width: 20 },
      { header: "Verified At", key: "Verified At", width: 15 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "KYC Documents")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="kyc-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "KYC export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/audit", requireAdmin, async (req: Request, res: Response) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10000,
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    })

    const data = logs.map((l) => toPlain({
      "Action": l.action,
      "Entity Type": l.entityType,
      "Entity ID": l.entityId || "",
      "Old Data": l.oldData ? JSON.stringify(l.oldData) : "",
      "New Data": l.newData ? JSON.stringify(l.newData) : "",
      "User": l.user ? `${l.user.firstName} ${l.user.lastName}` : "",
      "User Email": l.user?.email || "",
      "IP Address": l.ipAddress || "",
      "Created At": new Date(l.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "Action", key: "Action", width: 25 },
      { header: "Entity Type", key: "Entity Type", width: 18 },
      { header: "Entity ID", key: "Entity ID", width: 36 },
      { header: "Old Data", key: "Old Data", width: 50 },
      { header: "New Data", key: "New Data", width: 50 },
      { header: "User", key: "User", width: 25 },
      { header: "User Email", key: "User Email", width: 30 },
      { header: "IP Address", key: "IP Address", width: 18 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Audit Log")

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="audit-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Audit export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

export default router
