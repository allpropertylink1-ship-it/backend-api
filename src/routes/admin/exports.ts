import { Router, Request, Response, RequestHandler } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { generateExcel } from "../../lib/excel-export"
import { auditLogStore } from "../../lib/audit"

const router = Router()
const requireAnyRead: RequestHandler = (req, res, next) => {
  if (!req.adminPermissions) return res.status(403).json({ error: "No permissions" })
  const hasAny = Object.values(req.adminPermissions).some((p: any) => p?.read)
  if (!hasAny) return res.status(403).json({ error: "No read access to any resource" })
  next()
}

function toPlain(obj: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(obj, (_key, value) => (typeof value === "bigint" ? Number(value) : value)))
}

// Guard for shared-host Passenger: cap export rows so a full-table
// findMany + in-memory workbook can't OOM the single worker.
// Same xlsx shape/columns; ?limit=1..max opts into fewer rows.
const EXPORT_MAX_ROWS = 5000
function getExportLimit(req: Request, max = EXPORT_MAX_ROWS): number {
  const raw = parseInt(req.query.limit as string)
  if (!Number.isFinite(raw)) return max
  return Math.min(max, Math.max(1, raw))
}

router.get("/claims", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const where: Record<string, unknown> = {}
    if (status) where.status = status

    const claims = await prisma.paymentClaim.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      take: getExportLimit(req),
      include: {
        aplAgent: { select: { fullName: true, agentCode: true, email: true } },
        referredUser: { select: { firstName: true, lastName: true, phone: true } },
      },
    })

    const data = claims.map((c) => toPlain({
      "APL Rep Name": c.aplAgent?.fullName ?? "",
      "APL Rep Code": c.aplAgent?.agentCode ?? "",
      "APL Rep Email": c.aplAgent?.email ?? "",
      "Referred User": `${c.referredUser?.firstName ?? ""} ${c.referredUser?.lastName ?? ""}`.trim(),
      "Referred Phone": c.referredUser?.phone ?? "",
      "Claim Type": c.claimType,
      "Amount": Number(c.amount),
      "APL Rep Notes": c.agentNotes || "",
      "Admin Notes": c.adminNotes || "",
      "Paid At": c.paidAt ? new Date(c.paidAt).toISOString().split("T")[0] : "",
      "Reviewed At": c.reviewedAt ? new Date(c.reviewedAt).toISOString().split("T")[0] : "",
      "Created At": new Date(c.createdAt).toISOString().split("T")[0],
    }))

    const buf = await generateExcel([
      { header: "APL Rep Name", key: "APL Rep Name", width: 25 },
      { header: "APL Rep Code", key: "APL Rep Code", width: 18 },
      { header: "APL Rep Email", key: "APL Rep Email", width: 30 },
      { header: "Amount", key: "Amount", width: 15, format: '#,##0.00' },
      { header: "Admin Modified Amount", key: "Admin Modified Amount", width: 18, format: '#,##0.00' },
      { header: "Currency", key: "Currency", width: 10 },
      { header: "Property", key: "Property", width: 35 },
      { header: "Status", key: "Status", width: 12 },
      { header: "APL Rep Notes", key: "APL Rep Notes", width: 30 },
      { header: "Admin Notes", key: "Admin Notes", width: 30 },
      { header: "Paid At", key: "Paid At", width: 15 },
      { header: "Reviewed At", key: "Reviewed At", width: 15 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Claims")

    try {
      await auditLogStore.create({
        action: "EXPORT_CLAIMS",
        entityType: "EXPORT",
        newData: { resource: "claims", rowCount: data.length, status: status || null, exportedBy: req.adminId, exportedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="claims-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Claims export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/users", requireAdmin, requirePermission("users", "read"), async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: getExportLimit(req),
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

    try {
      await auditLogStore.create({
        action: "EXPORT_USERS",
        entityType: "EXPORT",
        newData: { resource: "users", rowCount: data.length, exportedBy: req.adminId, exportedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="users-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Users export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/properties", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const properties = await prisma.property.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: getExportLimit(req),
      include: {
        agent: { select: { firstName: true, lastName: true, email: true } },
        units: { select: { configuration: true, price: true } },
      },
    })

    const data = properties.map((p) => {
      const unitPrices = (p.units ?? [])
        .map((u) => (u.price != null ? Number(u.price) : NaN))
        .filter((n) => Number.isFinite(n) && n > 0)
      return toPlain({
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
        "Multi-Unit": p.hasMultipleUnits ? "Yes" : "No",
        "Unit Count": p.units?.length ?? 0,
        "Min Unit Price": unitPrices.length > 0 ? Math.min(...unitPrices) : "",
        "Max Unit Price": unitPrices.length > 0 ? Math.max(...unitPrices) : "",
        "Views": p.viewCount,
        "Featured": p.isFeatured ? "Yes" : "No",
        "Published": p.isPublished ? "Yes" : "No",
        "Agent": p.agent ? `${p.agent.firstName} ${p.agent.lastName}` : "",
        "Agent Email": p.agent?.email || "",
        "Created At": new Date(p.createdAt).toISOString().split("T")[0],
      })
    })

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
      { header: "Multi-Unit", key: "Multi-Unit", width: 10 },
      { header: "Unit Count", key: "Unit Count", width: 10 },
      { header: "Min Unit Price", key: "Min Unit Price", width: 15, format: '#,##0.00' },
      { header: "Max Unit Price", key: "Max Unit Price", width: 15, format: '#,##0.00' },
      { header: "Views", key: "Views", width: 8 },
      { header: "Featured", key: "Featured", width: 10 },
      { header: "Published", key: "Published", width: 10 },
      { header: "Agent", key: "Agent", width: 25 },
      { header: "Agent Email", key: "Agent Email", width: 30 },
      { header: "Created At", key: "Created At", width: 15 },
    ], data, "Properties")

    try {
      await auditLogStore.create({
        action: "EXPORT_PROPERTIES",
        entityType: "EXPORT",
        newData: { resource: "properties", rowCount: data.length, exportedBy: req.adminId, exportedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="properties-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Properties export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/kyc", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const kycDocs = await prisma.kycDocument.findMany({
      orderBy: { createdAt: "desc" },
      take: getExportLimit(req),
      include: {
        user: { select: { firstName: true, lastName: true, email: true, emailVerified: true, phone: true, phoneVerified: true, createdAt: true, role: true, userTypes: true, primaryUserType: true, companyName: true, referredByAgentCode: true, aplAgent: { select: { fullName: true, agentCode: true, email: true } } } },
      },
    })

    const data = kycDocs.map((k) => toPlain({
      "User": `${k.user.firstName} ${k.user.lastName}`,
      "Email": k.user.email,
      "Phone": k.user.phone || "",
      "Email Verified": k.user.emailVerified ? "Yes" : "No",
      "Phone Verified": k.user.phoneVerified ? "Yes" : "No",
      "Member Since": k.user.createdAt ? new Date(k.user.createdAt).toISOString().split("T")[0] : "",
      "User Type": k.user.primaryUserType || (k.user.userTypes?.join(", ") ?? ""),
      "Role": (k.user as { role?: string }).role || "",
      "Company": (k.user as { companyName?: string | null }).companyName || "",
      "APL Rep Name": k.user.aplAgent?.fullName ?? "",
      "APL Rep Code": k.user.referredByAgentCode || k.user.aplAgent?.agentCode || "",
      "APL Rep Email": k.user.aplAgent?.email ?? "",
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
      { header: "Email Verified", key: "Email Verified", width: 14 },
      { header: "Phone Verified", key: "Phone Verified", width: 14 },
      { header: "Member Since", key: "Member Since", width: 15 },
      { header: "User Type", key: "User Type", width: 22 },
      { header: "Role", key: "Role", width: 14 },
      { header: "Company", key: "Company", width: 25 },
      { header: "APL Rep Name", key: "APL Rep Name", width: 25 },
      { header: "APL Rep Code", key: "APL Rep Code", width: 20 },
      { header: "APL Rep Email", key: "APL Rep Email", width: 30 },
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

    try {
      await auditLogStore.create({
        action: "EXPORT_KYC",
        entityType: "EXPORT",
        newData: { resource: "kyc", rowCount: data.length, exportedBy: req.adminId, exportedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="kyc-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "KYC export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

router.get("/audit", requireAdmin, requirePermission("audit", "read"), async (req: Request, res: Response) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: getExportLimit(req, 10000),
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

    try {
      await auditLogStore.create({
        action: "EXPORT_AUDIT",
        entityType: "EXPORT",
        newData: { resource: "audit", rowCount: data.length, exportedBy: req.adminId, exportedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="audit-${new Date().toISOString().split("T")[0]}.xlsx"`)
    res.send(buf)
  } catch (error) {
    console.error("[ADMIN/EXPORTS]", "Audit export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Export failed" })
  }
})

export default router
