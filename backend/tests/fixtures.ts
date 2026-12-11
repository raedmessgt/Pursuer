// TEST-ONLY SYNTHETIC RECORDS. Not real Oriane content; never copy into data/.
import type { Clip } from '../src/domain/clip.js'

const base = (id: string, questions: Clip['questions'] = []): Clip => ({
  id,
  title: `Synthetic ${id}`,
  creator: 'test_creator',
  platform: 'instagram',
  views: 1,
  publishedAt: '2026-01-01T00:00:00.000Z',
  sourceUrl: `https://example.test/post/${id}`,
  thumbnailUrl: `https://example.test/thumb/${id}.jpg`,
  playback: { kind: 'embed', url: `https://example.test/embed/${id}` },
  questions,
})

export const fixtureClips = (): Clip[] => [
  base('test_root', [
    { text: 'Branch A?', targetId: 'test_a', connection: 'A' },
    { text: 'Branch B?', targetId: 'test_b', connection: 'B' },
  ]),
  base('test_a'),
  base('test_b'),
  base('test_root2', [{ text: 'Back to A?', targetId: 'test_a', connection: 'A' }]),
]

export const fixtureDaily = () => ({ schedule: { '2026-12-12': 'test_root', '2026-12-13': 'test_root2' }, rotation: ['test_root'] })
