import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { createCatalog, loadCatalog, type Catalog } from '../src/content/catalog.js'
import { fixtureClips, fixtureDaily } from './fixtures.js'

const ORIGIN = 'http://localhost:5173'
const CLIP_KEYS = ['creator', 'id', 'platform', 'playback', 'publishedAt', 'questions', 'sourceUrl', 'thumbnailUrl', 'title', 'views']

const appAt = (iso: string, catalog: Catalog = createCatalog({ clips: fixtureClips() }, fixtureDaily())) =>
  buildApp({ catalog, corsOrigins: [ORIGIN], now: () => new Date(iso) })

describe('GET /api/daily', () => {
  it('returns the scheduled Dubai-day root with the exact v1 shape', async () => {
    const app = await appAt('2026-12-12T10:00:00Z')
    const res = await app.inject('/api/daily')
    expect(res.statusCode).toBe(200)
    expect(Object.keys(res.json()).sort()).toEqual(CLIP_KEYS)
    expect(res.json().id).toBe('test_root')
  })

  it('switches root at Dubai midnight', async () => {
    expect((await (await appAt('2026-12-12T19:59:59Z')).inject('/api/daily')).json().id).toBe('test_root')
    expect((await (await appAt('2026-12-12T20:00:00Z')).inject('/api/daily')).json().id).toBe('test_root2')
  })
})

describe('GET /api/clips/:id', () => {
  it('resolves both first-fork branches; leaves end with an empty questions array', async () => {
    const app = await appAt('2026-12-12T10:00:00Z')
    const root = (await app.inject('/api/daily')).json()
    expect(root.questions).toHaveLength(2)
    for (const q of root.questions) {
      const res = await app.inject(`/api/clips/${encodeURIComponent(q.targetId)}`)
      expect(res.statusCode).toBe(200)
      expect(res.json().id).toBe(q.targetId)
      expect(res.json().questions).toEqual([])
    }
  })

  it('returns exactly {"error":"Clip not found"} for unknown ids', async () => {
    const res = await (await appAt('2026-12-12T10:00:00Z')).inject('/api/clips/test_unknown')
    expect(res.statusCode).toBe(404)
    expect(res.body).toBe('{"error":"Clip not found"}')
  })

  it('replays a historical root after the daily pick changes and after restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pursuer-'))
    await writeFile(join(dir, 'clips.json'), JSON.stringify({ clips: fixtureClips() }))
    await writeFile(join(dir, 'daily.json'), JSON.stringify(fixtureDaily()))
    const nextDay = await appAt('2026-12-13T10:00:00Z', await loadCatalog(dir))
    expect((await nextDay.inject('/api/daily')).json().id).toBe('test_root2')
    const old = await nextDay.inject('/api/clips/test_root')
    expect(old.statusCode).toBe(200)
    expect(old.json().questions.map((q: { targetId: string }) => q.targetId)).toEqual(['test_a', 'test_b'])
  })
})

describe('CORS', () => {
  it('allows the configured frontend origin only', async () => {
    const app = await appAt('2026-12-12T10:00:00Z')
    const ok = await app.inject({ url: '/api/daily', headers: { origin: ORIGIN } })
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN)
    const bad = await app.inject({ url: '/api/daily', headers: { origin: 'https://evil.example' } })
    expect(bad.headers['access-control-allow-origin']).toBeUndefined()
  })
})
