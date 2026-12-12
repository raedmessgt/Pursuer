import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  rankRecommendations,
  scoreRecommendation,
  type RecommendationCandidate,
} from '../src/discovery/recommendations.js'

const candidate = (id: string, overrides: Partial<RecommendationCandidate> = {}): RecommendationCandidate => ({
  orianeId: id,
  title: `Wind tunnel science ${id}`,
  creator: `creator_${id}`,
  platform: 'instagram',
  views: 100_000,
  publishedAt: '2026-12-01T00:00:00.000Z',
  sourceUrl: `https://example.test/post/${id}`,
  thumbnailUrl: `https://example.test/thumb/${id}.webp`,
  playback: { kind: 'embed', url: `https://example.test/embed/${id}`, verification: 'unverified' },
  score: 1,
  matchedChannels: ['caption'],
  evidence: { channel: 'caption', excerpt: 'wind tunnel airflow explained' },
  ...overrides,
})

const seed = candidate('seed', {
  title: 'Wind tunnel aerodynamics',
  creator: 'seed_creator',
  evidence: { channel: 'caption', excerpt: 'wind tunnel aerodynamics' },
})

describe('recommendations ranker', () => {
  it('uses the approved 45/30/15/5/5 default weights', () => {
    expect(DEFAULT_RECOMMENDATION_WEIGHTS).toEqual({ relevance: 45, quality: 30, freshness: 15, creatorDiversity: 5, novelty: 5 })

    const score = scoreRecommendation(
      candidate('a', { relevanceScore: 1, qualityScore: 1, noveltyScore: 0, creator: seed.creator }),
      { seed, now: '2026-12-12T00:00:00.000Z' },
      [],
      { now: '2026-12-12T00:00:00.000Z', hooks: { freshness: () => 0 } },
    )
    expect(score.total).toBeCloseTo(0.75, 5)
  })

  it('honors configurable component weights', () => {
    const item = candidate('weighted', { relevanceScore: 1, qualityScore: 0, noveltyScore: 0, creator: seed.creator })
    const context = { seed, now: '2026-12-12T00:00:00.000Z' }
    const options = { now: context.now, hooks: { freshness: () => 0 } }

    expect(scoreRecommendation(item, context, [], options).total).toBeCloseTo(0.45, 5)
    expect(scoreRecommendation(item, context, [], { ...options, weights: { relevance: 90, quality: 10, freshness: 0, creatorDiversity: 0, novelty: 0 } }).total).toBeCloseTo(0.9, 5)
  })

  it('prefers a diverse candidate after selecting a near-duplicate', () => {
    const first = candidate('first', { relevanceScore: 1, qualityScore: 1, creator: 'same_creator', title: 'wind tunnel airflow' })
    const duplicate = candidate('duplicate', { relevanceScore: 1, qualityScore: 1, creator: 'same_creator', title: 'wind tunnel airflow' })
    const diverse = candidate('diverse', { relevanceScore: 0.9, qualityScore: 1, creator: 'other_creator', title: 'indoor skydiving floating', evidence: { channel: 'caption', excerpt: 'indoor skydiving floating' } })

    const ranked = rankRecommendations([first, duplicate, diverse], { seed, now: '2026-12-12T00:00:00.000Z' }, 2, { now: '2026-12-12T00:00:00.000Z' })

    expect(ranked.map(item => item.candidate.orianeId)).toEqual(['first', 'diverse'])
    expect(ranked[1]!.score.creatorDiversity).toBe(1)
  })

  it('applies offline feedback signals without persistence', () => {
    const hidden = candidate('hidden', { creator: 'blocked_creator', relevanceScore: 1, qualityScore: 1 })
    const fresh = candidate('fresh', { creator: 'new_creator', relevanceScore: 0.7, qualityScore: 0.7 })
    const ranked = rankRecommendations([hidden, fresh], {
      seed,
      feedback: [{ type: 'hide_creator', creator: 'blocked_creator' }],
      now: '2026-12-12T00:00:00.000Z',
    }, 2)

    expect(ranked[0]!.candidate.orianeId).toBe('fresh')
    expect(ranked.find(item => item.candidate.orianeId === 'hidden')!.score.feedbackAdjustment).toBeLessThan(0)
  })

  it('exposes scoring hooks for offline experiments', () => {
    const item = candidate('hooked')
    const score = scoreRecommendation(item, { seed }, [], {
      hooks: {
        relevance: () => 0.2,
        feedback: () => 0.4,
        final: breakdown => breakdown.relevance + breakdown.feedbackAdjustment,
      },
    })

    expect(score.total).toBeCloseTo(0.6, 5)
  })
})
