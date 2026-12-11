// Offline ingestion: Oriane lookup -> candidate review -> verification gate -> validated publish.
// Usage: npm run ingest -- fetch | status | draft | publish [--date YYYY-MM-DD]
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { dubaiDate } from '../src/content/daily.js'
import { embedFor } from '../src/content/embed.js'
import { validateCatalog } from '../src/content/validate.js'
import type { Clip } from '../src/domain/clip.js'
import { byHandleAround, byId, byPlatformId, OrianeClient, type OrianeContent } from '../src/providers/oriane.js'

if (existsSync('.env')) process.loadEnvFile('.env')
const INGEST = resolve('ingest')
const EVIDENCE = join(INGEST, 'evidence')
const DATA = resolve(process.env.CATALOG_DIR || 'data')
const DEV_FIXTURES = resolve('fixtures/dev')

const Graph = z.object({
  root: z.string(),
  nodes: z.array(z.object({
    key: z.string(),
    sourceUrl: z.url(),
    hint: z.object({ profileHandle: z.string(), publishedOn: z.string() }),
    orianeId: z.string().nullable(),
    playbackVerifiedOn: z.array(z.string().min(1)),
  })),
  edges: z.array(z.object({ from: z.string(), to: z.string(), text: z.string(), connection: z.string(), verified: z.boolean(), evidence: z.string() })),
})
type Node = z.infer<typeof Graph>['nodes'][number]

const graph = Graph.parse(JSON.parse(await readFile(join(INGEST, 'graph.json'), 'utf8')))
const readJson = async <T>(path: string, fallback: T): Promise<T> => (existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : fallback)
const evidencePath = (key: string) => join(EVIDENCE, `${key}.json`)
const resolved = async (node: Node) => {
  const ev = await readJson<{ results: OrianeContent[] } | null>(evidencePath(node.key), null)
  return ev?.results.length === 1 && (!node.orianeId || ev.results[0]!.id === node.orianeId) ? ev.results[0]! : null
}

async function fetchAll() {
  const client = new OrianeClient(process.env.ORIANE_API_KEY ?? '')
  await mkdir(EVIDENCE, { recursive: true })
  for (const node of graph.nodes) {
    const { platform, platformRef } = embedFor(node.sourceUrl)
    // Exact lookups use the default projection (adds transcript/on-screen text for relevance review); discovery uses basic.
    // Oriane stores the Instagram shortcode and the TikTok/YouTube video ID as platformId (observed in fetch results).
    const exact = node.orianeId ? byId(node.orianeId) : byPlatformId(platform, platformRef)
    const request = exact ?? byHandleAround(node.hint.profileHandle, node.hint.publishedOn)
    const results = await client.searchContents(request, exact ? { projection: 'default', limit: 1 } : { projection: 'basic', limit: 20 })
    await writeFile(evidencePath(node.key), JSON.stringify({ fetchedAt: new Date().toISOString(), request, results }, null, 2))
    console.log(`\n[${node.key}] ${node.sourceUrl} -> ${results.length} result(s)${exact ? '' : ' (candidates: set orianeId in graph.json, then fetch again)'}`)
    for (const r of results)
      console.log(`  ${r.id}  ${r.platform}/${r.platformType}  @${r.profileHandle}  ${r.publishedAt}  views=${r.viewsCount}  platformId=${r.platformId}  "${(r.title || r.caption || '').slice(0, 70).replace(/\s+/g, ' ')}"`)
  }
}

async function status() {
  for (const node of graph.nodes) {
    const r = await resolved(node)
    console.log(`[${node.key}] id=${r?.id ?? 'UNRESOLVED'} embed=${embedFor(node.sourceUrl).embedUrl} phones=${node.playbackVerifiedOn.join(', ') || 'NONE'}`)
    if (r) console.log(`   thumbnail=${r.thumbnailMediaUrl ?? 'NONE'} transcript=${r.media.some(m => m.transcript) ? 'yes' : 'no'}`)
  }
  for (const e of graph.edges) console.log(`[${e.from} -> ${e.to}] "${e.text}" verified=${e.verified} evidence=${e.evidence ? 'yes' : 'NONE'}`)
}

const titleFrom = (r: OrianeContent) => {
  const text = (r.title || r.caption?.split('\n')[0] || '').replace(/\s+/g, ' ').trim()
  return text.length <= 100 ? text : `${text.slice(0, text.lastIndexOf(' ', 99) > 40 ? text.lastIndexOf(' ', 99) : 99)}…`
}

/** Builds clips from fetched evidence. humanGates=false is only for the dev fixture draft. */
async function build(humanGates: boolean) {
  const problems: string[] = []
  const records = new Map<string, OrianeContent>()
  for (const node of graph.nodes) {
    const r = await resolved(node)
    if (!r) problems.push(`${node.key}: not resolved to exactly one Oriane record (run fetch)`)
    else records.set(node.key, r)
    if (humanGates && node.playbackVerifiedOn.length < 2) problems.push(`${node.key}: embed playback verified on ${node.playbackVerifiedOn.length}/2 phones`)
  }
  if (humanGates) for (const e of graph.edges) if (!e.verified || !e.evidence.trim()) problems.push(`${e.from} -> ${e.to}: relevance not verified with evidence`)

  const clips: Clip[] = []
  for (const node of graph.nodes) {
    const r = records.get(node.key)
    if (!r) continue
    const embed = embedFor(node.sourceUrl)
    const title = titleFrom(r)
    if (r.platform !== embed.platform) problems.push(`${node.key}: Oriane platform ${r.platform} != source ${embed.platform}`)
    if (r.format !== 'video') problems.push(`${node.key}: Oriane format is ${r.format}, not video`)
    if (r.viewsCount == null) problems.push(`${node.key}: Oriane has no view count`)
    if (!r.thumbnailMediaUrl) problems.push(`${node.key}: Oriane has no thumbnail`)
    if (!title) problems.push(`${node.key}: no title or caption`)
    clips.push({
      id: r.id,
      title,
      creator: r.profileHandle.replace(/^@/, ''),
      platform: r.platform,
      views: r.viewsCount ?? -1,
      publishedAt: new Date(r.publishedAt).toISOString(),
      sourceUrl: embed.sourceUrl,
      thumbnailUrl: r.thumbnailMediaUrl ?? '',
      playback: { kind: 'embed', url: embed.embedUrl },
      questions: graph.edges
        .filter(e => e.from === node.key && records.has(e.to))
        .map(e => ({ text: e.text, targetId: records.get(e.to)!.id, connection: e.connection })),
    })
  }
  if (problems.length) {
    console.error(`Refusing to ${humanGates ? 'publish' : 'draft'}:\n- ${problems.join('\n- ')}`)
    process.exit(1)
  }
  return { clips, rootId: records.get(graph.root)!.id }
}

async function publish(date: string) {
  const { clips, rootId } = await build(true)
  // Retain every previously published clip; replace only records being republished.
  const existing = await readJson<{ clips: Clip[] }>(join(DATA, 'clips.json'), { clips: [] })
  const merged = new Map(existing.clips.map(c => [c.id, c]))
  for (const c of clips) merged.set(c.id, c)
  const daily = await readJson<{ schedule: Record<string, string>; rotation: string[] }>(join(DATA, 'daily.json'), { schedule: {}, rotation: [] })
  if (daily.schedule[date] && daily.schedule[date] !== rootId) throw Error(`${date} is already scheduled to ${daily.schedule[date]}; choose another --date`)
  daily.schedule[date] = rootId
  if (!daily.rotation.includes(rootId)) daily.rotation.push(rootId)

  const clipsFile = { clips: [...merged.values()] }
  validateCatalog(clipsFile, daily)
  await mkdir(DATA, { recursive: true })
  await writeFile(join(DATA, 'clips.json'), JSON.stringify(clipsFile, null, 2) + '\n')
  await writeFile(join(DATA, 'daily.json'), JSON.stringify(daily, null, 2) + '\n')
  console.log(`Published ${clips.length} clips (catalog total ${clipsFile.clips.length}); ${date} root = ${rootId}`)
}

/** DEVELOPMENT ONLY: real Oriane metadata without human relevance/playback sign-off, marked so production refuses it. */
async function draft() {
  const { clips, rootId } = await build(false)
  const clipsFile = { devFixture: true as const, clips }
  const daily = { schedule: {}, rotation: [rootId] }
  validateCatalog(clipsFile, daily)
  await mkdir(DEV_FIXTURES, { recursive: true })
  await writeFile(join(DEV_FIXTURES, 'clips.json'), JSON.stringify(clipsFile, null, 2) + '\n')
  await writeFile(join(DEV_FIXTURES, 'daily.json'), JSON.stringify(daily, null, 2) + '\n')
  console.log(`DEV FIXTURE (unverified) written to ${DEV_FIXTURES}: ${clips.length} clips, root ${rootId}. Not servable in production mode.`)
}

const [command, ...args] = process.argv.slice(2)
const dateArg = args[args.indexOf('--date') + 1]
const date = args.includes('--date') && dateArg ? dateArg : dubaiDate(new Date())
if (command === 'fetch') await fetchAll()
else if (command === 'status') await status()
else if (command === 'publish') await publish(date)
else if (command === 'draft') await draft()
else console.log('Usage: npm run ingest -- fetch | status | draft | publish [--date YYYY-MM-DD]')
