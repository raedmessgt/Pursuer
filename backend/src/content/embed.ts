import type { Clip } from '../domain/clip.js'

/**
 * Official embed players, derived from the original permalink:
 * - TikTok Embed Player: https://developers.tiktok.com/docs/en/embed-player
 * - Instagram: the /embed/ document rendered by instagram.com/embed.js (Meta oEmbed docs)
 * - YouTube IFrame player: https://developers.google.com/youtube/iframe_api_reference
 * Playback on phones must still be verified by a person before publishing.
 */
export function embedFor(sourceUrl: string): { platform: Clip['platform']; sourceUrl: string; embedUrl: string; platformRef: string } {
  const url = new URL(sourceUrl)
  const host = url.hostname.replace(/^www\.|^m\./, '')
  let m: RegExpMatchArray | null
  if (host === 'instagram.com' && (m = url.pathname.match(/^\/(reel|p)\/([A-Za-z0-9_-]+)/)))
    return { platform: 'instagram', sourceUrl: `https://www.instagram.com/${m[1]}/${m[2]}/`, embedUrl: `https://www.instagram.com/${m[1]}/${m[2]}/embed/`, platformRef: m[2]! }
  if (host === 'tiktok.com' && (m = url.pathname.match(/^\/@([^/]+)\/video\/(\d+)/)))
    return { platform: 'tiktok', sourceUrl: `https://www.tiktok.com/@${m[1]}/video/${m[2]}`, embedUrl: `https://www.tiktok.com/player/v1/${m[2]}`, platformRef: m[2]! }
  const yt = host === 'youtu.be' ? url.pathname.slice(1) : host === 'youtube.com' ? (url.pathname.match(/^\/shorts\/([\w-]+)/)?.[1] ?? url.searchParams.get('v')) : null
  if (yt) return { platform: 'youtube', sourceUrl: `https://www.youtube.com/watch?v=${yt}`, embedUrl: `https://www.youtube.com/embed/${yt}`, platformRef: yt }
  throw Error(`Unsupported source URL: ${sourceUrl}`)
}
