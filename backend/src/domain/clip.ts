import { z } from 'zod'

// URL-safe and comma-free so IDs survive `?trail=id1,id2` without escaping.
export const ClipId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'id must be URL-safe ([A-Za-z0-9_-])')

const httpsUrl = z.url({ protocol: /^https$/ })

export const QuestionSchema = z.strictObject({
  text: z.string().trim().min(1),
  targetId: ClipId,
  connection: z.string().trim().min(1),
})

export const ClipSchema = z
  .strictObject({
    id: ClipId,
    title: z.string().trim().min(1),
    creator: z.string().trim().min(1).refine(s => !s.startsWith('@'), 'creator must not start with @'),
    platform: z.enum(['instagram', 'tiktok', 'youtube']),
    views: z.number().int().nonnegative(),
    publishedAt: z.iso.datetime({ offset: true }),
    sourceUrl: httpsUrl,
    thumbnailUrl: httpsUrl,
    playback: z.strictObject({ kind: z.enum(['video', 'embed']), url: httpsUrl }),
    questions: z.array(QuestionSchema),
  })
  .refine(c => c.playback.url !== c.sourceUrl, { message: 'playback.url must not be the post permalink', path: ['playback', 'url'] })

export type Clip = z.infer<typeof ClipSchema>
export type Question = z.infer<typeof QuestionSchema>
