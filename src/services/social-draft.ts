import { config } from "../config"
import { prisma } from "../lib/prisma"

/**
 * AI caption draft writer. Uses an OpenAI-compatible chat endpoint
 * (NVIDIA, BytePlus ModelArk, or any compatible API). The admin always
 * reviews the text before it is posted. Nothing here posts anything.
 *
 * The API key stays in the server .env. The model name can be changed by an
 * admin in Platform Settings; an empty setting falls back to AI_DRAFT_MODEL.
 */

export interface AiDraftConfig {
  apiKey: string
  baseUrl: string
  model: string
  configured: boolean
  keySet: boolean
  modelFromAdmin: boolean
  envModel: string
}

export async function getAiDraftConfig(): Promise<AiDraftConfig> {
  let saved = ""
  try {
    const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" } })
    const settings = (row?.settings ?? {}) as Record<string, unknown>
    saved = typeof settings.aiDraftModel === "string" ? settings.aiDraftModel.trim() : ""
  } catch {
    // Settings unreadable: fall back to env only.
  }
  const model = saved || config.aiDraft.model
  return {
    apiKey: config.aiDraft.apiKey,
    baseUrl: config.aiDraft.baseUrl,
    model,
    configured: Boolean(config.aiDraft.apiKey && model),
    keySet: Boolean(config.aiDraft.apiKey),
    modelFromAdmin: Boolean(saved),
    envModel: config.aiDraft.model,
  }
}

export async function generateSocialDraft(input: {
  prompt: string
  platform?: string
  kind?: "listing" | "free"
  facts?: string[]
}): Promise<{ ok: boolean; text?: string; error?: string; code?: string }> {
  const ai = await getAiDraftConfig()
  if (!ai.apiKey) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      error: "AI draft is not set up yet. Add AI_DRAFT_API_KEY (or ARK_API_KEY) to the backend .env, then restart.",
    }
  }
  if (!ai.model) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      error: "AI draft has no model. Type a model name in Platform Settings → AI draft model, or add AI_DRAFT_MODEL to the backend .env.",
    }
  }
  const platform = (input.platform || "").toUpperCase()
  const limit = platform === "FACEBOOK" ? "450 characters" : "220 characters"
  const system = [
    "You write short social media captions for All Property Link, a Kenyan real estate and services website.",
    "Use plain, simple English. Short sentences.",
    "Do not invent facts, prices, dates, locations or promises. Use only the facts given.",
    "Return only the caption text. No quotes, no labels, no explanation.",
    `Keep it under ${limit}. Add at most 3 relevant hashtags at the end.`,
  ].join(" ")
  const lines = [
    input.kind === "listing" ? "Type: property listing caption." : "Type: general post from the admin.",
    platform ? `Platform: ${platform}.` : "",
    input.prompt ? `Admin idea: ${input.prompt}` : "",
    input.facts && input.facts.length > 0 ? `Facts:\n${input.facts.map((f) => `- ${f}`).join("\n")}` : "",
  ].filter(Boolean)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)
  try {
    const res = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: lines.join("\n") },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
      signal: controller.signal,
    })
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>
      error?: { message?: string }
    }
    if (!res.ok || json.error) {
      const detail = json.error?.message || `HTTP ${res.status}`
      console.error("[SOCIAL/DRAFT]", "AI draft failed:", detail)
      return { ok: false, code: `HTTP_${res.status}`, error: `AI draft failed: ${detail}` }
    }
    const raw = json.choices?.[0]?.message?.content ?? ""
    const text = raw.trim().replace(/^["']|["']$/g, "").slice(0, 1200)
    if (!text) return { ok: false, code: "EMPTY", error: "The AI service returned no text. Try again." }
    return { ok: true, text }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed"
    console.error("[SOCIAL/DRAFT]", "AI draft error:", message)
    return { ok: false, code: "REQUEST_FAILED", error: `AI draft failed: ${message}` }
  } finally {
    clearTimeout(timer)
  }
}
