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

export function createMemoryService({ root, now = () => Date.now() } = {}) {
  if (!root) throw new Error('memory root 未配置')
  // root 可以是函数：灵枢记忆根在连接后可能被改写，接口必须跟着走。
  const resolveRoot = () => path.resolve(typeof root === 'function' ? root() : root)
  const lease = { owner: null, expiresAt: 0, acquiredAt: 0 }

  function resolveSafe(relative) {
    return safeJoin(resolveRoot(), relative)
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
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    // 同目录临时文件 + rename：读端（灵枢/其他客户端）不会看到半个文件。
    const tmp = `${abs}.tmp-${process.pid}-${Math.random().toString(16).slice(2, 10)}`
    fs.writeFileSync(tmp, content)
    if (Number.isFinite(mtimeMs)) {
      const date = new Date(mtimeMs)
      fs.utimesSync(tmp, date, date)
    }
    fs.renameSync(tmp, abs)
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
  }
}
