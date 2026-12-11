import { loadConfig } from '../src/config.js'
import { loadCatalog } from '../src/content/catalog.js'

const { catalogDir } = loadConfig()
const catalog = await loadCatalog(catalogDir)
console.log(`Catalog OK: ${catalog.size} clips in ${catalogDir}; today's root ${catalog.daily(new Date()).id}`)
