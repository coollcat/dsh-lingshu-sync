import { createPluginSync } from './lib/plugin-sync.js'
const sync = createPluginSync({
  stateDir: process.env.STATE_DIR,
  syncRoot: process.env.SYNC_ROOT,
  memoryRoot: process.env.SYNC_ROOT,
  profileDir: process.env.PROFILE_DIR,
  deviceName: '',
})
const { plugins } = sync.inventory()
const targets = plugins.filter((p) => !p.builtin && !p.experimental && p.id !== 'dsh-lingshu-sync')
for (const plugin of targets) sync.update({ pluginId: plugin.id, category: 'sync', confirmed: true })
const snapshot = sync.snapshot()
console.log('targets', targets.length, 'summary', JSON.stringify(snapshot.summary))
for (const plugin of snapshot.plugins.filter((p) => !p.builtin)) console.log(plugin.id, '=>', plugin.category)
