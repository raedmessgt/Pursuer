import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { createCatalog } from '../src/content/catalog.js'
import { CatalogError } from '../src/content/validate.js'
import { fixtureClips, fixtureDaily } from './fixtures.js'

const devFile = () => ({ devFixture: true, clips: fixtureClips() })

describe('dev fixture mode', () => {
  it('production refuses a catalog marked devFixture', () => {
    expect(() => createCatalog(devFile(), fixtureDaily())).toThrow(CatalogError)
  })

  it('dev-fixtures refuses an unmarked catalog', () => {
    expect(() => createCatalog({ clips: fixtureClips() }, fixtureDaily(), 'dev-fixtures')).toThrow(CatalogError)
  })

  it('rejects devFixture values other than true', () => {
    expect(() => createCatalog({ devFixture: false, clips: fixtureClips() }, fixtureDaily())).toThrow(CatalogError)
  })

  it('labels every dev response, including 404s, and exposes the header to the browser', async () => {
    const app = await buildApp({ catalog: createCatalog(devFile(), fixtureDaily(), 'dev-fixtures'), corsOrigins: ['http://localhost:5173'], now: () => new Date('2026-12-12T10:00:00Z') })
    const daily = await app.inject({ url: '/api/daily', headers: { origin: 'http://localhost:5173' } })
    expect(daily.headers['x-pursuer-catalog']).toBe('dev-fixture-unverified')
    expect(String(daily.headers['access-control-expose-headers'])).toContain('X-Pursuer-Catalog')
    expect(Object.keys(daily.json())).not.toContain('devFixture')
    const missing = await app.inject('/api/clips/test_unknown')
    expect(missing.headers['x-pursuer-catalog']).toBe('dev-fixture-unverified')
    expect(missing.body).toBe('{"error":"Clip not found"}')
  })

  it('production responses carry no dev label', async () => {
    const app = await buildApp({ catalog: createCatalog({ clips: fixtureClips() }, fixtureDaily()), corsOrigins: [], now: () => new Date('2026-12-12T10:00:00Z') })
    expect((await app.inject('/api/daily')).headers['x-pursuer-catalog']).toBeUndefined()
  })
})

describe('config', () => {
  it('defaults to production and data/', () => {
    const c = loadConfig({}, [])
    expect(c.mode).toBe('production')
    expect(c.catalogDir).toBe(resolve('data'))
  })

  it('enables dev fixtures by flag or env and points at fixtures/dev', () => {
    expect(loadConfig({}, ['--dev-fixtures']).catalogDir).toBe(resolve('fixtures/dev'))
    expect(loadConfig({ CATALOG_MODE: 'dev-fixtures' }, []).mode).toBe('dev-fixtures')
  })

  it('refuses dev fixtures under NODE_ENV=production and unknown modes', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' }, ['--dev-fixtures'])).toThrow('not allowed')
    expect(() => loadConfig({ CATALOG_MODE: 'staging' }, [])).toThrow('CATALOG_MODE')
  })
})
