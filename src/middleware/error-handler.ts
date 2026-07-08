import { Request, Response, NextFunction } from "express"

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  console.error("Unhandled error:", err)

  const statusCode = "statusCode" in err ? (err as { statusCode: number }).statusCode : 500
  const message = process.env.NODE_ENV === "production" && statusCode === 500
    ? "Internal server error"
    : err.message

  res.status(statusCode).json({ error: message })
}
