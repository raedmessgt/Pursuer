import { resolve } from 'node:path'
import type { CatalogMode } from './content/catalog.js'

export type Config = { port: number; host: string; corsOrigins: string[]; catalogDir: string; mode: CatalogMode }

export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): Config {
  const port = Number(env.PORT ?? 3001)
  if (!Number.isInteger(port) || port <= 0) throw Error('PORT must be a positive integer')
  const mode = env.CATALOG_MODE ?? (argv.includes('--dev-fixtures') ? 'dev-fixtures' : 'production')
  if (mode !== 'production' && mode !== 'dev-fixtures') throw Error('CATALOG_MODE must be production or dev-fixtures')
  if (mode === 'dev-fixtures' && env.NODE_ENV === 'production') throw Error('dev-fixtures mode is not allowed when NODE_ENV=production')
  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean),
    // npm scripts run from backend/, so defaults resolve to backend/data or backend/fixtures/dev.
    catalogDir: resolve(env.CATALOG_DIR || (mode === 'dev-fixtures' ? 'fixtures/dev' : 'data')),
    mode,
  }
}
