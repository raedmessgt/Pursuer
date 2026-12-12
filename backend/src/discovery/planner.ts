import type { OrianeContent, SearchBody } from '../providers/oriane.js'
import type { ChannelBudgetShares, DiscoveryChannel, DiscoveryRequest, PlannedQuery, TextDiscoveryChannel } from './types.js'

const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'can', 'could', 'did', 'do', 'does', 'for', 'from', 'how', 'i', 'in', 'inside', 'into', 'is', 'it', 'me', 'of', 'on', 'or', 'the', 'there', 'to', 'was', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you'])

export const normalizeText = (text: string) => text.toLowerCase().replace(/[“”]/g, '"').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

export function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9]+/i)
    .filter(token => token.length > 1 && !STOP_WORDS.has(token))
}

const QUERY_NOISE_WORDS = new Set([
  'actually',
  'anything',
  'everything',
  'explain',
  'happen',
  'happens',
  'happening',
  'know',
  'mean',
  'meaning',
  'means',
  'really',
  'show',
  'something',
  'tell',
  'thing',
  'things',
  'want',
  'wonder',
])

/** Terms suitable for provider search: stop words plus generic question phrasing removed. */
export function topicTerms(text: string): string[] {
  return tokenize(text).filter(token => !QUERY_NOISE_WORDS.has(token))
}

function isQuestionLike(text: string, original: string): boolean {
  return /[?]\s*$/.test(original) || /^(are|can|could|did|do|does|how|is|what|when|where|which|who|why)\b/.test(text)
}

function phrasesFor(intent: string): string[] {
  const clean = normalizeText(intent).replace(/[?!.]+$/g, '')
  const quoted = [...clean.matchAll(/"([^"]{2,120})"/g)].map(m => m[1]!.trim()).filter(Boolean)
  const unquoted = clean.replace(/"([^"]{2,120})"/g, ' ').replace(/\s+/g, ' ').trim()
  const phrases = [...quoted]
  const significant = topicTerms(unquoted)
  // Natural-language questions otherwise match generic phrasing such as "what happens".
  // Search the stripped topic phrase first, and omit the full noisy question text.
  if (significant.length >= 2) phrases.push(significant.slice(0, 2).join(' '))
  if (unquoted.length >= 3 && !isQuestionLike(unquoted, intent)) phrases.push(unquoted.slice(0, 160))
  return [...new Set(phrases)].slice(0, 3)
}

function channelBody(channel: Exclude<DiscoveryChannel, 'visualSimilarity'>, phrases: string[], terms: string[], platform?: OrianeContent['platform']): SearchBody {
  // Oriane rejects query trees deeper than two levels. Keep the text conditions in one flat
  // field filter; the field-level OR means either exact phrase or fuzzy term evidence matches.
  const textFilter: Record<string, unknown> = { operator: 'or' }
  if (phrases.length) textFilter.includesExactly = { values: phrases, operator: 'or' }
  if (terms.length) textFilter.includesFuzzy = { values: terms.slice(0, 8), operator: 'or' }
  return {
    name: `${channel}-search`,
    operator: 'and',
    filters: {
      format: { includes: ['video'] },
      ...(platform ? { platform: { includes: [platform] } } : {}),
      [channel]: textFilter,
    },
  }
}

export const DEFAULT_CHANNEL_BUDGET_SHARES: Record<TextDiscoveryChannel, number> = {
  caption: 50,
  transcript: 25,
  onScreenText: 25,
}

function normalizedBudgetShares(overrides?: ChannelBudgetShares): Record<TextDiscoveryChannel, number> {
  const raw = { ...DEFAULT_CHANNEL_BUDGET_SHARES, ...(overrides ?? {}) }
  const entries = Object.entries(raw) as [TextDiscoveryChannel, number][]
  if (entries.some(([, value]) => !Number.isFinite(value) || value < 0)) throw Error('Channel budget shares must be finite nonnegative numbers')
  const total = entries.reduce((sum, [, value]) => sum + value, 0)
  if (!total) throw Error('At least one discovery channel budget share must be positive')
  return Object.fromEntries(entries.map(([channel, value]) => [channel, value / total])) as Record<TextDiscoveryChannel, number>
}

/** Deterministic cheap query planner: no LLM call and basic projections only at this stage. */
export function planDiscovery(request: DiscoveryRequest, channelBudgetShares?: ChannelBudgetShares): PlannedQuery[] {
  const intent = normalizeText(request.intent)
  if (!intent) return []
  const phrases = phrasesFor(intent)
  const terms = topicTerms(intent)
  if (!terms.length) return []
  const shares = normalizedBudgetShares(channelBudgetShares)
  const channels: TextDiscoveryChannel[] = ['caption', 'transcript', 'onScreenText']
  return channels.map(channel => ({
    name: `${channel}-search`,
    channel,
    phrases,
    terms,
    budgetShare: shares[channel],
    body: channelBody(channel, phrases, terms, request.platform),
  }))
}
