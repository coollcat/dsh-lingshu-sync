/**
 * 灵枢同步 · 桌面端记忆同步
 *
 * 拉取服务端清单并按 mtime/size 增量下载；推送前先拿写租约（单写者），
 * 结束后释放。每个对端维护一份「上次同步基线」，用来区分「只有一端改了」
 * 与「两端都改了」：
 *
 *   - 只有一端改：正常拉取 / 推送。
 *   - 两端都改：远端为准（多客户端最终收敛），本地版本保留为
 *     <文件>.conflict-<设备短 id>-<毫秒时间戳>，且冲突副本永不参与同步。
 *
 * 基线文件放在插件状态目录（不在记忆根内），旧客户端不读取它，协议不变。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  isInternalMemoryPath,
  isSyncableMemoryPath,
  safeJoin,
  walkMemoryFiles,
} from './memory-files.js'

const MTIME_TOLERANCE_MS = 2
/** 同一路径最多保留的冲突副本数：防止两端持续追加的日志无限膨胀。 */
const MAX_CONFLICTS_PER_PATH = 3
/** 写租约 60 秒过期；长推送在过半时续租一次。 */
const LEASE_RENEW_MS = 30_000

function statOrNull(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

function statEntry(file) {
  const stat = statOrNull(file)
  if (!stat || !stat.isFile()) return null
  return { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) }
}

function pick(entry) {
  return { size: entry.size, mtimeMs: Math.round(entry.mtimeMs) }
}

/** mtime 在不同文件系统上可能有 1–2ms 的舍入差，比较时给容差。 */
function sameEntry(a, b) {
  return (
    Boolean(a) &&
    Boolean(b) &&
    a.size === b.size &&
    Math.abs(a.mtimeMs - b.mtimeMs) <= MTIME_TOLERANCE_MS
  )
}

/**
 * @param {object} options
 * @param {string} options.baseUrl
 * @param {string} options.deviceId
 * @param {string} options.token
 * @param {string} options.localRoot 桌面端同步目录（也是灵枢记忆根）
 * @param {string} [options.stateFile] 每个对端独立的同步基线文件
 */
export function createMemorySync({
  baseUrl,
  deviceId,
  token,
  localRoot,
  stateFile,
  fetch: fetchImpl = globalThis.fetch,
  log = () => {},
  now = () => Date.now(),
} = {}) {
  const auth = { authorization: `Bearer ${token}`, 'x-device-id': deviceId }
  const base = baseUrl.replace(/\/$/, '')
  const state = loadState()

  function loadState() {
    if (!stateFile) return { files: {} }
    try {
      const data = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      if (data && data.files && typeof data.files === 'object') return { files: data.files }
    } catch {
      /* 首次同步或基线损坏：从空基线开始 */
    }
    return { files: {} }
  }

  function saveState() {
    if (!stateFile) return
    fs.mkdirSync(path.dirname(stateFile), { recursive: true })
    const tmp = `${stateFile}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: now(), files: state.files }))
    fs.renameSync(tmp, stateFile)
  }

  async function api(route, { method = 'GET', body } = {}) {
    const headers = { ...auth }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await fetchImpl(`${base}${route}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(30_000),
    })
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

  async function fetchRemote(entry) {
    const response = await fetchImpl(
      `${base}/api/memory/file?path=${encodeURIComponent(entry.path)}`,
      { headers: auth, signal: AbortSignal.timeout(120_000) },
    )
    if (!response.ok) {
      const error = new Error(`下载失败 ${entry.path}：HTTP ${response.status}`)
      error.status = response.status
      throw error
    }
    return Buffer.from(await response.arrayBuffer())
  }

  /** 同目录临时文件 + rename，避免其他客户端读到半个文件。 */
  function writeLocal(abs, content, mtimeMs) {
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    const tmp = `${abs}.tmp-${process.pid}-${Math.random().toString(16).slice(2, 10)}`
    fs.writeFileSync(tmp, content)
    if (Number.isFinite(mtimeMs)) {
      const date = new Date(mtimeMs)
      fs.utimesSync(tmp, date, date)
    }
    fs.renameSync(tmp, abs)
  }

  function conflictSiblings(abs) {
    const dir = path.dirname(abs)
    const prefix = `${path.basename(abs)}.conflict-`
    try {
      return fs
        .readdirSync(dir)
        .filter((name) => name.startsWith(prefix))
        .map((name) => path.join(dir, name))
    } catch {
      return []
    }
  }

  function hashFile(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  }

  /**
   * 保留本地版本；设备短 id + 毫秒时间戳保证多客户端不会互相覆盖。
   * 内容相同的副本只留一份，同一路径最多留 MAX_CONFLICTS_PER_PATH 份。
   */
  function preserveConflict(abs, { prune = true } = {}) {
    const hash = hashFile(abs)
    const siblings = conflictSiblings(abs)
    for (const file of siblings) {
      try {
        if (hashFile(file) === hash) return { path: file, reused: true }
      } catch {
        /* 读不了就继续找 */
      }
    }
    const ranked = siblings
      .map((file) => {
        try {
          return { file, at: fs.statSync(file).mtimeMs }
        } catch {
          return null
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.at - b.at)
    // 首次同步（没有基线）不删旧副本：此时任何一份本地版本都可能是唯一的。
    while (prune && ranked.length >= MAX_CONFLICTS_PER_PATH) {
      fs.rmSync(ranked.shift().file, { force: true })
    }

    const device = String(deviceId ?? 'local').replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'local'
    const stamp = new Date(now()).toISOString().replace(/[-:TZ.]/g, '').slice(0, 17)
    let candidate = `${abs}.conflict-${device}-${stamp}`
    let counter = 1
    while (fs.existsSync(candidate)) candidate = `${abs}.conflict-${device}-${stamp}-${counter++}`
    fs.copyFileSync(abs, candidate)
    return { path: candidate, reused: false }
  }

  async function download(entry) {
    const content = await fetchRemote(entry)
    writeLocal(safeJoin(localRoot, entry.path), content, entry.mtimeMs)
    state.files[entry.path] = pick(entry)
  }

  let leaseRenewedAt = null
  /** 首次全量推送可能超过租约时长；过半后续租，避免上传到一半 409。 */
  async function renewLeaseIfNeeded() {
    if (leaseRenewedAt === null || now() - leaseRenewedAt < LEASE_RENEW_MS) return
    await api('/api/memory/lease', {
      method: 'POST',
      body: JSON.stringify({ action: 'renew' }),
    })
    leaseRenewedAt = now()
  }

  async function upload(entry) {
    await renewLeaseIfNeeded()
    const abs = safeJoin(localRoot, entry.path)
    const content = fs.readFileSync(abs)
    const response = await fetchImpl(
      `${base}/api/memory/file?path=${encodeURIComponent(entry.path)}&mtime=${entry.mtimeMs}`,
      {
        method: 'PUT',
        headers: auth,
        body: content,
        signal: AbortSignal.timeout(120_000),
      },
    )
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || payload.ok === false) {
      const error = new Error(`上传失败 ${entry.path}：${payload.error || `HTTP ${response.status}`}`)
      error.status = response.status
      throw error
    }
    state.files[entry.path] = pick(payload.entry ?? entry)
  }

  async function pullFrom(remote) {
    let count = 0
    let conflicts = 0
    for (const entry of remote.files ?? []) {
      // 冲突副本、锁文件、.git 元数据都不进入新客户端。
      if (!isSyncableMemoryPath(entry.path) || isInternalMemoryPath(entry.path)) continue
      const abs = safeJoin(localRoot, entry.path)
      const local = statEntry(abs)
      const base = state.files[entry.path]

      if (!local) {
        await download(entry)
        count += 1
        continue
      }
      if (sameEntry(local, entry)) {
        if (!sameEntry(entry, base)) state.files[entry.path] = pick(entry)
        continue
      }
      if (!base) {
        // 首次建基线且两端都有不同内容：没有共同祖先可判断谁更新，
        // 统一按「远端为准、本地留冲突副本」处理，绝不直接覆盖任一端。
        const content = await fetchRemote(entry)
        if (content.equals(fs.readFileSync(abs))) {
          writeLocal(abs, content, entry.mtimeMs)
          state.files[entry.path] = pick(entry)
          continue
        }
        const conflict = preserveConflict(abs, { prune: false })
        writeLocal(abs, content, entry.mtimeMs)
        state.files[entry.path] = pick(entry)
        conflicts += 1
        logConflict(entry.path, conflict)
        continue
      }

      const localChanged = !sameEntry(local, base)
      const remoteChanged = !sameEntry(entry, base)
      if (!remoteChanged) continue // 只有本地改动，交给 push
      if (!localChanged) {
        await download(entry)
        count += 1
        continue
      }

      // 两端都改：内容相同就只对齐 mtime；不同则远端为准、本地留副本。
      const content = await fetchRemote(entry)
      if (content.equals(fs.readFileSync(abs))) {
        writeLocal(abs, content, entry.mtimeMs)
        state.files[entry.path] = pick(entry)
        continue
      }
      const conflict = preserveConflict(abs)
      writeLocal(abs, content, entry.mtimeMs)
      state.files[entry.path] = pick(entry)
      conflicts += 1
      logConflict(entry.path, conflict)
    }
    saveState()
    if (count) log(`已拉取 ${count} 个记忆文件`)
    if (conflicts) log(`冲突已隔离 ${conflicts} 个文件（.conflict-* 不参与同步）`)
    return count
  }

  async function pull() {
    return pullFrom(await manifest())
  }

  function logConflict(relative, conflict) {
    log(
      `冲突：${relative}，已保留本地副本 ${path.basename(conflict.path)}` +
        (conflict.reused ? '（内容相同，复用已有副本）' : ''),
    )
  }

  /**
   * 先对照已有清单算「需要上传」的文件，只有确实有本机改动时才拿写租约。
   * 空闲轮次不再每 5 秒重复 acquire/manifest/release 三次请求，也不会因为
   * 短暂占用租约让另一个设备的推送被 409 跳过。
   */
  function planPush(remote) {
    const known = new Map((remote.files ?? []).map((entry) => [entry.path, entry]))
    const uploads = []
    const baseline = []
    const waiting = []
    for (const entry of walkMemoryFiles(localRoot, { skipConflicts: true })) {
      const other = known.get(entry.path)
      const base = state.files[entry.path]
      if (!other) {
        uploads.push(entry)
        continue
      }
      if (sameEntry(entry, other)) {
        if (!sameEntry(other, base)) baseline.push([entry.path, pick(other)])
        continue
      }
      if (!base) {
        // 没有基线时不能单凭 mtime 覆盖远端：先记住远端基线，下一轮 pull
        // 会把本地版本保留为冲突副本并收敛到远端。
        baseline.push([entry.path, pick(other)])
        continue
      }
      const localChanged = !sameEntry(entry, base)
      const remoteChanged = !sameEntry(other, base)
      if (!localChanged) continue
      if (remoteChanged) {
        // 不覆盖远端；下一轮 pull 会保留本地副本并取回远端版本。
        waiting.push(entry.path)
        continue
      }
      uploads.push(entry)
    }
    return { uploads, baseline, waiting }
  }

  function applyBaseline(baseline) {
    for (const [relative, entry] of baseline) state.files[relative] = entry
  }

  function logWaiting(waiting) {
    for (const relative of waiting) {
      log(`冲突：${relative} 两端均有改动，保留本地并等待拉取`)
    }
  }

  async function pushWith(remote) {
    const preflight = planPush(remote)
    if (!preflight.uploads.length) {
      if (preflight.baseline.length) {
        applyBaseline(preflight.baseline)
        saveState()
      }
      logWaiting(preflight.waiting)
      return 0
    }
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
    leaseRenewedAt = now()
    try {
      // 拿到租约后重新取一次清单：租约窗口内没有其他同步客户端写入，
      // 这次结果才是上传判断的权威基线。
      const plan = planPush(await manifest())
      applyBaseline(plan.baseline)
      let count = 0
      for (const entry of plan.uploads) {
        await upload(entry)
        count += 1
      }
      logWaiting(plan.waiting)
      saveState()
      if (count) log(`已推送 ${count} 个记忆文件`)
      return count
    } finally {
      await api('/api/memory/lease', {
        method: 'POST',
        body: JSON.stringify({ action: 'release' }),
      }).catch(() => {})
    }
  }

  async function push() {
    return pushWith(await manifest())
  }

  async function syncOnce() {
    // pull 与 push 共用同一份清单：push 在无本机改动时不发任何请求，
    // 有改动时再在租约内重新取清单，避免每轮多一次 GET。
    const remote = await manifest()
    const pulled = await pullFrom(remote)
    const pushed = await pushWith(remote)
    return { pulled, pushed }
  }

  return { pull, push, syncOnce, manifest }
}
