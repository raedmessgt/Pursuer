import { describe, expect, it, vi } from 'vitest'
import { DiscoveryEngine } from '../src/discovery/engine.js'
import type { DiscoveryClient } from '../src/discovery/types.js'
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

function mockClient(handler?: (body: SearchBody) => OrianeContent[]) {
  const search = vi.fn(async (body: SearchBody, options?: { projection?: string }) => {
    const results = handler ? handler(body) : [video('cnt_aaaaaaaaaaaaaaaaaaaaaaaaaaaa')]
    if (body.filters?.id) {
      return {
        results: results.map(r => ({
          ...r,
          media: [{ type: 'video' as const, duration: 20, caption: 'Wind tunnel testing', transcript: 'Air moves through the tunnel', onScreenText: ['WIND TUNNEL'] }],
        })),
        metadata: { creditsConsumed: 2, requestId: 'req_detail' },
      }
    }
    return { results, metadata: { creditsConsumed: 2, requestId: `req_search_${search.mock.calls.length}` } }
  })
  const createTextAsset = vi.fn(async () => ({ id: 'ast_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', metadata: { creditsConsumed: 1, requestId: 'req_asset' } }))
  return { client: { searchContentsDetailed: search, createTextAsset } satisfies DiscoveryClient, search, createTextAsset }
}

describe('DiscoveryEngine', () => {
  it('runs multi-channel searches, deduplicates by Oriane ID and returns unverified explained results', async () => {
    const { client, search } = mockClient(body => {
      const key = body.queries?.[0]?.name?.split('-')[0] ?? 'caption'
      return [video('cnt_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', { matchedQueries: [`${key}-exact`] })]
    })
    const engine = new DiscoveryEngine(client, { concurrency: 2 })
    const response = await engine.search({ intent: 'What happens inside a wind tunnel?', limit: 3, creditBudget: 20 })

    expect(search).toHaveBeenCalledTimes(4) // caption, transcript, on-screen text, then one batched top-K detail fetch
    expect(response.results).toHaveLength(1)
    expect(response.results[0]!.orianeId).toBe('cnt_aaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    expect(response.results[0]!.matchedChannels).toEqual(['caption', 'transcript', 'onScreenText'])
    expect(response.results[0]!.playback.verification).toBe('unverified')
    expect(response.results[0]!.playback.url).toContain('/embed/')
    expect(response.results[0]!.explanation).toContain('Playback remains unverified')
    expect(response.results[0]!.evidence?.excerpt.length).toBeGreaterThan(0)
    expect(response.metadata.creditsConsumed).toBe(8)
    expect(response.metadata.detailFetchCount).toBe(1)
  })

  it('caches provider responses without charging credits for cache hits', async () => {
    const { client, search } = mockClient()
    const engine = new DiscoveryEngine(client)
    const request = { intent: 'wind tunnel', creditBudget: 20 }
    const first = await engine.search(request)
    const second = await engine.search(request)

    expect(first.metadata.creditsConsumed).toBe(8)
    expect(second.metadata.creditsConsumed).toBe(0)
    expect(second.metadata.cacheHits).toBe(4)
    expect(search).toHaveBeenCalledTimes(4)
  })

  it('skips visual similarity when its estimated cost is outside the remaining budget', async () => {
    const { client, createTextAsset } = mockClient()
    const engine = new DiscoveryEngine(client, { visualCreditReserve: 6 })
    const response = await engine.search({ intent: 'wind tunnel', creditBudget: 6, includeVisual: true })

    expect(response.metadata.visualSearch).toBe('skipped-budget')
    expect(response.metadata.warnings.join(' ')).toContain('Skipped visualSimilarity')
    expect(createTextAsset).not.toHaveBeenCalled()
  })

  it('creates a text asset and executes visual similarity search when budgeted', async () => {
    const { client, search, createTextAsset } = mockClient()
    const response = await new DiscoveryEngine(client, { visualCreditReserve: 6 }).search({ intent: 'wind tunnel airflow', creditBudget: 30, includeVisual: true })

    expect(createTextAsset).toHaveBeenCalledWith('wind tunnel airflow')
    const visualCall = search.mock.calls.find(call => (call[0] as SearchBody).filters?.visualSimilarity)
    expect(visualCall).toBeTruthy()
    expect(((visualCall![0] as SearchBody).filters?.visualSimilarity as { includes: { values: { assetId: string }[] } }).includes.values[0]!.assetId).toBe('ast_aaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    expect(response.metadata.visualSearch).toBe('executed')
  })

  it('never assumes a transcript exists and excludes unsafe or ineligible records', async () => {
    const { client } = mockClient(() => [
      video('cnt_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', { media: [{ type: 'video', duration: 20, caption: 'Wind tunnel testing' }] }),
      video('cnt_bbbbbbbbbbbbbbbbbbbbbbbbbbbb', { format: 'image', caption: 'wind tunnel' }),
      video('cnt_cccccccccccccccccccccccccccc', { caption: 'wind tunnel gore beheading' }),
    ])
    const response = await new DiscoveryEngine(client).search({ intent: 'wind tunnel', creditBudget: 20 })

    expect(response.results.map(r => r.orianeId)).toEqual(['cnt_aaaaaaaaaaaaaaaaaaaaaaaaaaaa'])
    expect(response.results[0]!.evidence?.channel).not.toBe('transcript')
  })
})
