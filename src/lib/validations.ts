import { z } from "zod"

// Optional sub-type per physical structure. A subType is only valid for its
// own propertyType (e.g. PENTHOUSE is an APARTMENT, never LAND).
export const SUB_TYPES: Record<string, { value: string; label: string }[]> = {
  HOUSE: [
    { value: "BUNGALOW", label: "Bungalow" },
    { value: "MAISONETTE", label: "Maisonette" },
    { value: "VILLA", label: "Villa" },
    { value: "TOWNHOUSE", label: "Townhouse" },
    { value: "MANSION", label: "Mansion" },
  ],
  APARTMENT: [
    { value: "BEDSITTER", label: "Bedsitter" },
    { value: "STUDIO", label: "Studio" },
    { value: "1_BEDROOM", label: "1 Bedroom" },
    { value: "2_BEDROOM", label: "2 Bedroom" },
    { value: "3_BEDROOM", label: "3 Bedroom" },
    { value: "PENTHOUSE", label: "Penthouse" },
  ],
  LAND: [
    { value: "EMPTY_PLOT", label: "Empty Plot" },
    { value: "AGRICULTURAL", label: "Agricultural" },
    { value: "COMMERCIAL_PLOT", label: "Commercial Plot" },
  ],
  COMMERCIAL: [
    { value: "OFFICE", label: "Office" },
    { value: "SHOP", label: "Shop" },
    { value: "WAREHOUSE", label: "Warehouse" },
    { value: "FACTORY", label: "Factory" },
    { value: "RESTAURANT", label: "Restaurant" },
  ],
}

export const propertyCreateSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters"),
  description: z.string().min(10, "Description must be at least 10 characters"),
  price: z.number().positive("Price must be positive").optional().nullable(),
  currency: z.string().default("KES"),
  propertyType: z.enum(["APARTMENT", "HOUSE", "LAND", "COMMERCIAL"]),
  listingPurpose: z.enum(["FOR_SALE", "FOR_RENT_LONG_TERM", "FOR_RENT_SHORT_TERM"]).optional(),
  subType: z.string().optional(),
  address: z.string().min(1, "Address is required"),
  city: z.string().min(1, "City is required"),
  region: z.string().min(1, "Region is required"),
  bedrooms: z.number().int().min(0).optional(),
  bathrooms: z.number().int().min(0).optional(),
  area: z.number().int().min(0).optional(),
  plotSize: z.number().positive("Plot size must be positive").optional().nullable(),
  plotSizeUnit: z.enum(["SQFT", "SQM", "ACRE", "HECTARE"]).optional(),
  features: z.array(z.string()).optional(),
  images: z.array(z.string()).optional(),
  coverImage: z.string().min(1, "Cover photo is required"),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  hasMultipleUnits: z.boolean().optional(),
  unitMixDescription: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.subType) {
    const allowed = (SUB_TYPES[v.propertyType] || []).map((s) => s.value)
    if (!allowed.includes(v.subType)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["subType"], message: `Invalid subType for ${v.propertyType}` })
    }
  }
  if (v.images !== undefined) {
    if (!Array.isArray(v.images) || !v.images.every((x) => typeof x === "string")) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["images"], message: "Images must be an array of strings" })
    } else if (v.images.length > 10) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["images"], message: "Maximum 10 images allowed" })
    }
  }
  if (v.coverImage && v.images) {
    if (!v.images.includes(v.coverImage)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["coverImage"], message: "Cover photo must be one of the uploaded images" })
    }
  }
  if (v.coverImage && (!v.images || v.images.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["coverImage"], message: "Cover photo must be one of the uploaded images" })
  }
})

export type PropertyCreateInput = z.infer<typeof propertyCreateSchema>