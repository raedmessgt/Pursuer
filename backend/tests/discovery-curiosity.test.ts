import { describe, expect, it, vi } from 'vitest'
import type { Clip } from '../src/domain/clip.js'
import { CuriosityEngine, planCuriosityBranches } from '../src/discovery/curiosity.js'
import { DiscoveryEngine } from '../src/discovery/engine.js'
import type { DiscoveryClient } from '../src/discovery/types.js'
import type { OrianeContent, SearchBody } from '../src/providers/oriane.js'

const clip = (id: string, questions: Clip['questions'] = []): Clip => ({
  id,
  title: 'Mercedes wind tunnel testing clip',
  creator: 'mercedesamgf1',
  platform: 'instagram',
  views: 1_000_000,
  publishedAt: '2026-01-01T00:00:00.000Z',
  sourceUrl: `https://example.test/post/${id}`,
  thumbnailUrl: `https://example.test/thumb/${id}.webp`,
  playback: { kind: 'embed', url: `https://example.test/embed/${id}` },
  questions,
})

const video = (id: string, overrides: Partial<OrianeContent> = {}): OrianeContent => ({
  id,
  matchedQueries: [],
  platform: 'instagram',
  platformId: `abc_${id}`,
  platformType: 'reel',
  format: 'video',
  profileHandle: `creator_${id}`,
  title: `Wind tunnel answer ${id}`,
  caption: 'Wind tunnel airflow and aerodynamics testing',
  thumbnailMediaUrl: `https://example.test/${id}.webp`,
  publishedAt: '2026-01-01T00:00:00.000Z',
  viewsCount: 5_000,
  media: [{ type: 'video', duration: 20, caption: 'Wind tunnel testing' }],
  ...overrides,
})

function mockClient() {
  const search = vi.fn(async (body: SearchBody, options?: { projection?: string; limit?: number }) => {
    const rows = options?.limit ?? 0
    if (body.filters?.id) {
      const ids = ((body.filters.id as { includes: string[] }).includes ?? []) as string[]
      return {
        results: ids.map(id => video(id, { media: [{ type: 'video', duration: 20, caption: 'Wind tunnel testing', transcript: 'Air moves through the tunnel', onScreenText: ['WIND TUNNEL'] }] })),
        metadata: { creditsConsumed: rows * 24, requestId: `req_detail_${ids[0]}` },
      }
    }
    const serialized = JSON.stringify(body)
    const suffix = serialized.includes('invented') ? 'history' : serialized.includes('wrong') ? 'failure' : serialized.includes('uses') ? 'applications' : 'mechanics'
    const id = `cnt_${suffix}`
    const channel = body.name?.split('-')[0] ?? 'caption'
    return { results: [video(id, { matchedQueries: [`${channel}-search`] })], metadata: { creditsConsumed: rows * 2, requestId: `req_${channel}_${suffix}` } }
  })
  const createTextAsset = vi.fn(async () => ({ id: 'ast_test', metadata: { creditsConsumed: 2 } }))
  return { client: { searchContentsDetailed: search, createTextAsset } satisfies DiscoveryClient, search }
}

describe('curiosity engine', () => {
  it('plans deterministic follow-up rabbit-hole questions around a seed topic', () => {
    const seed = clip('cnt_seed')
    const branches = planCuriosityBranches(seed, [], { focusTopics: ['wind tunnel'], branchCount: 3 })

    expect(branches).toHaveLength(3)
    expect(branches.map(branch => branch.question)).toEqual([
      'How does wind tunnel work?',
      'What else uses wind tunnel?',
      'What happens when wind tunnel goes wrong?',
    ])
    expect(branches.every(branch => branch.intent.startsWith('"wind tunnel"'))).toBe(true)
  })

  it('does not repeat a question already offered on the trail', () => {
    const seed = clip('cnt_seed', [{ text: 'How does wind tunnel work?', targetId: 'cnt_answer', connection: 'Mechanics' }])
    const branches = planCuriosityBranches(seed, [], { focusTopics: ['wind tunnel'], branchCount: 2 })

    expect(branches.map(branch => branch.question)).not.toContain('How does wind tunnel work?')
  })

  it('uses mocked Oriane discovery offline and keeps every playback candidate unverified', async () => {
    const { client } = mockClient()
    const engine = new CuriosityEngine(new DiscoveryEngine(client))
    const response = await engine.explore({
      seed: clip('cnt_seed'),
      focusTopics: ['wind tunnel'],
      branchCount: 3,
      limitPerBranch: 2,
      creditBudget: 288,
    })

    expect(response.branches).toHaveLength(3)
    expect(response.branches.every(branch => branch.targetCandidate !== null)).toBe(true)
    expect(response.branches.flatMap(branch => branch.candidates).every(candidate => candidate.playback.verification === 'unverified')).toBe(true)
    expect(new Set(response.branches.map(branch => branch.targetCandidate?.orianeId)).size).toBe(3)
    expect(response.trail.clipIds).toEqual(['cnt_seed'])
    expect(response.metadata.creditsConsumed).toBeLessThanOrEqual(288)
    expect(response.metadata.providerRequests).toBeGreaterThan(0)
  })
})
