import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Clip } from '../domain/clip.js'
import { dubaiDate, selectDailyId } from './daily.js'
import { CatalogError, validateCatalog } from './validate.js'

export type CatalogMode = 'production' | 'dev-fixtures'

export type Catalog = {
  get(id: string): Clip | undefined
  daily(now: Date): Clip
  size: number
  mode: CatalogMode
}

export function createCatalog(clipsInput: unknown, dailyInput: unknown, mode: CatalogMode = 'production'): Catalog {
  const { clips, daily, devFixture } = validateCatalog(clipsInput, dailyInput)
  if (mode === 'production' && devFixture) throw new CatalogError(['catalog is marked devFixture and cannot be served in production mode'])
  if (mode === 'dev-fixtures' && !devFixture) throw new CatalogError(['dev-fixtures mode only serves catalogs marked "devFixture": true'])
  return {
    get: id => clips.get(id),
    // validateCatalog guarantees every scheduled and rotation ID resolves.
    daily: now => clips.get(selectDailyId(daily, dubaiDate(now)))!,
    size: clips.size,
    mode,
  }
}

export async function loadCatalog(dir: string, mode: CatalogMode = 'production'): Promise<Catalog> {
  const read = async (name: string) => JSON.parse(await readFile(join(dir, name), 'utf8')) as unknown
  return createCatalog(await read('clips.json'), await read('daily.json'), mode)
}
