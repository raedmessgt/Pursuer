import { describe, expect, it } from 'vitest'
import { planDiscovery, tokenize } from '../src/discovery/planner.js'
import { mmrSelect } from '../src/discovery/ranker.js'
import type { OrianeContent } from '../src/providers/oriane.js'

describe('planDiscovery', () => {
  it('plans caption, transcript and on-screen-text searches with exact and fuzzy clauses', () => {
    const plans = planDiscovery({ intent: 'What happens inside a wind tunnel?', platform: 'instagram' })

    expect(plans.map(p => p.channel)).toEqual(['caption', 'transcript', 'onScreenText'])
    for (const plan of plans) {
      expect(plan.body.filters?.format).toEqual({ includes: ['video'] })
      expect(plan.body.filters?.platform).toEqual({ includes: ['instagram'] })
      const group = plan.body.queries?.[0]
      expect(group?.name).toBe(`${plan.channel}-match`)
      expect(group?.operator).toBe('or')
      const nested = group?.queries ?? []
      expect(nested.map(q => q.name)).toEqual([`${plan.channel}-exact`, `${plan.channel}-fuzzy`])
      const exact = nested[0]!.filters?.[plan.channel] as { includesExactly: { values: string[] } }
      const fuzzy = nested[1]!.filters?.[plan.channel] as { includesFuzzy: { values: string[] } }
      expect(exact.includesExactly.values.join(' ')).toContain('wind tunnel')
      expect(fuzzy.includesFuzzy.values).toContain('wind')
      expect(fuzzy.includesFuzzy.values).toContain('tunnel')
    }
  })

  it('removes question stop words without dropping significant terms', () => {
    expect(tokenize('Could I float in there?')).toEqual(['float'])
  })
})

describe('mmrSelect', () => {
  const video = (id: string, creator: string, caption: string): OrianeContent => ({
    id,
    platform: 'instagram',
    platformId: id,
    platformType: 'reel',
    format: 'video',
    profileHandle: creator,
    title: caption,
    caption,
    thumbnailMediaUrl: 'https://example.test/t.webp',
    publishedAt: '2026-01-01T00:00:00.000Z',
    viewsCount: 1000,
    media: [{ type: 'video', duration: 10, caption }],
  })

  it('prefers a diverse lower-scored candidate over near-duplicates', () => {
    const selected = mmrSelect([
      { content: video('a', 'one', 'wind tunnel air flow'), score: 10 },
      { content: video('b', 'one', 'wind tunnel air flow'), score: 9.9 },
      { content: video('c', 'two', 'indoor skydiving floating'), score: 8.8 },
    ], 2)

    expect(selected.map(s => s.content.id)).toEqual(['a', 'c'])
  })
})
