import { describe, expect, it } from 'vitest'
import { allocateChannelRows } from '../src/discovery/engine.js'
import { planDiscovery, tokenize, topicTerms } from '../src/discovery/planner.js'
import { mmrSelect } from '../src/discovery/ranker.js'
import type { OrianeContent } from '../src/providers/oriane.js'

describe('planDiscovery', () => {
  it('plans flat caption, transcript and on-screen-text searches with exact and fuzzy clauses', () => {
    const plans = planDiscovery({ intent: 'What happens inside a wind tunnel?', platform: 'instagram' })

    expect(plans.map(p => p.channel)).toEqual(['caption', 'transcript', 'onScreenText'])
    for (const plan of plans) {
      expect(plan.body.filters?.format).toEqual({ includes: ['video'] })
      expect(plan.body.filters?.platform).toEqual({ includes: ['instagram'] })
      expect(plan.body.queries).toBeUndefined()
      const text = plan.body.filters?.[plan.channel] as {
        operator: string
        includesExactly: { values: string[]; operator: string }
        includesFuzzy: { values: string[]; operator: string }
      }
      expect(text.operator).toBe('or')
      expect(text.includesExactly.operator).toBe('or')
      expect(text.includesFuzzy.operator).toBe('or')
      expect(text.includesExactly.values).toEqual(['wind tunnel'])
      expect(text.includesExactly.values.join(' ')).not.toContain('what happens')
      expect(text.includesFuzzy.values).toEqual(['wind', 'tunnel'])
    }
  })

  it('strips generic question noise so provider search targets core topic terms', () => {
    expect(topicTerms('What happens inside a wind tunnel?')).toEqual(['wind', 'tunnel'])
    expect(planDiscovery({ intent: 'What happens?' })).toEqual([])
  })

  it('balances row allocation across channels instead of letting caption consume the budget', () => {
    const plans = planDiscovery({ intent: 'wind tunnel' })
    expect([...allocateChannelRows(plans, 4, 12).values()]).toEqual([2, 1, 1])
    const allocated = [...allocateChannelRows(plans, 6, 12).values()]
    expect(allocated.every(rows => rows > 0)).toBe(true)
    expect(allocated.reduce((sum, rows) => sum + rows, 0)).toBe(6)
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
