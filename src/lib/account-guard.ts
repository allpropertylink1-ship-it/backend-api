import { Request, Response, NextFunction } from "express"
import { prisma } from "./prisma"

/**
 * Explicit account-state checks for write routes.
 *
 * `authenticate` lets DELETED accounts through (so they can reactivate), so
 * write handlers must check account state themselves. These helpers return
 * stable error codes the frontend can map to clear messages.
 */

export type AccountGuardCode =
  | "ACCOUNT_INACTIVE"
  | "ACCOUNT_DELETED"
  | "TYPE_REQUIRED"
  | "KYC_REQUIRED"

export interface AccountGuardOptions {
  /** Require a chosen account type (primaryUserType or userTypes). */
  requireType?: boolean
  /** Require at least one of these userTypes (or primaryUserType). */
  types?: string[]
  /** Require KYC VERIFIED (owners/agents who reply with listings). */
  requireKyc?: boolean
}

export interface GuardUser {
  id: string
  userTypes: string[]
  primaryUserType: string | null
  kycStatus: string
  accountStatus: string
  deletedAt: Date | null
}

export type AccountGuardResult =
  | { ok: true; user: GuardUser }
  | { ok: false; status: number; code: AccountGuardCode; error: string }

export async function checkCanWrite(
  userId: string,
  opts: AccountGuardOptions = {},
): Promise<AccountGuardResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      userTypes: true,
      primaryUserType: true,
      kycStatus: true,
      accountStatus: true,
      deletedAt: true,
    },
  })

  if (!user) {
    return { ok: false, status: 403, code: "ACCOUNT_INACTIVE", error: "Account is not active. Please contact support." }
  }
  if (user.deletedAt || user.accountStatus === "DELETED") {
    return { ok: false, status: 403, code: "ACCOUNT_DELETED", error: "This account has been deleted." }
  }
  if (user.accountStatus !== "ACTIVE") {
    return { ok: false, status: 403, code: "ACCOUNT_INACTIVE", error: "Account is not active. Please contact support." }
  }

  const held = new Set<string>(user.userTypes ?? [])
  if (user.primaryUserType) held.add(user.primaryUserType)

  if (opts.requireType && held.size === 0) {
    return {
      ok: false,
      status: 403,
      code: "TYPE_REQUIRED",
      error: "Please complete identity verification and choose your account type first.",
    }
  }

  if (opts.types && opts.types.length > 0 && !opts.types.some((t) => held.has(t))) {
    return {
      ok: false,
      status: 403,
      code: "TYPE_REQUIRED",
      error: "Your account type cannot perform this action.",
    }
  }

  if (opts.requireKyc && user.kycStatus !== "VERIFIED") {
    return {
      ok: false,
      status: 403,
      code: "KYC_REQUIRED",
      error: "Please complete identity verification first.",
    }
  }

  return {
    ok: true,
    user: {
      id: user.id,
      userTypes: user.userTypes ?? [],
      primaryUserType: user.primaryUserType ?? null,
      kycStatus: user.kycStatus,
      accountStatus: user.accountStatus,
      deletedAt: user.deletedAt ?? null,
    },
  }
}

/** Express middleware version. Run after `authenticate`. */
export function requireAccountState(opts: AccountGuardOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    try {
      const result = await checkCanWrite(req.user.userId, opts)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, code: result.code })
        return
      }
      next()
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
}

/**
 * Check the OTHER person in a reply or thread before a new write.
 * Reading old data stays allowed even when a participant is inactive.
 */
export async function checkParticipantActive(
  userId: string,
): Promise<{ ok: true } | { ok: false; code: "ACCOUNT_INACTIVE" | "ACCOUNT_DELETED"; error: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true, deletedAt: true },
  })
  if (!user) {
    return { ok: false, code: "ACCOUNT_INACTIVE", error: "This account is not active." }
  }
  if (user.deletedAt || user.accountStatus === "DELETED") {
    return { ok: false, code: "ACCOUNT_DELETED", error: "This account has been deleted." }
  }
  if (user.accountStatus !== "ACTIVE") {
    return { ok: false, code: "ACCOUNT_INACTIVE", error: "This account is not active." }
  }
  return { ok: true }
}
