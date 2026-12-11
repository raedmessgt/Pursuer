import cors from '@fastify/cors'
import Fastify from 'fastify'
import type { Catalog } from './content/catalog.js'
import { clipRoutes } from './routes/clips.js'

export const CATALOG_HEADER = 'X-Pursuer-Catalog'

export type AppOptions = { catalog: Catalog; corsOrigins: string[]; now?: () => Date; logger?: boolean }

export async function buildApp({ catalog, corsOrigins, now = () => new Date(), logger = false }: AppOptions) {
  const app = Fastify({ logger })
  await app.register(cors, { origin: corsOrigins, methods: ['GET'], exposedHeaders: [CATALOG_HEADER] })
  // Every dev-fixture response is labeled so it can never be mistaken for verified content.
  if (catalog.mode === 'dev-fixtures') app.addHook('onSend', async (_req, reply) => void reply.header(CATALOG_HEADER, 'dev-fixture-unverified'))
  clipRoutes(app, catalog, now)
  return app
}
