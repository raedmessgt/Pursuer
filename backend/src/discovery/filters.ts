import type { OrianeContent } from '../providers/oriane.js'
import { normalizeText, tokenize } from './planner.js'

const SAFETY_TERMS = ['beheading', 'gore', 'child abuse', 'sexual assault', 'suicide instruction', 'terrorist recruitment']

export const mediaOf = (content: OrianeContent) => Array.isArray(content.media) ? content.media.filter(media => media && typeof media === 'object') : []

export function contentTexts(content: OrianeContent): Record<'caption' | 'transcript' | 'onScreenText' | 'title', string[]> {
  return {
    title: [content.title ?? ''].filter(Boolean),
    caption: [content.caption ?? '', ...mediaOf(content).map(m => m.caption ?? '')].filter(Boolean),
    transcript: mediaOf(content).map(m => typeof m.transcript === 'string' ? m.transcript : '').filter(Boolean),
    onScreenText: mediaOf(content).flatMap(m => Array.isArray(m.onScreenText) ? m.onScreenText : []),
  }
}

function validPlatformId(platform: OrianeContent['platform'], platformId: string): boolean {
  if (platform === 'instagram') return /^[A-Za-z0-9_-]{1,64}$/.test(platformId)
  if (platform === 'tiktok') return /^\d{5,32}$/.test(platformId)
  return /^[A-Za-z0-9_-]{6,32}$/.test(platformId)
}

export function eligibilityProblems(content: OrianeContent): string[] {
  const problems: string[] = []
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(content.id)) problems.push('id is not URL-safe')
  if (!['instagram', 'tiktok', 'youtube'].includes(content.platform)) problems.push('unsupported platform')
  if (content.format !== 'video') problems.push('format is not video')
  if (!content.platformId) problems.push('missing platformId')
  else if (['instagram', 'tiktok', 'youtube'].includes(content.platform) && !validPlatformId(content.platform, content.platformId)) problems.push('platformId is unsafe for URL interpolation')
  if (!content.platformType) problems.push('missing platformType')
  if (!content.profileHandle?.trim()) problems.push('missing creator')
  if (!content.title?.trim() && !content.caption?.trim()) problems.push('missing title and caption')
  if (!content.thumbnailMediaUrl?.startsWith('https://')) problems.push('missing HTTPS thumbnail')
  if (typeof content.viewsCount !== 'number' || content.viewsCount < 0) problems.push('missing nonnegative view count')
  if (Number.isNaN(Date.parse(content.publishedAt))) problems.push('invalid publication date')
  if (!mediaOf(content).some(m => m.type === 'video')) problems.push('no video media')
  return problems
}

export function qualityProblems(content: OrianeContent, minViews: number): string[] {
  const problems: string[] = []
  if ((content.viewsCount ?? 0) < minViews) problems.push(`below minimum views ${minViews}`)
  const duration = mediaOf(content).find(m => m.type === 'video')?.duration
  if (typeof duration === 'number' && (duration < 2 || duration > 180)) problems.push('video duration outside short-form bounds')
  return problems
}

export function safetyProblems(content: OrianeContent): string[] {
  const text = normalizeText(Object.values(contentTexts(content)).flat().join(' '))
  return SAFETY_TERMS.filter(term => text.includes(term)).map(term => `safety term "${term}"`)
}

export function filterCandidates(contents: OrianeContent[], minViews: number) {
  const kept: OrianeContent[] = []
  const rejected = new Map<string, string[]>()
  for (const content of contents) {
    const problems = [...eligibilityProblems(content), ...qualityProblems(content, minViews), ...safetyProblems(content)]
    if (problems.length) rejected.set(content.id, problems)
    else kept.push(content)
  }
  return { kept, rejected }
}

export function tokenOverlapScore(intentTerms: string[], text: string): number {
  if (!intentTerms.length || !text) return 0
  const haystack = new Set(tokenize(text))
  if (!haystack.size) return 0
  const hits = intentTerms.filter(term => haystack.has(term)).length
  return hits / intentTerms.length
}
