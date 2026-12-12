// Phase 5 benchmark runner: live Oriane fetches with a persistent raw-response cache.
// Usage: ORIANE_API_KEY=... npm run benchmark
// Raw cached responses stay in benchmark/cache/ (gitignored, private evidence — never committed).
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { OrianeClient } from '../src/providers/oriane.js'
import { BENCHMARK_QUERIES } from '../src/benchmark/queries.js'
import { cacheKeyFor, runBenchmark, type BenchmarkCache } from '../src/benchmark/harness.js'
import { buildLabellingRows, toJsonl, LABELLING_INSTRUCTIONS } from '../src/benchmark/labelling.js'
import { renderReport } from '../src/benchmark/report.js'
import type { SearchContentsResponse } from '../src/providers/oriane.js'

const CREDIT_CAP = 600
const CACHE_DIR = new URL('../benchmark/cache/', import.meta.url).pathname
const OUT_DIR = new URL('../benchmark/', import.meta.url).pathname

function fileCache(dir: string): BenchmarkCache {
  mkdirSync(dir, { recursive: true })
  const fileFor = (key: string) => join(dir, `${encodeURIComponent(key)}.json`)
  return {
    get(key) {
      const file = fileFor(key)
      if (!existsSync(file)) return undefined
      return JSON.parse(readFileSync(file, 'utf8')) as SearchContentsResponse
    },
    set(key, response) {
      writeFileSync(fileFor(key), JSON.stringify(response))
    },
  }
}

async function main() {
  const apiKey = process.env.ORIANE_API_KEY
  if (!apiKey) {
    console.error('ORIANE_API_KEY is not set; live benchmark cannot run.')
    process.exit(1)
  }
  const cachedCount = existsSync(CACHE_DIR) ? readdirSync(CACHE_DIR).filter(f => f.endsWith('.json')).length : 0
  console.log(`Benchmark: ${BENCHMARK_QUERIES.length} queries, credit cap ${CREDIT_CAP}, cached responses present: ${cachedCount}`)

  const client = new OrianeClient(apiKey)
  const cache = fileCache(CACHE_DIR)
  const before = new Set(existsSync(CACHE_DIR) ? readdirSync(CACHE_DIR) : [])
  void before

  const run = await runBenchmark(client, BENCHMARK_QUERIES, cache, { limit: 10, creditCap: CREDIT_CAP })

  mkdirSync(OUT_DIR, { recursive: true })
  const generatedAt = new Date().toISOString()
  writeFileSync(join(OUT_DIR, 'report.md'), renderReport(run, generatedAt))

  const rows = buildLabellingRows(run, 5)
  const header = LABELLING_INSTRUCTIONS.map(l => `# ${l}`).join('\n')
  writeFileSync(join(OUT_DIR, 'labelling.jsonl'), `${header}\n${toJsonl(rows)}`)

  console.log(`Credits consumed this run: ${run.totals.creditsConsumed} (cap ${CREDIT_CAP})`)
  console.log(`Queries executed: ${run.totals.queriesExecuted}/${run.totals.queriesPlanned}, live fetches: ${run.totals.liveFetches}, cache hits: ${run.totals.cacheHits}`)
  console.log(`Mean fetch latency: ${run.totals.meanFetchLatencyMs ?? 'n/a'} ms, mean duplicate rate: ${run.totals.meanDuplicateRate}`)
  console.log(`Labelling rows: ${rows.length}`)
  for (const warning of [...run.totals.warnings, ...run.queries.flatMap(q => q.warnings)]) console.warn(`warning: ${warning}`)
  console.log('Wrote benchmark/report.md and benchmark/labelling.jsonl')
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
