import type { Clip } from '../domain/clip.js'
import type { OrianeContent } from '../providers/oriane.js'
import type { DiscoveryEngine } from './engine.js'
import { normalizeText, topicTerms } from './planner.js'
import type { DiscoveryMetadata, DiscoveryResult } from './types.js'

export type CuriosityBranchPlan = {
  key: string
  topic: string
  question: string
  intent: string
  rationale: string
}

export type CuriosityTrailContext = {
  clipIds: string[]
  creators: string[]
  connections: string[]
}

export type CuriosityOptions = {
  branchCount?: number
  focusTopics?: string[]
}

export type CuriosityRequest = CuriosityOptions & {
  seed: Clip
  trail?: Clip[]
  limitPerBranch?: number
  creditBudget?: number
  platform?: OrianeContent['platform']
  minViews?: number
}

export type CuriosityBranch = CuriosityBranchPlan & {
  candidates: DiscoveryResult[]
  targetCandidate: DiscoveryResult | null
  discovery: DiscoveryMetadata
}

export type CuriosityResponse = {
  seedId: string
  trail: CuriosityTrailContext
  branches: CuriosityBranch[]
  metadata: {
    creditsConsumed: number
    creditBudget: number
    branchesPlanned: number
    branchesExecuted: number
    cacheHits: number
    providerRequests: number
    warnings: string[]
    providerRequestIds: string[]
  }
}

const GENERIC_TOPIC_TERMS = new Set(['official', 'video', 'clip', 'watch', 'new', 'reel', 'tiktok', 'youtube', 'shorts'])

function cleanTopic(topic: string): string {
  const terms = topicTerms(topic).filter(term => !GENERIC_TOPIC_TERMS.has(term))
  return terms.slice(0, 3).join(' ')
}

function slug(text: string): string {
  return normalizeText(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'topic'
}

function templatesFor(topic: string): string[] {
  return [
    `How does ${topic} work?`,
    `What else uses ${topic}?`,
    `What happens when ${topic} goes wrong?`,
    `Who invented ${topic}?`,
  ]
}

/**
 * Deterministic offline rabbit-hole planner. It proposes follow-up questions without LLM calls
 * and without implying that any resulting discovery candidate has entered the verified catalog.
 */
export function planCuriosityBranches(seed: Clip, trail: Clip[] = [], options: CuriosityOptions = {}): CuriosityBranchPlan[] {
  const branchCount = Math.max(1, Math.min(5, Math.floor(options.branchCount ?? 3)))
  const contextText = [seed.title, ...seed.questions.flatMap(question => [question.text, question.connection])].join(' ')
  const explicitTopics = (options.focusTopics ?? []).map(cleanTopic).filter(Boolean)
  const derivedTopics = [cleanTopic(contextText), cleanTopic(seed.title)].filter(Boolean)
  const topics = [...new Set([...explicitTopics, ...derivedTopics])]
  if (!topics.length) return []

  const existingQuestions = new Set([seed, ...trail].flatMap(clip => clip.questions.map(question => normalizeText(question.text))))
  const plans: CuriosityBranchPlan[] = []
  for (const topic of topics) {
    for (const question of templatesFor(topic)) {
      if (plans.length >= branchCount) break
      if (existingQuestions.has(normalizeText(question))) continue
      const key = slug(`${topic}-${plans.length + 1}`)
      plans.push({
        key,
        topic,
        question,
        intent: `"${topic}" ${question}`,
        rationale: `Extends the "${seed.title}" rabbit hole around ${topic} while staying outside the already offered trail questions.`,
      })
    }
    if (plans.length >= branchCount) break
  }
  return plans
}

function trailContext(seed: Clip, trail: Clip[]): CuriosityTrailContext {
  const clips = [seed, ...trail]
  return {
    clipIds: [...new Set(clips.map(clip => clip.id))],
    creators: [...new Set(clips.map(clip => clip.creator))],
    connections: [...new Set(clips.flatMap(clip => clip.questions.map(question => question.connection)))],
  }
}

function emptyMetadata(creditBudget: number): DiscoveryMetadata {
  return {
    creditsConsumed: 0,
    creditBudget,
    budgetExceeded: false,
    cacheHits: 0,
    providerRequests: 0,
    queriesPlanned: 0,
    queriesExecuted: 0,
    resultsBeforeFiltering: 0,
    resultsAfterFiltering: 0,
    detailFetchCount: 0,
    visualSearch: 'not-requested',
    warnings: [],
    providerRequestIds: [],
  }
}

/**
 * Offline curiosity engine. It uses the isolated DiscoveryEngine as a library only;
 * nothing here is registered as a route or made part of the v1 Clip/catalog contract.
 */
export class CuriosityEngine {
  constructor(private readonly discovery: DiscoveryEngine) {}

  async explore(request: CuriosityRequest): Promise<CuriosityResponse> {
    const trail = request.trail ?? []
    const context = trailContext(request.seed, trail)
    const plans = planCuriosityBranches(request.seed, trail, request)
    const totalBudget = Math.max(0, Math.floor(request.creditBudget ?? 36))
    const limitPerBranch = Math.max(1, Math.min(10, Math.floor(request.limitPerBranch ?? 3)))
    const warnings: string[] = []
    const branches: CuriosityBranch[] = []
    const knownIds = new Set(context.clipIds)

    for (const [index, plan] of plans.entries()) {
      // Splitting the caller's offline budget keeps one branch from consuming every lane.
      // Any remainder is assigned to the final branch deterministically.
      const baseBudget = plans.length ? Math.floor(totalBudget / plans.length) : 0
      const branchBudget = index === plans.length - 1 ? totalBudget - baseBudget * (plans.length - 1) : baseBudget
      try {
        const discovery = await this.discovery.search({
          intent: plan.intent,
          limit: limitPerBranch,
          creditBudget: branchBudget,
          platform: request.platform,
          minViews: request.minViews,
        })
        const candidates = discovery.results
          .filter(result => !knownIds.has(result.orianeId))
          .map(result => ({
            ...result,
            playback: { ...result.playback, verification: 'unverified' as const },
          }))
        for (const candidate of candidates) knownIds.add(candidate.orianeId)
        branches.push({ ...plan, candidates, targetCandidate: candidates[0] ?? null, discovery: discovery.metadata })
      } catch (error) {
        warnings.push(`${plan.key} failed: ${error instanceof Error ? error.message : String(error)}`)
        branches.push({ ...plan, candidates: [], targetCandidate: null, discovery: emptyMetadata(branchBudget) })
      }
    }

    return {
      seedId: request.seed.id,
      trail: context,
      branches,
      metadata: {
        creditsConsumed: branches.reduce((sum, branch) => sum + branch.discovery.creditsConsumed, 0),
        creditBudget: totalBudget,
        branchesPlanned: plans.length,
        branchesExecuted: branches.length,
        cacheHits: branches.reduce((sum, branch) => sum + branch.discovery.cacheHits, 0),
        providerRequests: branches.reduce((sum, branch) => sum + branch.discovery.providerRequests, 0),
        warnings: [...warnings, ...branches.flatMap(branch => branch.discovery.warnings)],
        providerRequestIds: branches.flatMap(branch => branch.discovery.providerRequestIds),
      },
    }
  }
}
