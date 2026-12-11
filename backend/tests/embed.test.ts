import { describe, expect, it } from 'vitest'
import { embedFor } from '../src/content/embed.js'

describe('embedFor', () => {
  it('maps Instagram reels to the /embed/ document and strips tracking params', () => {
    expect(embedFor('https://www.instagram.com/reel/DQWaeQqjeps/?igsh=abc')).toEqual({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/reel/DQWaeQqjeps/',
      embedUrl: 'https://www.instagram.com/reel/DQWaeQqjeps/embed/',
      platformRef: 'DQWaeQqjeps',
    })
  })

  it('maps TikTok videos to the Embed Player v1', () => {
    const e = embedFor('https://www.tiktok.com/@thedrop.jhb/video/7702147248003616021')
    expect(e.embedUrl).toBe('https://www.tiktok.com/player/v1/7702147248003616021')
    expect(e.platformRef).toBe('7702147248003616021')
  })

  it('maps YouTube shorts and rejects unsupported URLs', () => {
    expect(embedFor('https://youtube.com/shorts/abc_DEF-123').embedUrl).toBe('https://www.youtube.com/embed/abc_DEF-123')
    expect(() => embedFor('https://example.com/video/1')).toThrow('Unsupported')
  })
})
