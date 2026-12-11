import type { FastifyInstance } from 'fastify'
import type { Catalog } from '../content/catalog.js'

export function clipRoutes(app: FastifyInstance, catalog: Catalog, now: () => Date) {
  app.get('/api/daily', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60')
    return catalog.daily(now())
  })

  app.get<{ Params: { id: string } }>('/api/clips/:id', async (req, reply) => {
    const clip = catalog.get(req.params.id)
    if (!clip) return reply.code(404).send({ error: 'Clip not found' })
    reply.header('Cache-Control', 'public, max-age=300')
    return clip
  })
}
