import { z } from 'zod'
import { ClipSchema, type Clip } from '../domain/clip.js'
import { DailySchema, type Daily } from './daily.js'

// devFixture marks a development-only catalog (real but unverified, or synthetic). Production refuses it.
export const ClipsFileSchema = z.strictObject({ devFixture: z.literal(true).optional(), clips: z.array(z.unknown()) })

export class CatalogError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid catalog:\n- ${issues.join('\n- ')}`)
  }
}

export type ValidCatalog = { clips: Map<string, Clip>; daily: Daily; devFixture: boolean }

/** Validates every record and the graph as a whole. Throws CatalogError listing all problems. */
export function validateCatalog(clipsInput: unknown, dailyInput: unknown): ValidCatalog {
  const issues: string[] = []
  const clips = new Map<string, Clip>()

  const file = ClipsFileSchema.safeParse(clipsInput)
  if (!file.success) issues.push(`clips file: ${z.prettifyError(file.error)}`)
  file.data?.clips.forEach((raw, i) => {
    const parsed = ClipSchema.safeParse(raw)
    if (!parsed.success) return issues.push(`clips[${i}]: ${z.prettifyError(parsed.error).replace(/\n/g, ' ')}`)
    if (clips.has(parsed.data.id)) return issues.push(`duplicate id ${parsed.data.id}`)
    clips.set(parsed.data.id, parsed.data)
  })

  for (const clip of clips.values()) {
    const seen = new Set<string>()
    for (const q of clip.questions) {
      if (!clips.has(q.targetId)) issues.push(`${clip.id}: question "${q.text}" targets missing clip ${q.targetId}`)
      if (q.targetId === clip.id) issues.push(`${clip.id}: question "${q.text}" targets itself`)
      if (seen.has(q.targetId)) issues.push(`${clip.id}: duplicate question target ${q.targetId}`)
      seen.add(q.targetId)
    }
  }

  const daily = DailySchema.safeParse(dailyInput)
  if (!daily.success) issues.push(`daily file: ${z.prettifyError(daily.error).replace(/\n/g, ' ')}`)
  else {
    for (const [date, id] of Object.entries(daily.data.schedule)) {
      if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) issues.push(`daily.schedule: invalid date ${date}`)
      if (!clips.has(id)) issues.push(`daily.schedule[${date}] references missing clip ${id}`)
    }
    daily.data.rotation.forEach((id, i) => clips.has(id) || issues.push(`daily.rotation[${i}] references missing clip ${id}`))
  }

  if (issues.length) throw new CatalogError(issues)
  return { clips, daily: daily.data!, devFixture: file.data?.devFixture === true }
}
