import type { OrianeContent, SearchBody } from '../providers/oriane.js'
import type { DiscoveryChannel, DiscoveryRequest, PlannedQuery } from './types.js'

const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'can', 'could', 'did', 'do', 'does', 'for', 'from', 'how', 'i', 'in', 'inside', 'into', 'is', 'it', 'me', 'of', 'on', 'or', 'the', 'there', 'to', 'was', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you'])

export const normalizeText = (text: string) => text.toLowerCase().replace(/[“”]/g, '"').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

export function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9]+/i)
    .filter(token => token.length > 1 && !STOP_WORDS.has(token))
}

function phrasesFor(intent: string): string[] {
  const clean = normalizeText(intent).replace(/[?!.]+$/g, '')
  const quoted = [...clean.matchAll(/"([^"]{2,120})"/g)].map(m => m[1]!.trim()).filter(Boolean)
  const unquoted = clean.replace(/"([^"]{2,120})"/g, ' ').replace(/\s+/g, ' ').trim()
  const phrases = [...quoted]
  if (unquoted.length >= 3) phrases.push(unquoted.slice(0, 160))
  const significant = tokenize(unquoted)
  if (significant.length >= 3) phrases.push(significant.slice(0, 5).join(' '))
  return [...new Set(phrases)].slice(0, 3)
}

function channelBody(channel: Exclude<DiscoveryChannel, 'visualSimilarity'>, phrases: string[], terms: string[], platform?: OrianeContent['platform']): SearchBody {
  const queries: SearchBody[] = []
  if (phrases.length) queries.push({
    name: `${channel}-exact`,
    operator: 'and',
    filters: { [channel]: { includesExactly: { values: phrases, operator: 'or' } } },
  })
  if (terms.length) queries.push({
    name: `${channel}-fuzzy`,
    operator: 'and',
    filters: { [channel]: { includesFuzzy: { values: terms.slice(0, 8), operator: 'or' } } },
  })
  return {
    name: `${channel}-search`,
    operator: 'and',
    filters: {
      format: { includes: ['video'] },
      ...(platform ? { platform: { includes: [platform] } } : {}),
    },
    // Root AND keeps format/platform mandatory; the nested OR permits either exact or fuzzy textual evidence.
    queries: [{ name: `${channel}-match`, operator: 'or', queries }],
  }
}

/** Deterministic cheap query planner: no LLM call and basic projections only at this stage. */
export function planDiscovery(request: DiscoveryRequest): PlannedQuery[] {
  const intent = normalizeText(request.intent)
  if (!intent) return []
  const phrases = phrasesFor(intent)
  const terms = tokenize(intent)
  const channels: Exclude<DiscoveryChannel, 'visualSimilarity'>[] = ['caption', 'transcript', 'onScreenText']
  return channels.map(channel => ({
    name: `${channel}-search`,
    channel,
    phrases,
    terms,
    body: channelBody(channel, phrases, terms, request.platform),
  }))
}
