import { createPluginSync } from './lib/plugin-sync.js'

const profileDir = process.env.PROFILE_DIR
const stateDir = process.env.STATE_DIR
const syncRoot = process.env.SYNC_ROOT
const memoryRoot = process.env.MEMORY_ROOT || syncRoot
const deviceName = process.env.DEVICE_NAME || ''
const mapping = JSON.parse(process.env.PLUGIN_CATEGORIES || '{}')
const sync = createPluginSync({ stateDir, syncRoot, memoryRoot, profileDir, deviceName })
for (const [pluginId, category] of Object.entries(mapping)) {
  const result = sync.update({ pluginId, category, confirmed: true })
  const plugin = result.plugins.find((item) => item.id === pluginId)
  console.log(pluginId, '=>', plugin?.category, '| version', plugin?.version, '| confirmed', plugin?.confirmed)
}
const snapshot = sync.snapshot()
console.log('summary', JSON.stringify(snapshot.summary))
console.log('publishPaths', snapshot.publishPaths.join(' ; '))
