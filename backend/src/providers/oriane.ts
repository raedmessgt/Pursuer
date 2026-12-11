// Client for the documented Oriane REST API (OpenAPI 3.0 at https://connect.oriane.xyz/rest/docs).
// Ingestion only: never imported by the read API.

export type Projection = 'basic' | 'default' | 'full'

/** Subset of SearchContentsResponse.BasicResult fields PURSUER uses (all are present in every projection). */
export type OrianeContent = {
  id: string
  platform: 'instagram' | 'tiktok' | 'youtube'
  platformId: string
  platformType: string
  format: 'image' | 'video' | 'carousel'
  profileHandle: string
  title: string | null
  caption: string | null
  thumbnailMediaUrl: string | null
  publishedAt: string
  viewsCount: number | null
  media: { type: 'image' | 'video'; duration: number | null; caption: string | null; transcript?: string | null }[]
}

export type SearchBody = { operator: 'and' | 'or'; filters: Record<string, unknown> }

export class OrianeClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://connect.oriane.xyz',
  ) {
    if (!apiKey) throw Error('ORIANE_API_KEY is not set')
  }

  async searchContents(body: SearchBody, { projection = 'basic', limit = 20 }: { projection?: Projection; limit?: number } = {}) {
    const url = `${this.baseUrl}/rest/contents/search?projection=${projection}&limit=${limit}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = (await res.json().catch(() => null)) as { data?: { results?: OrianeContent[] }; error?: unknown } | null
    // 200 and 206 (partial page) are both success per the spec.
    if (res.status !== 200 && res.status !== 206) throw Error(`Oriane ${res.status}: ${JSON.stringify(json?.error ?? json)}`)
    return json?.data?.results ?? []
  }
}

export const byId = (id: string): SearchBody => ({ operator: 'and', filters: { id: { includes: [id] } } })

export const byPlatformId = (platform: OrianeContent['platform'], platformId: string): SearchBody => ({
  operator: 'and',
  filters: { platformId: { includes: [{ platform, platformId }] } },
})

export const byHandleAround = (handle: string, day: string): SearchBody => {
  const shift = (d: number) => new Date(Date.parse(`${day}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10)
  return { operator: 'and', filters: { profileHandle: { exactMatch: { values: [handle] } }, publishedAt: { after: shift(-1), before: shift(1) } } }
}
