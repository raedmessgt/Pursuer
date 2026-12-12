import type { OrianeContent } from '../providers/oriane.js'
import { contentTexts, tokenOverlapScore } from './filters.js'
import { normalizeText, tokenize } from './planner.js'
import type { DiscoveryChannel } from './types.js'

const CHANNEL_WEIGHTS = { title: 2, caption: 3, transcript: 2, onScreenText: 2.5 } as const

export function matchedChannels(content: OrianeContent): DiscoveryChannel[] {
  const channels = new Set<DiscoveryChannel>()
  for (const query of content.matchedQueries ?? []) {
    if (query.startsWith('caption-')) channels.add('caption')
    else if (query.startsWith('transcript-')) channels.add('transcript')
    else if (query.startsWith('onScreenText-')) channels.add('onScreenText')
    else if (query.startsWith('visual-')) channels.add('visualSimilarity')
  }
  return [...channels]
}

export function lexicalScore(intent: string, content: OrianeContent): number {
  const terms = tokenize(intent)
  if (!terms.length) return 0
  const texts = contentTexts(content)
  let score = 0
  for (const [channel, weight] of Object.entries(CHANNEL_WEIGHTS) as [keyof typeof CHANNEL_WEIGHTS, number][])
    score += weight * tokenOverlapScore(terms, texts[channel].join(' '))
  const normalized = normalizeText(intent)
  for (const [channel, weight] of Object.entries(CHANNEL_WEIGHTS) as [keyof typeof CHANNEL_WEIGHTS, number][])
    if (normalized && texts[channel].some(text => normalizeText(text).includes(normalized))) score += weight * 0.5
  const exactMatches = (content.matchedQueries ?? []).filter(q => q.endsWith('-exact')).length
  const fuzzyMatches = (content.matchedQueries ?? []).filter(q => q.endsWith('-fuzzy')).length
  score += exactMatches * 1.25 + fuzzyMatches * 0.35
  score += Math.min(1, Math.log10((content.viewsCount ?? 0) + 1) / 7)
  return Number(score.toFixed(4))
}

const similarity = (a: OrianeContent, b: OrianeContent) => {
  const ta = new Set(tokenize(Object.values(contentTexts(a)).flat().join(' ')))
  const tb = new Set(tokenize(Object.values(contentTexts(b)).flat().join(' ')))
  const intersection = [...ta].filter(t => tb.has(t)).length
  const union = new Set([...ta, ...tb]).size || 1
  let score = intersection / union
  if (a.profileHandle === b.profileHandle) score += 0.25
  if (a.platform === b.platform) score += 0.1
  return Math.min(1, score)
}

/** Maximal marginal relevance: relevance first, then penalize overlap with already selected results. */
export function mmrSelect(scored: { content: OrianeContent; score: number }[], limit: number, lambda = 0.72) {
  const remaining = [...scored]
  const selected: { content: OrianeContent; score: number }[] = []
  while (remaining.length && selected.length < limit) {
    let bestIndex = 0
    let bestValue = -Infinity
    remaining.forEach((candidate, index) => {
      const redundancy = selected.length ? Math.max(...selected.map(s => similarity(candidate.content, s.content))) : 0
      const value = lambda * candidate.score - (1 - lambda) * redundancy * Math.max(1, candidate.score)
      if (value > bestValue) {
        bestValue = value
        bestIndex = index
      }
    })
    selected.push(remaining.splice(bestIndex, 1)[0]!)
  }
  return selected
}

function excerptAround(text: string, intentTerms: string[], length = 180): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= length) return clean
  const lower = clean.toLowerCase()
  const first = intentTerms.map(term => lower.indexOf(term)).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, first - 50)
  const end = Math.min(clean.length, start + length)
  return `${start ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`
}

export function evidenceFor(intent: string, content: OrianeContent) {
  const terms = tokenize(intent)
  const texts = contentTexts(content)
  for (const channel of ['caption', 'transcript', 'onScreenText'] as const) {
    for (const text of texts[channel]) {
      const tokenSet = new Set(tokenize(text))
      if (terms.some(term => tokenSet.has(term)) || normalizeText(text).includes(normalizeText(intent)))
        return { channel, excerpt: excerptAround(text, terms) }
    }
  }
  return null
}

export function explanationFor(intent: string, content: OrianeContent, score: number): string {
  const channels = matchedChannels(content)
  const channelText = channels.length ? channels.join(', ') : 'weak lexical metadata'
  const terms = tokenize(intent)
  const textTokens = new Set(tokenize(Object.values(contentTexts(content)).flat().join(' ')))
  const hits = terms.filter(term => textTokens.has(term)).slice(0, 6)
  const hitText = hits.length ? `matched ${hits.join(', ')}` : 'had limited direct term overlap'
  return `Selected because ${hitText} in ${channelText}; lexical/provider score ${score.toFixed(2)}. Playback remains unverified until human phone review.`
}
