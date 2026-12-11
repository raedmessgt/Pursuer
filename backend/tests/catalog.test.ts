import { describe, expect, it } from 'vitest'
import { CatalogError, validateCatalog } from '../src/content/validate.js'
import { fixtureClips, fixtureDaily } from './fixtures.js'

const issuesOf = (clips: unknown, daily: unknown = fixtureDaily()) => {
  try {
    validateCatalog(clips, daily)
    return []
  } catch (e) {
    if (e instanceof CatalogError) return e.issues
    throw e
  }
}
const withClip = (patch: Record<string, unknown>, index = 1) => {
  const clips: Record<string, unknown>[] = fixtureClips()
  clips[index] = { ...clips[index], ...patch }
  return { clips }
}

describe('catalog validation', () => {
  it('accepts a valid graph', () => {
    expect(validateCatalog({ clips: fixtureClips() }, fixtureDaily()).clips.size).toBe(4)
  })

  it('rejects duplicate ids', () => {
    expect(issuesOf({ clips: [...fixtureClips(), fixtureClips()[1]] })).toContain('duplicate id test_a')
  })

  it('rejects dangling and self-referencing question targets', () => {
    const clips = fixtureClips()
    clips[1]!.questions = [{ text: 'Gone?', targetId: 'test_missing', connection: 'x' }, { text: 'Me?', targetId: 'test_a', connection: 'x' }]
    const issues = issuesOf({ clips })
    expect(issues.some(i => i.includes('targets missing clip test_missing'))).toBe(true)
    expect(issues.some(i => i.includes('targets itself'))).toBe(true)
  })

  it.each([
    ['creator with @', { creator: '@someone' }],
    ['negative views', { views: -1 }],
    ['fractional views', { views: 1.5 }],
    ['non-ISO date', { publishedAt: '12 Dec 2026' }],
    ['unknown platform', { platform: 'vimeo' }],
    ['permalink as playback', { playback: { kind: 'embed', url: 'https://example.test/post/test_a' } }],
    ['unknown playback kind', { playback: { kind: 'thumbnail', url: 'https://example.test/x' } }],
    ['non-https thumbnail', { thumbnailUrl: 'http://example.test/t.jpg' }],
    ['extra field', { likes: 3 }],
    ['comma in id', { id: 'a,b' }],
  ])('rejects %s', (_name, patch) => {
    expect(issuesOf(withClip(patch)).length).toBeGreaterThan(0)
  })

  it('rejects daily references to missing clips and an empty rotation', () => {
    expect(issuesOf({ clips: fixtureClips() }, { schedule: { '2026-12-12': 'test_nope' }, rotation: ['test_root'] })).toEqual([
      'daily.schedule[2026-12-12] references missing clip test_nope',
    ])
    expect(issuesOf({ clips: fixtureClips() }, { schedule: {}, rotation: [] }).length).toBeGreaterThan(0)
  })
})
