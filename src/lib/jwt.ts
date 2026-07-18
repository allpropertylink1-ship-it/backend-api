import jwt from "jsonwebtoken"
import { config } from "../config"

export interface JwtPayload {
  userId: string
  adminId?: string
  aplAgentId?: string
  email: string
  role: string
  authMethod: "user" | "agent" | "admin"
  permissions?: Record<string, { read: boolean; write: boolean }>
}

export function signAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, config.jwt.accessSecret, {
    expiresIn: config.jwt.accessExpiry as jwt.SignOptions["expiresIn"],
  })
}

export function signRefreshToken(payload: JwtPayload): string {
  return jwt.sign(payload, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpiry as jwt.SignOptions["expiresIn"],
  })
}

export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, config.jwt.accessSecret) as JwtPayload
}

export function verifyRefreshToken(token: string): JwtPayload {
  return jwt.verify(token, config.jwt.refreshSecret) as JwtPayload
}
