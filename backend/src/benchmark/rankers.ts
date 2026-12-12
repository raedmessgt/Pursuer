import type { OrianeContent } from '../providers/oriane.js'
import { lexicalScore, mmrSelect } from '../discovery/ranker.js'
import type { DiscoveryChannel } from '../discovery/types.js'

export const RANKER_NAMES = ['raw-oriane', 'lexical', 'lexical-mmr', 'multichannel-mmr'] as const
export type RankerName = (typeof RANKER_NAMES)[number]

export type RankedItem = {
  content: OrianeContent
  score: number
  position: number // 1-based position in this ranker's output
}

const channelOf = (query: string): DiscoveryChannel | null => {
  if (query.startsWith('caption-')) return 'caption'
  if (query.startsWith('transcript-')) return 'transcript'
  if (query.startsWith('onScreenText-')) return 'onScreenText'
  if (query.startsWith('visual-')) return 'visualSimilarity'
  return null
}

/** Extra credit for candidates matched through several independent evidence channels. */
export function multiChannelScore(intent: string, content: OrianeContent): number {
  const base = lexicalScore(intent, content)
  const queries = content.matchedQueries ?? []
  const exactChannels = new Set<DiscoveryChannel>()
  const fuzzyChannels = new Set<DiscoveryChannel>()
  for (const query of queries) {
    const channel = channelOf(query)
    if (!channel) continue
    if (query.endsWith('-exact')) exactChannels.add(channel)
    else if (query.endsWith('-fuzzy')) fuzzyChannels.add(channel)
  }
  // Distinct-channel agreement is the strongest cheap relevance signal available offline:
  // a caption hit plus an on-screen-text hit is much less likely accidental than two caption hits.
  const bonus = exactChannels.size * 1.5 + fuzzyChannels.size * 0.4 + (exactChannels.size >= 2 ? 1 : 0)
  return Number((base + bonus).toFixed(4))
}

/**
 * Rerank the same fetched candidates with one of the benchmark rankers.
 * Every ranker sees identical input so comparisons are not confounded by provider spend.
 */
export function rankWith(name: RankerName, intent: string, candidates: OrianeContent[], limit: number): RankedItem[] {
  const wrap = (items: { content: OrianeContent; score: number }[]): RankedItem[] =>
    items.slice(0, limit).map((item, index) => ({ ...item, position: index + 1 }))

  switch (name) {
    case 'raw-oriane':
      // Provider order as returned, no rescoring.
      return wrap(candidates.map(content => ({ content, score: 0 })))
    case 'lexical': {
      const scored = candidates
        .map(content => ({ content, score: lexicalScore(intent, content) }))
        .sort((a, b) => b.score - a.score)
      return wrap(scored)
    }
    case 'lexical-mmr': {
      const scored = candidates.map(content => ({ content, score: lexicalScore(intent, content) }))
      return wrap(mmrSelect(scored, limit))
    }
    case 'multichannel-mmr': {
      const scored = candidates.map(content => ({ content, score: multiChannelScore(intent, content) }))
      return wrap(mmrSelect(scored, limit))
    }
  }
}
