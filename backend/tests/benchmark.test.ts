import { describe, expect, it, vi } from 'vitest'
import { benchmarkSearchBody, memoryCache, runBenchmark } from '../src/benchmark/harness.js'
import { multiChannelScore, rankWith, RANKER_NAMES } from '../src/benchmark/rankers.js'
import { buildLabellingRows, toJsonl } from '../src/benchmark/labelling.js'
import { renderReport, summarizeRun } from '../src/benchmark/report.js'
import { BENCHMARK_QUERIES } from '../src/benchmark/queries.js'
import type { OrianeContent, SearchBody } from '../src/providers/oriane.js'

const video = (id: string, overrides: Partial<OrianeContent> = {}): OrianeContent => ({
  id,
  matchedQueries: [],
  platform: 'instagram',
  platformId: `abc_${id}`,
  platformType: 'reel',
  format: 'video',
  profileHandle: `creator_${id}`,
  title: `Wind tunnel answer ${id}`,
  caption: 'How a wind tunnel pushes air around a car',
  thumbnailMediaUrl: `https://example.test/${id}.webp`,
  publishedAt: '2026-01-01T00:00:00.000Z',
  viewsCount: 5_000,
  media: [{ type: 'video', duration: 20, caption: 'Wind tunnel testing', transcript: null, onScreenText: null }],
  ...overrides,
})

const responseWith = (results: OrianeContent[], credits = 20) => ({
  results,
  metadata: { creditsConsumed: credits, requestId: 'req_test' },
})

function mockClient(handler: (body: SearchBody) => OrianeContent[], credits = 20) {
  const search = vi.fn(async (body: SearchBody) => responseWith(handler(body), credits))
  return { client: { searchContentsDetailed: search }, search }
}

describe('benchmark queries', () => {
  it('ships at least 20 diverse intents', () => {
    expect(BENCHMARK_QUERIES.length).toBeGreaterThanOrEqual(20)
    expect(new Set(BENCHMARK_QUERIES).size).toBe(BENCHMARK_QUERIES.length)
  })
})

describe('benchmarkSearchBody', () => {
  it('builds one combined multi-channel search with video format mandatory', () => {
    const body = benchmarkSearchBody('What happens inside a wind tunnel?')
    expect(body.filters).toMatchObject({ format: { includes: ['video'] } })
    const variants = body.queries?.[0]?.queries?.map(q => q.name) ?? []
    expect(variants).toEqual(['caption-exact', 'caption-fuzzy', 'transcript-exact', 'transcript-fuzzy', 'onScreenText-exact', 'onScreenText-fuzzy'])
  })
})

describe('rankWith', () => {
  const candidates = [
    video('cnt_a', { caption: 'unrelated cooking recipe', matchedQueries: [] }),
    video('cnt_b', { caption: 'wind tunnel air flow explained', matchedQueries: ['caption-exact'] }),
    video('cnt_c', { caption: 'wind tunnel test', matchedQueries: ['caption-exact', 'onScreenText-exact'], media: [{ type: 'video', duration: 30, caption: 'wind tunnel', transcript: 'inside the wind tunnel', onScreenText: ['WIND TUNNEL'] }] }),
  ]

  it('raw-oriane preserves provider order', () => {
    const ranked = rankWith('raw-oriane', 'wind tunnel', candidates, 3)
    expect(ranked.map(r => r.content.id)).toEqual(['cnt_a', 'cnt_b', 'cnt_c'])
    expect(ranked[0]!.position).toBe(1)
  })

  it('lexical reranks by relevance instead of provider order', () => {
    const ranked = rankWith('lexical', 'wind tunnel', candidates, 3)
    expect(ranked[0]!.content.id).not.toBe('cnt_a')
  })

  it('multichannel scoring rewards agreement across channels', () => {
    const single = video('x', { matchedQueries: ['caption-exact'] })
    const multi = video('y', { matchedQueries: ['caption-exact', 'onScreenText-exact', 'transcript-fuzzy'] })
    expect(multiChannelScore('wind tunnel', multi)).toBeGreaterThan(multiChannelScore('wind tunnel', single))
  })

  it('every ranker emits at most limit items with sequential positions', () => {
    for (const name of RANKER_NAMES) {
      const ranked = rankWith(name, 'wind tunnel', candidates, 2)
      expect(ranked.length).toBeLessThanOrEqual(2)
      expect(ranked.map(r => r.position)).toEqual(ranked.map((_, i) => i + 1))
    }
  })
})

describe('runBenchmark', () => {
  it('fetches once per query, evaluates all four rankers on identical candidates and measures metrics', async () => {
    const { client, search } = mockClient(() => [
      video('cnt_1', { matchedQueries: ['caption-exact'] }),
      video('cnt_1', { matchedQueries: ['transcript-fuzzy'] }), // duplicate row, merged
      video('cnt_2'),
    ])
    const cache = memoryCache()
    const run = await runBenchmark(client, ['wind tunnel test?'], cache, { limit: 5, creditCap: 600 })

    expect(search).toHaveBeenCalledTimes(1)
    expect(run.queries).toHaveLength(1)
    const q = run.queries[0]!
    expect(q.rawRowCount).toBe(3)
    expect(q.uniqueRowCount).toBe(2)
    expect(q.duplicateRate).toBeCloseTo(1 / 3, 3)
    expect(q.creditsConsumed).toBe(20)
    expect(q.cacheHit).toBe(false)
    for (const name of RANKER_NAMES) {
      expect(q.rankerResults[name].length).toBeGreaterThan(0)
      expect(q.playbackEligibility[name].total).toBe(q.rankerResults[name].length)
    }
    // merged duplicate keeps both channel evidences
    const merged = q.rankerResults['raw-oriane'].find(r => r.content.id === 'cnt_1')!
    expect(merged.content.matchedQueries).toEqual(expect.arrayContaining(['caption-exact', 'transcript-fuzzy']))
    expect(run.totals.creditsConsumed).toBe(20)
  })

  it('serves repeats from cache with zero additional credits and zero latency spend', async () => {
    const { client, search } = mockClient(() => [video('cnt_1')])
    const cache = memoryCache()
    const first = await runBenchmark(client, ['q one'], cache, { creditCap: 600 })
    const second = await runBenchmark(client, ['q one'], cache, { creditCap: 600 })
    expect(search).toHaveBeenCalledTimes(1)
    expect(first.totals.creditsConsumed).toBe(20)
    expect(second.totals.creditsConsumed).toBe(0)
    expect(second.queries[0]!.cacheHit).toBe(true)
    expect(second.queries[0]!.fetchLatencyMs).toBeNull()
    expect(second.totals.cacheHits).toBe(1)
  })

  it('never exceeds the credit cap: reserves worst case before each fetch and stops early', async () => {
    const { client, search } = mockClient(() => [video('cnt_1')], 10) // limit 5 -> reserve 10 per query
    const cache = memoryCache()
    const intents = Array.from({ length: 10 }, (_, i) => `query ${i}`)
    const run = await runBenchmark(client, intents, cache, { limit: 5, creditCap: 35 })
    // each query reserves 5*2=10 worst case; cap 35 -> at most 3 fetches (30), 4th would hit 40 > 35
    expect(search.mock.calls.length).toBeLessThanOrEqual(3)
    expect(run.totals.creditsConsumed).toBeLessThanOrEqual(35)
    expect(run.totals.stoppedEarly).toBe(true)
    expect(run.totals.warnings[0]).toContain('credit cap')
  })

  it('counts a failed fetch conservatively against the budget and continues', async () => {
    const search = vi.fn(async () => { throw new Error('provider boom') })
    const cache = memoryCache()
    const run = await runBenchmark({ searchContentsDetailed: search }, ['q fail'], cache, { limit: 5, creditCap: 600 })
    expect(run.queries[0]!.warnings[0]).toContain('provider boom')
    expect(run.totals.creditsConsumed).toBe(10) // worst-case reserve for 5 rows
    expect(run.queries[0]!.rankerResults['lexical']).toEqual([])
  })
})

describe('labelling file', () => {
  it('emits one row per unique video per intent with positions per ranker and blank label fields', async () => {
    const { client } = mockClient(() => [video('cnt_1'), video('cnt_2', { caption: 'other' })])
    const run = await runBenchmark(client, ['wind tunnel?'], memoryCache(), { creditCap: 100 })
    const rows = buildLabellingRows(run, 5)
    expect(rows).toHaveLength(2)
    const row = rows.find(r => r.orianeId === 'cnt_1')!
    expect(row.intent).toBe('wind tunnel?')
    expect(row.positions['raw-oriane']).toBe(1)
    expect(row.relevance).toBe('')
    expect(row.playback_ok).toBe('')
    expect(row.sourceUrl).toContain('instagram.com')
    const jsonl = toJsonl(rows)
    expect(jsonl.trim().split('\n')).toHaveLength(2)
    expect(() => JSON.parse(jsonl.split('\n')[0]!)).not.toThrow()
  })

  it('never contains precision or nDCG fields', async () => {
    const { client } = mockClient(() => [video('cnt_1')])
    const run = await runBenchmark(client, ['q'], memoryCache(), { creditCap: 100 })
    const jsonl = toJsonl(buildLabellingRows(run))
    expect(jsonl).not.toMatch(/precision|ndcg/i)
  })
})

describe('report', () => {
  it('renders aggregate metrics without relevance quality metrics', async () => {
    const { client } = mockClient(() => [video('cnt_1'), video('cnt_2', { format: 'image', media: [] })])
    const run = await runBenchmark(client, ['wind tunnel?'], memoryCache(), { creditCap: 100 })
    const summaries = summarizeRun(run)
    expect(summaries).toHaveLength(4)
    const raw = summaries.find(s => s.ranker === 'raw-oriane')!
    expect(raw.meanOverlapWithRaw).toBe(1)
    expect(raw.playbackEligibilityRate).toBeLessThan(1) // cnt_2 is an image, ineligible
    const md = renderReport(run, '2026-12-12T00:00:00Z')
    expect(md).toContain('Credits consumed')
    expect(md).toContain('duplicate rate')
    expect(md).not.toMatch(/precision@5|ndcg@10/i)
  })
})
