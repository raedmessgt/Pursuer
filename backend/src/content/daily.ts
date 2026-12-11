import { z } from 'zod'
import { ClipId } from '../domain/clip.js'

export const DUBAI_TZ = 'Asia/Dubai'

export const DailySchema = z.strictObject({
  // Explicit Dubai calendar date -> root clip ID.
  schedule: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ClipId),
  // Fallback for unscheduled dates: rotation[dayNumber % length], dayNumber = days since 1970-01-01 of the Dubai date.
  rotation: z.array(ClipId).min(1),
})
export type Daily = z.infer<typeof DailySchema>

const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: DUBAI_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

/** Calendar date (YYYY-MM-DD) in Asia/Dubai for the given instant, independent of server timezone. */
export function dubaiDate(now: Date): string {
  const parts = Object.fromEntries(formatter.formatToParts(now).map(p => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function selectDailyId(daily: Daily, date: string): string {
  const scheduled = daily.schedule[date]
  if (scheduled) return scheduled
  const dayNumber = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
  const n = daily.rotation.length
  return daily.rotation[((dayNumber % n) + n) % n]!
}
