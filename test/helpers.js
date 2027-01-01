import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMemoryService } from '../lib/memory.js'
import { createRegistry } from '../lib/registry.js'
import { createSyncServer } from '../server/server.js'

/** 起一个真实 HTTP 测试服务（随机端口、临时目录）。 */
export async function startTestServer({ now, memoryRoot, host = '127.0.0.1' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lingshu-sync-test-'))
  const registry = createRegistry({ file: path.join(dir, 'registry.json'), now })
  const root = memoryRoot ?? path.join(dir, 'memory')
  fs.mkdirSync(root, { recursive: true })
  const memory = createMemoryService({ root, now })
  const app = createSyncServer({ registry, memory })
  const address = await app.listen({ host, port: 0 })
  return {
    app,
    registry,
    memory,
    dir,
    memoryRoot: root,
    port: address.port,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => app.close(),
  }
}

export async function jsonFetch(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  })
  const payload = await response.json().catch(() => ({}))
  return { status: response.status, payload }
}

export function tmpHome(prefix = 'lingshu-home-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}
