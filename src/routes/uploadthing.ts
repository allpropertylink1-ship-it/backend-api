import { createUploadthing, createRouteHandler, type FileRouter } from "uploadthing/express"

const f = createUploadthing()

const fileRouter = {
  kycDocument: f({
    image: { maxFileSize: "8MB", maxFileCount: 5 },
    pdf: { maxFileSize: "8MB", maxFileCount: 2 },
  })
    .middleware(async ({ req }) => {
      const user = (req as any).user
      if (!user) throw new Error("Unauthorized")
      return { userId: user.userId }
    })
    .onUploadComplete(async ({ file }) => {
      console.log("KYC doc uploaded:", file.url)
    }),
} satisfies FileRouter

export type OurFileRouter = typeof fileRouter

export const uploadthingHandler = createRouteHandler({ router: fileRouter })
