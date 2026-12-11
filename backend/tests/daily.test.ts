import { describe, expect, it } from 'vitest'
import { dubaiDate, selectDailyId } from '../src/content/daily.js'

describe('Dubai daily selection', () => {
  it('rolls over at Dubai midnight (UTC+4), not UTC midnight', () => {
    expect(dubaiDate(new Date('2026-12-12T19:59:59.999Z'))).toBe('2026-12-12')
    expect(dubaiDate(new Date('2026-12-12T20:00:00.000Z'))).toBe('2026-12-13')
    expect(dubaiDate(new Date('2026-12-12T23:30:00.000Z'))).toBe('2026-12-13')
  })

  it('prefers the explicit schedule', () => {
    expect(selectDailyId({ schedule: { '2026-12-12': 'x' }, rotation: ['y'] }, '2026-12-12')).toBe('x')
  })

  it('falls back deterministically by day number', () => {
    const daily = { schedule: {}, rotation: ['a', 'b', 'c'] }
    const day = Math.floor(Date.parse('2026-12-14T00:00:00Z') / 86_400_000)
    expect(selectDailyId(daily, '2026-12-14')).toBe(daily.rotation[day % 3])
    expect(selectDailyId(daily, '2026-12-15')).toBe(daily.rotation[(day + 1) % 3])
    expect(selectDailyId(daily, '2026-12-14')).toBe(selectDailyId(structuredClone(daily), '2026-12-14'))
  })
})
