import type { OrianeContent, ResponseMetadata, SearchBody, SearchContentsResponse } from '../providers/oriane.js'

export type DiscoveryChannel = 'caption' | 'transcript' | 'onScreenText' | 'visualSimilarity'

export type DiscoveryRequest = {
  intent: string
  limit?: number
  creditBudget?: number
  includeVisual?: boolean
  visualText?: string
  platform?: OrianeContent['platform']
  minViews?: number
}

export type TextDiscoveryChannel = Exclude<DiscoveryChannel, 'visualSimilarity'>

export type ChannelBudgetShares = Partial<Record<TextDiscoveryChannel, number>>

export type PlannedQuery = {
  name: string
  channel: DiscoveryChannel
  phrases: string[]
  terms: string[]
  /** Share of the text-search credit budget assigned before execution. */
  budgetShare: number
  body: SearchBody
}

export type PlaybackVerification = 'unverified'

export type DiscoveryResult = {
  orianeId: string
  title: string
  creator: string
  platform: OrianeContent['platform']
  views: number
  publishedAt: string
  sourceUrl: string
  thumbnailUrl: string
  playback: {
    kind: 'embed'
    url: string
    verification: PlaybackVerification
  }
  score: number
  matchedChannels: DiscoveryChannel[]
  explanation: string
  evidence: {
    channel: Exclude<DiscoveryChannel, 'visualSimilarity'>
    excerpt: string
  } | null
}

export type DiscoveryMetadata = {
  creditsConsumed: number
  creditBudget: number
  budgetExceeded: boolean
  cacheHits: number
  providerRequests: number
  queriesPlanned: number
  queriesExecuted: number
  resultsBeforeFiltering: number
  resultsAfterFiltering: number
  detailFetchCount: number
  visualSearch: 'not-requested' | 'executed' | 'skipped-budget'
  warnings: string[]
  providerRequestIds: string[]
}

export type DiscoveryResponse = {
  intent: string
  results: DiscoveryResult[]
  metadata: DiscoveryMetadata
}

export type DiscoveryClient = {
  searchContentsDetailed(body: SearchBody, options?: { projection?: 'basic' | 'default' | 'full'; limit?: number; sort?: string; timeoutMs?: number }): Promise<SearchContentsResponse>
  createTextAsset(text: string): Promise<{ id: string; metadata: ResponseMetadata }>
}

export type DiscoveryEngineOptions = {
  concurrency?: number
  cacheTtlMs?: number
  timeoutMs?: number
  creditBudget?: number
  candidateLimit?: number
  detailLimit?: number
  channelBudgetShares?: ChannelBudgetShares
  now?: () => number
}
