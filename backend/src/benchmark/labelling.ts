import type { BenchmarkRun } from './harness.js'
import { RANKER_NAMES, type RankerName } from './rankers.js'

export type LabellingRow = {
  intent: string
  orianeId: string
  title: string
  creator: string
  platform: string
  sourceUrl: string
  publishedAt: string
  views: number
  positions: Partial<Record<RankerName, number>> // 1-based top-list position per ranker, absent when not in that list
  // Human fields — to be filled by the labeller. relevance: 2 = directly answers the intent,
  // 1 = loosely related, 0 = irrelevant. playback_ok: yes/no after opening the embed.
  relevance: ''
  playback_ok: ''
  notes: ''
}

export const LABELLING_INSTRUCTIONS = [
  'For each row, open the sourceUrl, watch the video, and grade:',
  '  relevance: 2 = the video directly answers or demonstrates the intent question',
  '             1 = loosely related to the intent topic',
  '             0 = irrelevant to the intent',
  '  playback_ok: yes if the video plays or its official embed loads, no otherwise',
  'Do not reorder rows. One row per (intent, video); positions show where each ranker placed it.',
]

/** Build one row per unique (intent, video) appearing in any ranker's list. */
export function buildLabellingRows(run: BenchmarkRun, topK = 5): LabellingRow[] {
  const rows: LabellingRow[] = []
  for (const query of run.queries) {
    const byId = new Map<string, LabellingRow>()
    for (const name of RANKER_NAMES) {
      for (const item of query.rankerResults[name].slice(0, topK)) {
        let row = byId.get(item.content.id)
        if (!row) {
          const c = item.content
          const handle = c.profileHandle.replace(/^@/, '')
          const sourceUrl = c.platform === 'instagram'
            ? `https://www.instagram.com/${c.platformType === 'reel' ? 'reel' : 'p'}/${c.platformId}/`
            : c.platform === 'tiktok'
              ? `https://www.tiktok.com/@${handle}/video/${c.platformId}`
              : `https://www.youtube.com/watch?v=${c.platformId}`
          row = {
            intent: query.intent,
            orianeId: c.id,
            title: (c.title ?? c.caption?.split('\n')[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
            creator: handle,
            platform: c.platform,
            sourceUrl,
            publishedAt: c.publishedAt,
            views: c.viewsCount ?? 0,
            positions: {},
            relevance: '',
            playback_ok: '',
            notes: '',
          }
          byId.set(c.id, row)
        }
        row.positions[name] = item.position
      }
    }
    // Stable order: best minimum position first so labellers see likely-relevant rows first.
    rows.push(...[...byId.values()].sort((a, b) => Math.min(...Object.values(a.positions)) - Math.min(...Object.values(b.positions))))
  }
  return rows
}

export function toJsonl(rows: LabellingRow[]): string {
  return rows.map(row => JSON.stringify(row)).join('\n') + '\n'
}
