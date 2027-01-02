#!/usr/bin/env node
/**
 * 灵枢同步 · 服务端入口
 *
 * 用法：
 *   node server/index.js [--host 0.0.0.0] [--port 7787] [--data-dir DIR] [--memory-root DIR]
 *
 * 默认：
 *   data-dir    ~/.lingshu-sync/server
 *   memory-root $MDCG_ROOT 或 ~/.dsh/.dsh-memory/data/mdcg
 */
import os from 'node:os'
import path from 'node:path'
import { createRegistry } from '../lib/registry.js'
import { createMemoryService } from '../lib/memory.js'
import { createSyncServer } from './server.js'

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      args[key] = next
      i += 1
    } else {
      args[key] = true
    }
  }
  return args
}

function lanAddresses() {
  const out = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) out.push(entry.address)
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const host = args.host ?? '127.0.0.1'
const port = Number(args.port ?? 7787)
const dataDir = args['data-dir'] ?? path.join(os.homedir(), '.lingshu-sync', 'server')
const memoryRoot =
  args['memory-root'] ??
  process.env.MDCG_ROOT ??
  path.join(os.homedir(), '.dsh', '.dsh-memory', 'data', 'mdcg')

const registry = createRegistry({ file: path.join(dataDir, 'registry.json') })
const memory = createMemoryService({
  root: memoryRoot,
  originFile: path.join(dataDir, 'memory-origins.json'),
})
const app = createSyncServer({ registry, memory })

const address = await app.listen({ host, port })
console.log(`[lingshu-sync] 服务已启动 http://${host}:${address.port}`)
console.log(`[lingshu-sync] 配对/设备数据：${dataDir}`)
console.log(`[lingshu-sync] 记忆根：${memoryRoot}`)
for (const ip of lanAddresses()) {
  console.log(`[lingshu-sync] 局域网地址：http://${ip}:${address.port}`)
}

async function shutdown() {
  await app.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
