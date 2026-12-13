/**
 * 灵枢同步 · 桌面端记忆同步
 *
 * 拉取服务端清单并按 mtime/size 增量下载；推送前先拿写租约（单写者），
 * 结束后释放。冲突时保留本地副本为 .conflict-<时间戳>，不静默丢弃。
 */
import fs from 'node:fs'
import path from 'node:path'
import { safeJoin, walkMemoryFiles } from './memory-files.js'

function statOrNull(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
}

/**
 * @param {object} options
 * @param {string} options.baseUrl
 * @param {string} options.deviceId
 * @param {string} options.token
 * @param {string} options.localRoot 桌面端同步目录（也是灵枢记忆根）
 */
export function createMemorySync({
  baseUrl,
  deviceId,
  token,
  localRoot,
  fetch: fetchImpl = globalThis.fetch,
  log = () => {},
} = {}) {
  const auth = { authorization: `Bearer ${token}`, 'x-device-id': deviceId }
  const base = baseUrl.replace(/\/$/, '')

  async function api(route, { method = 'GET', body } = {}) {
    const headers = { ...auth }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await fetchImpl(`${base}${route}`, { method, headers, body })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || payload.ok === false) {
      const error = new Error(payload.error || `HTTP ${response.status}`)
      error.status = response.status
      throw error
    }
    return payload
  }

  async function manifest() {
    return api('/api/memory/manifest')
  }

  async function download(entry) {
    const response = await fetchImpl(
      `${base}/api/memory/file?path=${encodeURIComponent(entry.path)}`,
      { headers: auth },
    )
    if (!response.ok) throw new Error(`下载失败 ${entry.path}：HTTP ${response.status}`)
    const content = Buffer.from(await response.arrayBuffer())
    const abs = safeJoin(localRoot, entry.path)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    const local = statOrNull(abs)
    if (local && local.mtimeMs > entry.mtimeMs + 1000 && local.size !== entry.size) {
      const conflict = `${abs}.conflict-${timestamp()}`
      fs.copyFileSync(abs, conflict)
      log(`冲突：本地较新，已保留副本 ${path.basename(conflict)}`)
    }
    fs.writeFileSync(abs, content)
    const date = new Date(entry.mtimeMs)
    fs.utimesSync(abs, date, date)
  }

  async function upload(entry) {
    const abs = safeJoin(localRoot, entry.path)
    const content = fs.readFileSync(abs)
    const response = await fetchImpl(
      `${base}/api/memory/file?path=${encodeURIComponent(entry.path)}&mtime=${entry.mtimeMs}`,
      { method: 'PUT', headers: auth, body: content },
    )
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}))
      throw new Error(`上传失败 ${entry.path}：${payload.error || `HTTP ${response.status}`}`)
    }
  }

  async function pull() {
    const remote = await manifest()
    let count = 0
    for (const entry of remote.files) {
      const abs = safeJoin(localRoot, entry.path)
      const local = statOrNull(abs)
      if (!local || local.mtimeMs + 1 < entry.mtimeMs || local.size !== entry.size) {
        await download(entry)
        count += 1
      }
    }
    if (count) log(`已拉取 ${count} 个记忆文件`)
    return count
  }

  async function push() {
    try {
      await api('/api/memory/lease', {
        method: 'POST',
        body: JSON.stringify({ action: 'acquire' }),
      })
    } catch (error) {
      if (error.status === 409) {
        log('记忆库正被其他设备写入，本轮跳过推送')
        return 0
      }
      throw error
    }
    try {
      const remote = await manifest()
      const known = new Map(remote.files.map((entry) => [entry.path, entry]))
      let count = 0
      for (const entry of walkMemoryFiles(localRoot)) {
        const other = known.get(entry.path)
        if (!other || entry.mtimeMs > other.mtimeMs + 1 || entry.size !== other.size) {
          await upload(entry)
          count += 1
        }
      }
      if (count) log(`已推送 ${count} 个记忆文件`)
      return count
    } finally {
      await api('/api/memory/lease', {
        method: 'POST',
        body: JSON.stringify({ action: 'release' }),
      }).catch(() => {})
    }
  }

  async function syncOnce() {
    const pulled = await pull()
    const pushed = await push()
    return { pulled, pushed }
  }

  return { pull, push, syncOnce, manifest }
}
