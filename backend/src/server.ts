import { buildApp } from './app.js'
import { loadConfig } from './config.js'
import { loadCatalog } from './content/catalog.js'

const config = loadConfig()
// Refuses to start (readiness fails) unless the catalog validates and has a resolvable daily root.
const catalog = await loadCatalog(config.catalogDir, config.mode)
const app = await buildApp({ catalog, corsOrigins: config.corsOrigins, logger: true })
await app.listen({ port: config.port, host: config.host })
app.log.info({ clips: catalog.size, mode: config.mode, catalogDir: config.catalogDir, corsOrigins: config.corsOrigins }, 'catalog loaded')
if (config.mode === 'dev-fixtures') app.log.warn('DEV FIXTURE MODE: serving unverified content for frontend development only. Do not demo or deploy.')
