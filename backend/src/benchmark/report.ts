import type { BenchmarkRun } from './harness.js'
import { RANKER_NAMES, type RankerName } from './rankers.js'

export type RankerSummary = {
  ranker: RankerName
  playbackEligibilityRate: number // eligible / total across all top lists
  meanOverlapWithRaw: number // mean fraction of top-5 shared with raw-oriane top-5 (1 for raw itself)
  meanRankLatencyMs: number
}

function overlapTopK(a: string[], b: string[], k: number): number {
  const sa = new Set(a.slice(0, k))
  const sb = new Set(b.slice(0, k))
  if (!sa.size || !sb.size) return 0
  const shared = [...sa].filter(id => sb.has(id)).length
  return shared / Math.max(sa.size, sb.size)
}

export function summarizeRun(run: BenchmarkRun): RankerSummary[] {
  return RANKER_NAMES.map(name => {
    let eligible = 0
    let total = 0
    let overlapSum = 0
    let overlapCount = 0
    let latencySum = 0
    for (const query of run.queries) {
      const pb = query.playbackEligibility[name]
      eligible += pb.eligible
      total += pb.total
      latencySum += query.rankerLatencyMs[name] ?? 0
      if (name !== 'raw-oriane') {
        const rawIds = query.rankerResults['raw-oriane'].map(i => i.content.id)
        const ids = query.rankerResults[name].map(i => i.content.id)
        overlapSum += overlapTopK(rawIds, ids, 5)
        overlapCount += 1
      }
    }
    return {
      ranker: name,
      playbackEligibilityRate: total ? Number((eligible / total).toFixed(4)) : 0,
      meanOverlapWithRaw: name === 'raw-oriane' ? 1 : overlapCount ? Number((overlapSum / overlapCount).toFixed(4)) : 0,
      meanRankLatencyMs: run.queries.length ? Number((latencySum / run.queries.length).toFixed(2)) : 0,
    }
  })
}

/** Markdown report: aggregate metrics only. No relevance quality metrics until human labels exist. */
export function renderReport(run: BenchmarkRun, generatedAt: string): string {
  const summaries = summarizeRun(run)
  const lines: string[] = [
    '# Pursuer Discovery Engine — Phase 5 benchmark report',
    '',
    `Generated: ${generatedAt} against the live Oriane API.`,
    '',
    '## Totals',
    '',
    `- Queries planned / executed: ${run.totals.queriesPlanned} / ${run.totals.queriesExecuted}`,
    `- Live fetches: ${run.totals.liveFetches} (cache hits: ${run.totals.cacheHits})`,
    `- Credits consumed (sum of provider \`metadata.creditsConsumed\`): **${run.totals.creditsConsumed}** (cap ${run.totals.creditCap})`,
    `- Mean fetch latency: ${run.totals.meanFetchLatencyMs ?? 'n/a'} ms`,
    `- Mean duplicate rate within raw responses: ${(run.totals.meanDuplicateRate * 100).toFixed(1)}%`,
    `- Stopped early by credit cap: ${run.totals.stoppedEarly ? 'yes' : 'no'}`,
    '',
    '## Ranker comparison (same fetched candidates for every ranker)',
    '',
    '| Ranker | Playback-eligible share of top lists | Mean top-5 overlap with raw Oriane order | Mean rank latency (ms) |',
    '| --- | --- | --- | --- |',
    ...summaries.map(s => `| ${s.ranker} | ${(s.playbackEligibilityRate * 100).toFixed(1)}% | ${s.meanOverlapWithRaw.toFixed(2)} | ${s.meanRankLatencyMs} |`),
    '',
    '## Per-query detail',
    '',
    '| Query | Rows | Unique | Dupe rate | Credits | Fetch latency (ms) | Cache |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...run.queries.map(q => `| ${q.intent.replace(/\|/g, '\\|')} | ${q.rawRowCount} | ${q.uniqueRowCount} | ${(q.duplicateRate * 100).toFixed(0)}% | ${q.creditsConsumed} | ${q.fetchLatencyMs ?? '—'} | ${q.cacheHit ? 'hit' : 'live'} |`),
    '',
    '## What is deliberately not in this report',
    '',
    'Relevance quality metrics require human relevance labels. The labelling file',
    '(`benchmark/labelling.jsonl`) is generated from this run; quality metrics are computed',
    'only after humans fill in the `relevance` column.',
  ]
  if (run.totals.warnings.length) {
    lines.push('', '## Warnings', '', ...run.totals.warnings.map(w => `- ${w}`))
  }
  const queryWarnings = run.queries.flatMap(q => q.warnings.map(w => `"${q.intent}": ${w}`))
  if (queryWarnings.length) lines.push('', ...queryWarnings.map(w => `- ${w}`))
  return lines.join('\n') + '\n'
}
