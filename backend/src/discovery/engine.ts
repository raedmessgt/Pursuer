import { byIds, type OrianeContent, type ResponseMetadata, type SearchBody, type SearchContentsResponse } from '../providers/oriane.js'
import { filterCandidates } from './filters.js'
import { planDiscovery } from './planner.js'
import { evidenceFor, explanationFor, lexicalScore, matchedChannels, mmrSelect } from './ranker.js'
import { mapWithConcurrency, TtlCache } from './runtime.js'
import type { DiscoveryClient, DiscoveryEngineOptions, DiscoveryRequest, DiscoveryResponse, DiscoveryResult } from './types.js'

type CachedSearch = SearchContentsResponse & { cacheHit?: boolean }

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
  return JSON.stringify(value)
}

function playbackFor(content: OrianeContent) {
  const handle = content.profileHandle.replace(/^@/, '')
  if (content.platform === 'instagram') {
    const type = content.platformType === 'reel' ? 'reel' : 'p'
    return {
      sourceUrl: `https://www.instagram.com/${type}/${content.platformId}/`,
      playback: { kind: 'embed' as const, url: `https://www.instagram.com/${type}/${content.platformId}/embed/`, verification: 'unverified' as const },
    }
  }
  if (content.platform === 'tiktok') {
    return {
      sourceUrl: `https://www.tiktok.com/@${handle}/video/${content.platformId}`,
      playback: { kind: 'embed' as const, url: `https://www.tiktok.com/player/v1/${content.platformId}`, verification: 'unverified' as const },
    }
  }
  return {
    sourceUrl: `https://www.youtube.com/watch?v=${content.platformId}`,
    playback: { kind: 'embed' as const, url: `https://www.youtube.com/embed/${content.platformId}`, verification: 'unverified' as const },
  }
}

function titleFrom(content: OrianeContent) {
  const text = (content.title || content.caption?.split('\n')[0] || 'Untitled Oriane video').replace(/\s+/g, ' ').trim()
  return text.length <= 100 ? text : `${text.slice(0, 97).trimEnd()}…`
}

function mergeContent(existing: OrianeContent, incoming: OrianeContent): OrianeContent {
  return {
    ...existing,
    ...incoming,
    matchedQueries: [...new Set([...(existing.matchedQueries ?? []), ...(incoming.matchedQueries ?? [])])],
    media: incoming.media?.length ? incoming.media : existing.media,
  }
}

export class DiscoveryEngine {
  private readonly cache: TtlCache<SearchContentsResponse>
  private readonly assetCache: TtlCache<{ id: string; metadata: ResponseMetadata }>

  constructor(private readonly client: DiscoveryClient, private readonly options: DiscoveryEngineOptions = {}) {
    const now = options.now ?? (() => Date.now())
    this.cache = new TtlCache(options.cacheTtlMs ?? 15 * 60_000, now)
    this.assetCache = new TtlCache(options.cacheTtlMs ?? 24 * 60 * 60_000, now)
  }

  async search(request: DiscoveryRequest): Promise<DiscoveryResponse> {
    const limit = Math.max(1, Math.min(20, request.limit ?? 8))
    const creditBudget = Math.max(0, request.creditBudget ?? this.options.creditBudget ?? 12)
    const candidateLimit = this.options.candidateLimit ?? 12
    const detailLimit = Math.max(limit, this.options.detailLimit ?? limit * 2)
    const timeoutMs = this.options.timeoutMs ?? 8_000
    const warnings: string[] = []
    const providerRequestIds: string[] = []
    let creditsConsumed = 0
    let cacheHits = 0
    let providerRequests = 0
    let queriesExecuted = 0
    let visualSearch: DiscoveryResponse['metadata']['visualSearch'] = request.includeVisual ? 'executed' : 'not-requested'

    const spend = (metadata: ResponseMetadata) => {
      const credits = metadata.creditsConsumed ?? 0
      creditsConsumed += credits
      if (metadata.requestId) providerRequestIds.push(metadata.requestId)
      return credits
    }
    const remaining = () => creditBudget - creditsConsumed

    const cachedSearch = async (body: SearchBody, projection: 'basic' | 'default', max: number, sort?: string): Promise<CachedSearch> => {
      const key = stableStringify({ body, projection, max, sort })
      const hit = this.cache.get(key)
      if (hit) {
        cacheHits += 1
        return { ...hit, metadata: { ...hit.metadata, creditsConsumed: 0 }, cacheHit: true }
      }
      providerRequests += 1
      const response = await this.client.searchContentsDetailed(body, { projection, limit: max, sort, timeoutMs })
      spend(response.metadata)
      this.cache.set(key, response)
      return response
    }

    const planned = planDiscovery(request)
    let reservedCredits = 0
    const runnable = planned.filter(plan => {
      if (reservedCredits + plan.estimatedCredits <= creditBudget) {
        reservedCredits += plan.estimatedCredits
        return true
      }
      warnings.push(`Skipped ${plan.name}: estimated credit cost exceeds the credit budget`)
      return false
    })

    const searchOutcomes = await mapWithConcurrency(runnable, this.options.concurrency ?? 2, async plan => {
      queriesExecuted += 1
      try {
        return await cachedSearch(plan.body, 'basic', candidateLimit, 'publishedAt:desc')
      } catch (error) {
        warnings.push(`${plan.name} failed: ${error instanceof Error ? error.message : String(error)}`)
        return { results: [], metadata: {} } satisfies CachedSearch
      }
    })

    const byId = new Map<string, OrianeContent>()
    for (const response of searchOutcomes) {
      for (const content of response.results) {
        const existing = byId.get(content.id)
        byId.set(content.id, existing ? mergeContent(existing, content) : content)
      }
    }

    if (request.includeVisual) {
      const visualCost = this.options.visualCreditReserve ?? 6
      if (remaining() < visualCost) {
        visualSearch = 'skipped-budget'
        warnings.push('Skipped visualSimilarity: estimated asset plus search cost exceeds remaining credit budget')
      } else {
        try {
          const text = (request.visualText ?? request.intent).slice(0, 300)
          const assetKey = stableStringify({ text })
          let asset = this.assetCache.get(assetKey)
          if (!asset) {
            providerRequests += 1
            asset = await this.client.createTextAsset(text)
            spend(asset.metadata)
            this.assetCache.set(assetKey, asset)
          } else cacheHits += 1
          queriesExecuted += 1
          const visual = await cachedSearch({
            name: 'visual-search',
            operator: 'and',
            filters: {
              format: { includes: ['video'] },
              visualSimilarity: { includes: { values: [{ assetId: asset.id, minScore: 0.55, maxScore: 1 }], operator: 'or' } },
              ...(request.platform ? { platform: { includes: [request.platform] } } : {}),
            },
          }, 'basic', candidateLimit, 'visualSimilarity')
          for (const content of visual.results) {
            const tagged = { ...content, matchedQueries: [...new Set([...(content.matchedQueries ?? []), 'visual-search'])] }
            const existing = byId.get(content.id)
            byId.set(content.id, existing ? mergeContent(existing, tagged) : tagged)
          }
        } catch (error) {
          warnings.push(`visualSimilarity failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }

    const resultsBeforeFiltering = byId.size
    const prefiltered = filterCandidates([...byId.values()], request.minViews ?? 1_000)
    const preliminary = prefiltered.kept
      .map(content => ({ content, score: lexicalScore(request.intent, content) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, detailLimit)

    let detailed = new Map<string, OrianeContent>()
    let detailFetchCount = 0
    if (preliminary.length && remaining() >= 1) {
      detailFetchCount = preliminary.length
      try {
        const response = await cachedSearch(byIds(preliminary.map(p => p.content.id)), 'default', preliminary.length)
        detailed = new Map(response.results.map(content => [content.id, content]))
      } catch (error) {
        warnings.push(`top-K detail fetch failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    } else if (preliminary.length) warnings.push('Skipped top-K detail fetch: no remaining credit budget')

    const enriched = preliminary.map(({ content }) => {
      const detail = detailed.get(content.id)
      return detail ? mergeContent(content, detail) : content
    })
    const filtered = filterCandidates(enriched, request.minViews ?? 1_000)
    const ranked = filtered.kept.map(content => ({ content, score: lexicalScore(request.intent, content) }))
    const selected = mmrSelect(ranked, limit)

    const results: DiscoveryResult[] = selected.map(({ content, score }) => {
      const playback = playbackFor(content)
      return {
        orianeId: content.id,
        title: titleFrom(content),
        creator: content.profileHandle.replace(/^@/, ''),
        platform: content.platform,
        views: content.viewsCount ?? 0,
        publishedAt: new Date(content.publishedAt).toISOString(),
        sourceUrl: playback.sourceUrl,
        thumbnailUrl: content.thumbnailMediaUrl!,
        playback: playback.playback,
        score,
        matchedChannels: matchedChannels(content),
        explanation: explanationFor(request.intent, content, score),
        evidence: evidenceFor(request.intent, content),
      }
    })

    return {
      intent: request.intent,
      results,
      metadata: {
        creditsConsumed,
        creditBudget,
        budgetExceeded: creditsConsumed > creditBudget,
        cacheHits,
        providerRequests,
        queriesPlanned: planned.length + (request.includeVisual ? 1 : 0),
        queriesExecuted,
        resultsBeforeFiltering,
        resultsAfterFiltering: filtered.kept.length,
        detailFetchCount,
        visualSearch,
        warnings,
        providerRequestIds,
      },
    }
  }
}
