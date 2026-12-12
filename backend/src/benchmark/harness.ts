import type { OrianeContent, SearchBody, SearchContentsResponse } from '../providers/oriane.js'
import { normalizeText, tokenize } from '../discovery/planner.js'
import { eligibilityProblems, filterCandidates } from '../discovery/filters.js'
import { RANKER_NAMES, rankWith, type RankedItem, type RankerName } from './rankers.js'

export type BenchmarkClient = {
  searchContentsDetailed(body: SearchBody, options?: { projection?: 'basic' | 'default' | 'full'; limit?: number; sort?: string; timeoutMs?: number }): Promise<SearchContentsResponse>
}

/** One combined multi-channel search per intent: caption, transcript and on-screen text, exact and fuzzy. */
export function benchmarkSearchBody(intent: string): SearchBody {
  const clean = normalizeText(intent).replace(/[?!.]+$/g, '')
  const terms = tokenize(intent)
  const phrases = clean.length >= 3 ? [clean.slice(0, 160)] : []
  // Oriane caps query nesting depth at 2, so the exact/fuzzy clauses sit flat in a single OR
  // (same depth the discovery planner uses); leaf names still carry their channel for analysis.
  const variants: SearchBody[] = []
  for (const channel of ['caption', 'transcript', 'onScreenText'] as const) {
    if (phrases.length) variants.push({
      name: `${channel}-exact`,
      operator: 'and',
      filters: { [channel]: { includesExactly: { values: phrases, operator: 'or' } } },
    })
    if (terms.length) variants.push({
      name: `${channel}-fuzzy`,
      operator: 'and',
      filters: { [channel]: { includesFuzzy: { values: terms.slice(0, 8), operator: 'or' } } },
    })
  }
  return {
    name: 'benchmark-multichannel',
    operator: 'and',
    filters: { format: { includes: ['video'] } },
    queries: [{ name: 'any-channel', operator: 'or', queries: variants }],
  }
}

/** Persistent raw-response cache so every ranker scores identical candidates and re-runs cost nothing. */
export type BenchmarkCache = {
  get(queryKey: string): SearchContentsResponse | undefined
  set(queryKey: string, response: SearchContentsResponse): void
}

export const cacheKeyFor = (intent: string) => normalizeText(intent)

/** In-memory cache for tests; the CLI uses a file-backed implementation. */
export function memoryCache(entries: Record<string, SearchContentsResponse> = {}): BenchmarkCache & { entries: Map<string, SearchContentsResponse> } {
  const map = new Map(Object.entries(entries))
  return {
    entries: map,
    get: key => map.get(key),
    set: (key, response) => { map.set(key, response) },
  }
}

export type QueryBenchmark = {
  intent: string
  cacheHit: boolean
  fetchLatencyMs: number | null // null when served from cache
  creditsConsumed: number
  rawRowCount: number
  uniqueRowCount: number
  duplicateRate: number // (raw rows - unique ids) / raw rows
  rankerResults: Record<RankerName, RankedItem[]>
  rankerLatencyMs: Record<RankerName, number>
  playbackEligibility: Record<RankerName, { eligible: number; total: number }>
  warnings: string[]
}

export type BenchmarkRun = {
  queries: QueryBenchmark[]
  totals: {
    queriesPlanned: number
    queriesExecuted: number
    liveFetches: number
    cacheHits: number
    creditsConsumed: number
    creditCap: number
    meanFetchLatencyMs: number | null
    meanDuplicateRate: number
    stoppedEarly: boolean
    warnings: string[]
  }
}

export type BenchmarkOptions = {
  limit?: number // candidates fetched per query and list depth evaluated
  creditCap?: number // hard ceiling on total live spend; never exceeded
  fetchTimeoutMs?: number
  now?: () => number
}

const BASIC_CREDITS_PER_ROW = 2 // measured worst case, same reserve the discovery engine uses

export async function runBenchmark(
  client: BenchmarkClient,
  intents: string[],
  cache: BenchmarkCache,
  options: BenchmarkOptions = {},
): Promise<BenchmarkRun> {
  const limit = Math.max(1, Math.min(20, options.limit ?? 10))
  const creditCap = Math.max(0, Math.floor(options.creditCap ?? 600))
  const timeoutMs = options.fetchTimeoutMs ?? 10_000
  const now = options.now ?? (() => Date.now())
  const runWarnings: string[] = []
  let creditsConsumed = 0
  let liveFetches = 0
  let cacheHits = 0
  let stoppedEarly = false
  const queries: QueryBenchmark[] = []

  for (const intent of intents) {
    const key = cacheKeyFor(intent)
    const warnings: string[] = []
    let response = cache.get(key)
    let cacheHit = true
    let fetchLatencyMs: number | null = null
    let queryCredits = 0

    if (response) cacheHits += 1
    else {
      // Reserve worst case before spending: never let total live spend pass the cap.
      const reserve = limit * BASIC_CREDITS_PER_ROW
      if (creditsConsumed + reserve > creditCap) {
        stoppedEarly = true
        runWarnings.push(`Stopped before "${intent}": fetching it could exceed the ${creditCap} credit cap (spent ${creditsConsumed}, reserve ${reserve})`)
        break
      }
      cacheHit = false
      liveFetches += 1
      const started = now()
      try {
        response = await client.searchContentsDetailed(benchmarkSearchBody(intent), { projection: 'basic', limit, sort: 'publishedAt:desc', timeoutMs })
        fetchLatencyMs = now() - started
        queryCredits = response.metadata.creditsConsumed ?? reserve
        creditsConsumed += queryCredits
        cache.set(key, response)
      } catch (error) {
        // A failed request may still have been processed provider-side; conservatively spend the reserve.
        creditsConsumed += reserve
        warnings.push(`fetch failed: ${error instanceof Error ? error.message : String(error)}`)
        queries.push({
          intent, cacheHit, fetchLatencyMs: now() - started, creditsConsumed: reserve,
          rawRowCount: 0, uniqueRowCount: 0, duplicateRate: 0,
          rankerResults: Object.fromEntries(RANKER_NAMES.map(n => [n, []])) as unknown as QueryBenchmark['rankerResults'],
          rankerLatencyMs: Object.fromEntries(RANKER_NAMES.map(n => [n, 0])) as QueryBenchmark['rankerLatencyMs'],
          playbackEligibility: Object.fromEntries(RANKER_NAMES.map(n => [n, { eligible: 0, total: 0 }])) as QueryBenchmark['playbackEligibility'],
          warnings,
        })
        continue
      }
    }

    const rawRowCount = response.results.length
    const uniqueIds = new Set(response.results.map(r => r.id))
    const uniqueRowCount = uniqueIds.size
    const duplicateRate = rawRowCount ? Number(((rawRowCount - uniqueRowCount) / rawRowCount).toFixed(4)) : 0

    // Dedupe by stable Oriane ID before ranking: a duplicate row must not occupy two slots.
    const byId = new Map<string, OrianeContent>()
    for (const content of response.results) {
      const existing = byId.get(content.id)
      if (existing) {
        byId.set(content.id, {
          ...existing,
          ...content,
          matchedQueries: [...new Set([...(existing.matchedQueries ?? []), ...(content.matchedQueries ?? [])])],
        })
      } else byId.set(content.id, content)
    }
    const candidates = [...byId.values()]

    const rankerResults = {} as QueryBenchmark['rankerResults']
    const rankerLatencyMs = {} as QueryBenchmark['rankerLatencyMs']
    const playbackEligibility = {} as QueryBenchmark['playbackEligibility']
    for (const name of RANKER_NAMES) {
      const start = now()
      const ranked = rankWith(name, intent, candidates, limit)
      rankerLatencyMs[name] = now() - start
      rankerResults[name] = ranked
      const eligible = ranked.filter(item => eligibilityProblems(item.content).length === 0).length
      playbackEligibility[name] = { eligible, total: ranked.length }
    }

    queries.push({
      intent, cacheHit, fetchLatencyMs, creditsConsumed: queryCredits,
      rawRowCount, uniqueRowCount, duplicateRate,
      rankerResults, rankerLatencyMs, playbackEligibility, warnings,
    })
  }

  const fetchLatencies = queries.map(q => q.fetchLatencyMs).filter((v): v is number => v !== null)
  const meanFetchLatencyMs = fetchLatencies.length ? Math.round(fetchLatencies.reduce((a, b) => a + b, 0) / fetchLatencies.length) : null
  const meanDuplicateRate = queries.length ? Number((queries.reduce((a, q) => a + q.duplicateRate, 0) / queries.length).toFixed(4)) : 0

  return {
    queries,
    totals: {
      queriesPlanned: intents.length,
      queriesExecuted: queries.length,
      liveFetches,
      cacheHits,
      creditsConsumed,
      creditCap,
      meanFetchLatencyMs,
      meanDuplicateRate,
      stoppedEarly,
      warnings: runWarnings,
    },
  }
}

/** Apply the discovery eligibility/quality/safety filters, for the playback-eligibility breakdown. */
export function eligibleCandidates(candidates: OrianeContent[], minViews = 1_000) {
  return filterCandidates(candidates, minViews).kept
}
