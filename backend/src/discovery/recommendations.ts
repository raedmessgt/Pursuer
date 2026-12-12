import { normalizeText, tokenize } from './planner.js'
import type { DiscoveryResult } from './types.js'

export type RecommendationWeights = {
  relevance: number
  quality: number
  freshness: number
  creatorDiversity: number
  novelty: number
}

/** Product-approved v1 defaults: relevance/quality/freshness/creator diversity/novelty. */
export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationWeights = {
  relevance: 45,
  quality: 30,
  freshness: 15,
  creatorDiversity: 5,
  novelty: 5,
}

export type RecommendationCandidate = Pick<
  DiscoveryResult,
  'orianeId' | 'title' | 'creator' | 'platform' | 'views' | 'publishedAt' | 'sourceUrl' | 'thumbnailUrl' | 'playback' | 'score' | 'matchedChannels' | 'evidence'
> & {
  /** Optional normalized overrides, each in the inclusive range 0..1. */
  relevanceScore?: number
  qualityScore?: number
  noveltyScore?: number
  /** Optional topic terms supplied by offline analysis or a review queue. */
  topics?: string[]
}

export type FeedbackSignalType = 'positive' | 'negative' | 'irrelevant' | 'seen' | 'hide_creator' | 'hide_platform'

/**
 * Offline feedback input for one ranking call. This is deliberately not a user profile,
 * session record or durable catalog state; persistence is outside v1.
 */
export type FeedbackSignal = {
  type: FeedbackSignalType
  orianeId?: string
  creator?: string
  platform?: RecommendationCandidate['platform']
  topics?: string[]
  /** Multiplies the signal's default effect. Clamped to 0..1. */
  weight?: number
  createdAt?: string
}

export type RecommendationContext = {
  seed: RecommendationCandidate
  trail?: RecommendationCandidate[]
  feedback?: FeedbackSignal[]
  now?: Date | string | number
}

export type RecommendationScoreBreakdown = {
  relevance: number
  quality: number
  freshness: number
  creatorDiversity: number
  novelty: number
  feedbackAdjustment: number
  total: number
}

export type RankedRecommendation = {
  candidate: RecommendationCandidate
  rank: number
  score: RecommendationScoreBreakdown
  explanation: string
}

export type RecommendationScoringHooks = {
  relevance?: (candidate: RecommendationCandidate, context: RecommendationContext) => number
  quality?: (candidate: RecommendationCandidate, context: RecommendationContext) => number
  freshness?: (candidate: RecommendationCandidate, context: RecommendationContext) => number
  creatorDiversity?: (candidate: RecommendationCandidate, context: RecommendationContext, selected: RecommendationCandidate[]) => number
  novelty?: (candidate: RecommendationCandidate, context: RecommendationContext, selected: RecommendationCandidate[]) => number
  feedback?: (candidate: RecommendationCandidate, feedback: FeedbackSignal[], context: RecommendationContext) => number
  final?: (breakdown: Omit<RecommendationScoreBreakdown, 'total'>, candidate: RecommendationCandidate, context: RecommendationContext) => number
}

export type RecommendationRankerOptions = {
  weights?: Partial<RecommendationWeights>
  hooks?: RecommendationScoringHooks
  now?: Date | string | number
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
const clampSigned = (value: number) => Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0))

function validateWeights(weights: RecommendationWeights) {
  const values = Object.values(weights)
  if (values.some(value => !Number.isFinite(value) || value < 0)) throw Error('Recommendation weights must be finite nonnegative numbers')
  if (!values.some(value => value > 0)) throw Error('At least one recommendation weight must be positive')
}

function termsFor(candidate: RecommendationCandidate): Set<string> {
  const text = [candidate.title, candidate.evidence?.excerpt ?? '', ...(candidate.topics ?? [])].join(' ')
  return new Set(tokenize(text))
}

function overlapScore(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  const intersection = [...a].filter(term => b.has(term)).length
  return intersection / Math.sqrt(a.size * b.size)
}

function contextTerms(context: RecommendationContext): Set<string> {
  return new Set([context.seed, ...(context.trail ?? [])].flatMap(item => [...termsFor(item)]))
}

function relevanceDefault(candidate: RecommendationCandidate, context: RecommendationContext): number {
  if (candidate.relevanceScore !== undefined) return clamp01(candidate.relevanceScore)
  const direct = overlapScore(termsFor(candidate), termsFor(context.seed))
  const trail = contextTerms(context)
  return clamp01(direct * 0.75 + overlapScore(termsFor(candidate), trail) * 0.25)
}

function qualityDefault(candidate: RecommendationCandidate): number {
  if (candidate.qualityScore !== undefined) return clamp01(candidate.qualityScore)
  return clamp01(Math.log10(Math.max(0, candidate.views) + 1) / 7)
}

function freshnessDefault(candidate: RecommendationCandidate, context: RecommendationContext): number {
  const nowValue = context.now ?? Date.now()
  const now = nowValue instanceof Date ? nowValue.getTime() : typeof nowValue === 'string' ? Date.parse(nowValue) : nowValue
  const published = Date.parse(candidate.publishedAt)
  if (!Number.isFinite(now) || !Number.isFinite(published)) return 0
  const ageDays = Math.max(0, (now - published) / 86_400_000)
  // 21-day half-life: recent short-form content scores high without hard cutoff cliffs.
  return clamp01(Math.exp((-Math.LN2 * ageDays) / 21))
}

function creatorDiversityDefault(candidate: RecommendationCandidate, context: RecommendationContext, selected: RecommendationCandidate[]): number {
  const creator = normalizeText(candidate.creator)
  const comparison = [context.seed, ...(context.trail ?? []), ...selected]
  return comparison.some(item => normalizeText(item.creator) === creator) ? 0 : 1
}

function noveltyDefault(candidate: RecommendationCandidate, context: RecommendationContext, selected: RecommendationCandidate[]): number {
  if (candidate.noveltyScore !== undefined) return clamp01(candidate.noveltyScore)
  const candidateTerms = termsFor(candidate)
  const similarities = [context.seed, ...(context.trail ?? []), ...selected].map(item => overlapScore(candidateTerms, termsFor(item)))
  return clamp01(1 - Math.max(0, ...similarities))
}

function signalApplies(signal: FeedbackSignal, candidate: RecommendationCandidate): boolean {
  const creator = normalizeText(candidate.creator)
  const topicTerms = termsFor(candidate)
  if (signal.orianeId && signal.orianeId === candidate.orianeId) return true
  if (signal.creator && normalizeText(signal.creator) === creator) return true
  if (signal.platform && signal.platform === candidate.platform) return true
  if (signal.topics?.some(topic => overlapScore(new Set(tokenize(topic)), topicTerms) >= 0.2)) return true
  return false
}

export function feedbackAdjustmentDefault(candidate: RecommendationCandidate, feedback: FeedbackSignal[]): number {
  let adjustment = 0
  for (const signal of feedback) {
    if (!signalApplies(signal, candidate)) continue
    const strength = clamp01(signal.weight ?? 1)
    if (signal.type === 'positive') adjustment += 0.2 * strength
    else if (signal.type === 'negative') adjustment -= 0.35 * strength
    else if (signal.type === 'irrelevant') adjustment -= 0.45 * strength
    else if (signal.type === 'seen') adjustment -= 0.15 * strength
    else if (signal.type === 'hide_creator' && signal.creator && normalizeText(signal.creator) === normalizeText(candidate.creator)) adjustment -= 1 * strength
    else if (signal.type === 'hide_platform' && signal.platform === candidate.platform) adjustment -= 0.8 * strength
  }
  return clampSigned(adjustment)
}

export function scoreRecommendation(
  candidate: RecommendationCandidate,
  context: RecommendationContext,
  selected: RecommendationCandidate[] = [],
  options: RecommendationRankerOptions = {},
): RecommendationScoreBreakdown {
  const weights = { ...DEFAULT_RECOMMENDATION_WEIGHTS, ...(options.weights ?? {}) }
  validateWeights(weights)
  const scoringContext = { ...context, now: context.now ?? options.now }
  const hooks = options.hooks ?? {}
  const relevance = clamp01(hooks.relevance?.(candidate, scoringContext) ?? relevanceDefault(candidate, scoringContext))
  const quality = clamp01(hooks.quality?.(candidate, scoringContext) ?? qualityDefault(candidate))
  const freshness = clamp01(hooks.freshness?.(candidate, scoringContext) ?? freshnessDefault(candidate, scoringContext))
  const creatorDiversity = clamp01(hooks.creatorDiversity?.(candidate, scoringContext, selected) ?? creatorDiversityDefault(candidate, scoringContext, selected))
  const novelty = clamp01(hooks.novelty?.(candidate, scoringContext, selected) ?? noveltyDefault(candidate, scoringContext, selected))
  const feedbackAdjustment = clampSigned(hooks.feedback?.(candidate, scoringContext.feedback ?? [], scoringContext) ?? feedbackAdjustmentDefault(candidate, scoringContext.feedback ?? []))
  const weightTotal = weights.relevance + weights.quality + weights.freshness + weights.creatorDiversity + weights.novelty
  const weighted =
    (weights.relevance * relevance +
      weights.quality * quality +
      weights.freshness * freshness +
      weights.creatorDiversity * creatorDiversity +
      weights.novelty * novelty) /
    weightTotal
  const partial = { relevance, quality, freshness, creatorDiversity, novelty, feedbackAdjustment }
  const total = clampSigned(hooks.final?.(partial, candidate, scoringContext) ?? weighted + feedbackAdjustment)
  return { ...partial, total }
}

function explain(score: RecommendationScoreBreakdown): string {
  return `relevance ${score.relevance.toFixed(2)}, quality ${score.quality.toFixed(2)}, freshness ${score.freshness.toFixed(2)}, creator diversity ${score.creatorDiversity.toFixed(2)}, novelty ${score.novelty.toFixed(2)}, feedback ${score.feedbackAdjustment.toFixed(2)}; total ${score.total.toFixed(2)}`
}

/**
 * Pure offline recommendation ranker. Greedy selection lets creator-diversity and novelty
 * respond to earlier picks while remaining deterministic for identical input ordering.
 */
export function rankRecommendations(
  candidates: RecommendationCandidate[],
  context: RecommendationContext,
  limit = 8,
  options: RecommendationRankerOptions = {},
): RankedRecommendation[] {
  const seen = new Set<string>()
  const remaining = candidates.filter(candidate => {
    if (seen.has(candidate.orianeId) || candidate.orianeId === context.seed.orianeId) return false
    seen.add(candidate.orianeId)
    return true
  })
  const selected: RecommendationCandidate[] = []
  const ranked: RankedRecommendation[] = []
  const wanted = Math.max(0, Math.min(50, Math.floor(limit)))
  while (remaining.length && ranked.length < wanted) {
    let bestIndex = 0
    let bestScore: RecommendationScoreBreakdown | null = null
    for (const [index, candidate] of remaining.entries()) {
      const score = scoreRecommendation(candidate, { ...context, now: context.now ?? options.now }, selected, options)
      if (!bestScore || score.total > bestScore.total) {
        bestIndex = index
        bestScore = score
      }
    }
    const [candidate] = remaining.splice(bestIndex, 1)
    selected.push(candidate!)
    ranked.push({ candidate: candidate!, rank: ranked.length + 1, score: bestScore!, explanation: explain(bestScore!) })
  }
  return ranked
}
