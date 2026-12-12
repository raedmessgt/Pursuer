import { byIds, type OrianeContent, type ResponseMetadata, type SearchBody, type SearchContentsResponse } from '../providers/oriane.js'
import { filterCandidates } from './filters.js'
import { planDiscovery } from './planner.js'
import { evidenceFor, explanationFor, lexicalScore, matchedChannels, mmrSelect } from './ranker.js'
import { mapWithConcurrency, TtlCache } from './runtime.js'
import type { DiscoveryClient, DiscoveryEngineOptions, DiscoveryRequest, DiscoveryResponse, DiscoveryResult } from './types.js'

type CachedSearch = SearchContentsResponse & { cacheHit?: boolean }

// Oriane worst-case costs confirmed by live API testing: basic search rows cost 2 credits/row,
// default-projection detail rows cost 24 credits/row, and creating an asset costs 2 credits.
const BASIC_CREDITS_PER_ROW = 2
const DEFAULT_CREDITS_PER_ROW = 24
const CREATE_ASSET_CREDITS = 2

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
  return JSON.stringify(value)
}

/** Worst-case reservation ledger. Reservations are made synchronously before any request is launched. */
class CreditLedger {
  private spent = 0
  private reserved = 0

  constructor(readonly budget: number) {}

  available() {
    return Math.max(0, Math.floor(this.budget - this.spent - this.reserved))
  }

  reserve(cost: number) {
    if (cost > this.available()) return false
    this.reserved += cost
    return true
  }

  release(cost: number) {
    this.reserved = Math.max(0, this.reserved - cost)
  }

  settle(cost: number, actualCredits: number) {
    this.release(cost)
    this.spent += actualCredits
  }

  get spentCredits() {
    return this.spent
  }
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
    const creditBudget = Math.max(0, Math.floor(request.creditBudget ?? this.options.creditBudget ?? 12))
    const candidateLimit = Math.max(1, Math.min(100, this.options.candidateLimit ?? 12))
    const detailLimit = Math.max(limit, this.options.detailLimit ?? limit * 2)
    const timeoutMs = this.options.timeoutMs ?? 8_000
    const ledger = new CreditLedger(creditBudget)
    const warnings: string[] = []
    const providerRequestIds: string[] = []
    let cacheHits = 0
    let providerRequests = 0
    let queriesExecuted = 0
    let visualSearch: DiscoveryResponse['metadata']['visualSearch'] = request.includeVisual ? 'executed' : 'not-requested'

    const recordMetadata = (metadata: ResponseMetadata) => {
      if (metadata.requestId) providerRequestIds.push(metadata.requestId)
    }

    const cachedSearch = async (
      body: SearchBody,
      projection: 'basic' | 'default',
      rows: number,
      reservedCredits: number,
      sort?: string,
    ): Promise<CachedSearch> => {
      const key = stableStringify({ body, projection, rows, sort })
      const hit = this.cache.get(key)
      if (hit) {
        ledger.release(reservedCredits)
        cacheHits += 1
        return { ...hit, metadata: { ...hit.metadata, creditsConsumed: 0 }, cacheHit: true }
      }
      providerRequests += 1
      try {
        const response = await this.client.searchContentsDetailed(body, { projection, limit: rows, sort, timeoutMs })
        // Missing metadata is treated as full worst-case spend rather than free.
        ledger.settle(reservedCredits, response.metadata.creditsConsumed ?? reservedCredits)
        recordMetadata(response.metadata)
        this.cache.set(key, response)
        return response
      } catch (error) {
        // A timed-out or failed provider request may still have been processed; conservatively spend the reservation.
        ledger.settle(reservedCredits, reservedCredits)
        throw error
      }
    }

    const createAsset = async (text: string, reservedCredits: number) => {
      const key = stableStringify({ text })
      const hit = this.assetCache.get(key)
      if (hit) {
        ledger.release(reservedCredits)
        cacheHits += 1
        return hit
      }
      providerRequests += 1
      try {
        const asset = await this.client.createTextAsset(text)
        ledger.settle(reservedCredits, asset.metadata.creditsConsumed ?? reservedCredits)
        recordMetadata(asset.metadata)
        this.assetCache.set(key, asset)
        return asset
      } catch (error) {
        ledger.settle(reservedCredits, reservedCredits)
        throw error
      }
    }

    const planned = planDiscovery(request)
    const executions: { plan: (typeof planned)[number]; rows: number; reservedCredits: number }[] = []
    for (const plan of planned) {
      const affordableRows = Math.floor(ledger.available() / BASIC_CREDITS_PER_ROW)
      if (affordableRows < 1) {
        warnings.push(`Stopped before ${plan.name}: credit budget exhausted`)
        break
      }
      const rows = Math.min(candidateLimit, affordableRows)
      const reservedCredits = rows * BASIC_CREDITS_PER_ROW
      if (!ledger.reserve(reservedCredits)) {
        warnings.push(`Stopped before ${plan.name}: credit budget exhausted`)
        break
      }
      executions.push({ plan, rows, reservedCredits })
    }

    // Queries may run concurrently only because every lane has already reserved its full worst-case cost.
    const searchOutcomes = await mapWithConcurrency(executions, this.options.concurrency ?? 2, async execution => {
      queriesExecuted += 1
      try {
        return await cachedSearch(execution.plan.body, 'basic', execution.rows, execution.reservedCredits, 'publishedAt:desc')
      } catch (error) {
        warnings.push(`${execution.plan.name} failed: ${error instanceof Error ? error.message : String(error)}`)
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
      const minimumCost = CREATE_ASSET_CREDITS + BASIC_CREDITS_PER_ROW
      if (ledger.available() < minimumCost) {
        visualSearch = 'skipped-budget'
        warnings.push('Skipped visualSimilarity: credit budget cannot cover asset creation plus one basic result row')
      } else {
        try {
          if (!ledger.reserve(CREATE_ASSET_CREDITS)) throw Error('asset reservation failed')
          const text = (request.visualText ?? request.intent).slice(0, 300)
          const asset = await createAsset(text, CREATE_ASSET_CREDITS)
          const rows = Math.min(candidateLimit, Math.floor(ledger.available() / BASIC_CREDITS_PER_ROW))
          if (rows < 1) {
            visualSearch = 'skipped-budget'
            warnings.push('Skipped visualSimilarity search: no remaining credit budget after asset creation')
          } else {
            const reservedCredits = rows * BASIC_CREDITS_PER_ROW
            if (!ledger.reserve(reservedCredits)) throw Error('visual search reservation failed')
            queriesExecuted += 1
            const visual = await cachedSearch({
              name: 'visual-search',
              operator: 'and',
              filters: {
                format: { includes: ['video'] },
                visualSimilarity: { includes: { values: [{ assetId: asset.id, minScore: 0.55, maxScore: 1 }], operator: 'or' } },
                ...(request.platform ? { platform: { includes: [request.platform] } } : {}),
              },
            }, 'basic', rows, reservedCredits, 'visualSimilarity')
            for (const content of visual.results) {
              const tagged = { ...content, matchedQueries: [...new Set([...(content.matchedQueries ?? []), 'visual-search'])] }
              const existing = byId.get(content.id)
              byId.set(content.id, existing ? mergeContent(existing, tagged) : tagged)
            }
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
    const wantedDetailRows = preliminary.length
    const affordableDetailRows = Math.floor(ledger.available() / DEFAULT_CREDITS_PER_ROW)
    const detailRows = Math.min(wantedDetailRows, affordableDetailRows)
    if (detailRows > 0) {
      detailFetchCount = detailRows
      const reservedCredits = detailRows * DEFAULT_CREDITS_PER_ROW
      if (ledger.reserve(reservedCredits)) {
        try {
          const response = await cachedSearch(byIds(preliminary.slice(0, detailRows).map(p => p.content.id)), 'default', detailRows, reservedCredits)
          detailed = new Map(response.results.map(content => [content.id, content]))
        } catch (error) {
          warnings.push(`top-K detail fetch failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      } else warnings.push('Skipped top-K detail fetch: credit budget exhausted')
    } else if (wantedDetailRows) warnings.push('Skipped top-K detail fetch: no remaining credit budget')

    const enriched = preliminary.map(({ content }) => {
      const detail = detailed.get(content.id)
      return detail ? mergeContent(content, detail) : content
    })
    const filtered = filterCandidates(enriched, request.minViews ?? 1_000)
    const ranked = filtered.kept.map(content => ({ content, score: lexicalScore(request.intent, content) }))
    const selected = mmrSelect(ranked, limit)
    const creditsConsumed = ledger.spentCredits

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
