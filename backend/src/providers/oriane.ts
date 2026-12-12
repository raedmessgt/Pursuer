// Client for the documented Oriane REST API (OpenAPI 3.0 at https://connect.oriane.xyz/rest/docs).
// Ingestion and offline discovery only: never imported by the read API request path.

export type Projection = 'basic' | 'default' | 'full'

/** Subset of SearchContentsResponse fields PURSUER uses. Optional analysis fields are never assumed to exist. */
export type OrianeContent = {
  id: string
  matchedQueries?: string[]
  platform: 'instagram' | 'tiktok' | 'youtube'
  platformId: string
  platformType: string
  format: 'image' | 'video' | 'carousel'
  profileHandle: string
  profileDisplayName?: string | null
  title: string | null
  caption: string | null
  thumbnailMediaUrl: string | null
  publishedAt: string
  viewsCount: number | null
  likesCount?: number | null
  sharesCount?: number | null
  commentsCount?: number | null
  interactionsCount?: number | null
  hashtags?: string[]
  media: {
    type: 'image' | 'video'
    duration: number | null
    caption: string | null
    onScreenText?: string[] | null
    transcript?: string | null
    frames?: { visualSimilarityScore?: number; timestampSeconds?: number; url?: string }[]
  }[]
}

export type SearchBody = {
  name?: string
  operator: 'and' | 'or'
  filters?: Record<string, unknown>
  queries?: SearchBody[]
}

export type ResponseMetadata = {
  requestId?: string
  executionTime?: number
  timestamp?: number
  creditsConsumed?: number
  pagination?: { offset?: number; limit?: number; totalCount?: number; aiSearchAnchor?: string }
}

export type SearchContentsResponse = {
  results: OrianeContent[]
  metadata: ResponseMetadata
}

export type CreateAssetResponse = { id: string; metadata: ResponseMetadata }

type FetchLike = typeof fetch

export class OrianeClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://connect.oriane.xyz',
    private readonly options: { timeoutMs?: number; fetchImpl?: FetchLike } = {},
  ) {
    if (!apiKey) throw Error('ORIANE_API_KEY is not set')
  }

  private async post<T>(path: string, body: unknown, query: Record<string, string | number | undefined> = {}, timeoutMs = this.options.timeoutMs ?? 10_000): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`)
    for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, String(value))
    const res = await (this.options.fetchImpl ?? fetch)(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const json = (await res.json().catch(() => null)) as { data?: unknown; metadata?: ResponseMetadata; error?: unknown } | null
    if (!res.ok) throw Error(`Oriane ${res.status}: ${JSON.stringify(json?.error ?? json)}`)
    return { ...(json?.data as object), metadata: json?.metadata ?? {} } as T
  }

  /** Returns results plus response metadata so callers can enforce provider credit budgets. */
  async searchContentsDetailed(
    body: SearchBody,
    { projection = 'basic', limit = 20, sort, timeoutMs }: { projection?: Projection; limit?: number; sort?: string; timeoutMs?: number } = {},
  ): Promise<SearchContentsResponse> {
    // 200 and 206 (partial page) are both success per the spec; fetch treats both as ok.
    const response = await this.post<SearchContentsResponse>('/rest/contents/search', body, { projection, limit, sort }, timeoutMs)
    if (!Array.isArray(response.results)) throw Error('Oriane malformed search response: missing results array')
    return response
  }

  async searchContents(body: SearchBody, { projection = 'basic', limit = 20 }: { projection?: Projection; limit?: number } = {}) {
    // 200 and 206 (partial page) are both success per the spec.
    return (await this.searchContentsDetailed(body, { projection, limit })).results
  }

  /** Creates a reusable text asset for visual similarity search. Image assets are intentionally not implemented here. */
  async createTextAsset(text: string): Promise<CreateAssetResponse> {
    const response = await this.post<CreateAssetResponse>('/rest/assets', { type: 'text', text: text.slice(0, 300) })
    if (typeof response.id !== 'string' || !response.id) throw Error('Oriane malformed asset response: missing id')
    return response
  }
}

export const byId = (id: string): SearchBody => ({ operator: 'and', filters: { id: { includes: [id] } } })

export const byIds = (ids: string[]): SearchBody => ({ operator: 'and', filters: { id: { includes: ids } } })

export const byPlatformId = (platform: OrianeContent['platform'], platformId: string): SearchBody => ({
  operator: 'and',
  filters: { platformId: { includes: [{ platform, platformId }] } },
})

export const byHandleAround = (handle: string, day: string): SearchBody => {
  const shift = (d: number) => new Date(Date.parse(`${day}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10)
  return { operator: 'and', filters: { profileHandle: { exactMatch: { values: [handle] } }, publishedAt: { after: shift(-1), before: shift(1) } } }
}
