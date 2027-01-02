/**
 * 灵枢同步 · 记忆目录服务（服务端）
 *
 * 把 Web 端机器上的灵枢记忆根变成可同步的资源：
 * 清单 / 读 / 写 / 删，加一把单写者租约（避免两端同时写坏记忆库）。
 * 所有路径先归一化再校验必须落在 root 内（防目录穿越）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { safeJoin, walkMemoryFiles } from './memory-files.js'

const LEASE_TTL_MS = 60_000

export function createMemoryService({ root, now = () => Date.now(), originFile = null } = {}) {
  if (!root) throw new Error('memory root 未配置')
  // root 可以是函数：灵枢记忆根在连接后可能被改写，接口必须跟着走。
  const resolveRoot = () => path.resolve(typeof root === 'function' ? root() : root)
  const lease = { owner: null, expiresAt: 0, acquiredAt: 0 }

  function resolveSafe(relative) {
    return safeJoin(resolveRoot(), relative)
  }

  // ── 来源记录：文件第一次经同步接口落到本机时记下上传设备，之后本机或对端
  // 改写（如 access_count 更新）不改来源。独立文件按需读改写，避免两个 DSH
  // 进程各自的旧快照互相覆盖。
  function readOrigins() {
    if (!originFile) return { version: 1, paths: {} }
    try {
      const raw = JSON.parse(fs.readFileSync(originFile, 'utf8'))
      if (raw && raw.paths && typeof raw.paths === 'object' && !Array.isArray(raw.paths)) {
        return { version: 1, paths: raw.paths }
      }
    } catch {
      // 首次或文件损坏时从空表开始。
    }
    return { version: 1, paths: {} }
  }

  function writeOrigins(data) {
    if (!originFile) return
    fs.mkdirSync(path.dirname(originFile), { recursive: true })
    const tmp = `${originFile}.tmp-${process.pid}-${Math.random().toString(16).slice(2, 8)}`
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    fs.renameSync(tmp, originFile)
  }

  function originKey(relative, abs) {
    return path.relative(resolveRoot(), abs).split(path.sep).join('/')
  }

  function recordOrigin(key, deviceId) {
    if (!originFile || !deviceId) return
    const data = readOrigins()
    data.paths[key] = { deviceId, at: Math.round(now()) }
    writeOrigins(data)
  }

  function dropOrigin(key) {
    if (!originFile) return
    const data = readOrigins()
    if (!Object.hasOwn(data.paths, key)) return
    delete data.paths[key]
    writeOrigins(data)
  }

  /** 现存文件的来源表：{ 相对路径: { deviceId, at } }。没有记录的文件由本机创建。 */
  function origins() {
    const out = {}
    const rootAbs = resolveRoot()
    for (const [key, origin] of Object.entries(readOrigins().paths)) {
      if (!origin || typeof origin !== 'object') continue
      let abs
      try {
        abs = safeJoin(rootAbs, key)
      } catch {
        continue
      }
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue
      out[key] = {
        deviceId: typeof origin.deviceId === 'string' ? origin.deviceId : null,
        at: Number(origin.at) || 0,
      }
    }
    return out
  }

  function manifest() {
    const rootAbs = resolveRoot()
    const files = walkMemoryFiles(rootAbs)
    return { root: rootAbs, files, lease: leaseInfo() }
  }

  function leaseInfo() {
    const active = lease.owner && lease.expiresAt > now()
    return {
      owner: active ? lease.owner : null,
      expiresAt: active ? lease.expiresAt : 0,
      active: Boolean(active),
    }
  }

  function acquireLease(deviceId, ttlMs = LEASE_TTL_MS) {
    const timestamp = now()
    if (lease.owner && lease.owner !== deviceId && lease.expiresAt > timestamp) {
      return { ok: false, status: 409, error: `记忆库正被设备 ${lease.owner} 写入`, lease: leaseInfo() }
    }
    lease.owner = deviceId
    lease.acquiredAt = timestamp
    lease.expiresAt = timestamp + ttlMs
    return { ok: true, lease: leaseInfo() }
  }

  function renewLease(deviceId, ttlMs = LEASE_TTL_MS) {
    if (lease.owner !== deviceId || lease.expiresAt <= now()) {
      return { ok: false, status: 409, error: '写租约已失效，请重新获取', lease: leaseInfo() }
    }
    lease.expiresAt = now() + ttlMs
    return { ok: true, lease: leaseInfo() }
  }

  function releaseLease(deviceId) {
    if (lease.owner === deviceId) {
      lease.owner = null
      lease.expiresAt = 0
    }
    return { ok: true, lease: leaseInfo() }
  }

  function requireLease(deviceId) {
    if (!deviceId) return { ok: false, status: 401, error: '缺少设备凭证' }
    if (lease.owner !== deviceId || lease.expiresAt <= now()) {
      return { ok: false, status: 409, error: '写操作需要先获取租约', lease: leaseInfo() }
    }
    return { ok: true }
  }

  function readFile(relative) {
    const abs = resolveSafe(relative)
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return { ok: false, status: 404, error: `文件不存在：${relative}` }
    }
    return { ok: true, content: fs.readFileSync(abs) }
  }

  function writeFile(relative, content, { deviceId, mtimeMs } = {}) {
    const guard = requireLease(deviceId)
    if (!guard.ok) return guard
    const abs = resolveSafe(relative)
    if (abs === resolveRoot()) return { ok: false, status: 400, error: '不能写入根目录' }
    const existed = fs.existsSync(abs)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    // 同目录临时文件 + rename：读端（灵枢/其他客户端）不会看到半个文件。
    const tmp = `${abs}.tmp-${process.pid}-${Math.random().toString(16).slice(2, 10)}`
    fs.writeFileSync(tmp, content)
    if (Number.isFinite(mtimeMs)) {
      const date = new Date(mtimeMs)
      fs.utimesSync(tmp, date, date)
    }
    fs.renameSync(tmp, abs)
    if (!existed) recordOrigin(originKey(relative, abs), deviceId)
    const stat = fs.statSync(abs)
    return { ok: true, entry: { path: relative, size: stat.size, mtimeMs: Math.round(stat.mtimeMs) } }
  }

  function removeFile(relative, { deviceId } = {}) {
    const guard = requireLease(deviceId)
    if (!guard.ok) return guard
    const abs = resolveSafe(relative)
    if (abs === resolveRoot()) return { ok: false, status: 400, error: '不能删除根目录' }
    if (!fs.existsSync(abs)) return { ok: true }
    let stat
    try {
      stat = fs.lstatSync(abs)
    } catch {
      return { ok: true }
    }
    if (stat.isDirectory()) return { ok: false, status: 400, error: '不能删除目录' }
    fs.rmSync(abs)
    dropOrigin(originKey(relative, abs))
    return { ok: true }
  }

  return {
    get root() {
      return resolveRoot()
    },
    manifest,
    leaseInfo,
    acquireLease,
    renewLease,
    releaseLease,
    readFile,
    writeFile,
    removeFile,
    origins,
  }
}
