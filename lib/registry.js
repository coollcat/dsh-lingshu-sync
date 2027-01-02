/**
 * 灵枢同步 · 设备与配对码注册表
 *
 * 单一事实源：配对码（24h 有效期）、设备（名称唯一、token 只存哈希）、
 * 三种模式的连接配置。所有时间判断走注入的 `now()`，测试可用假时钟。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  CODE_TTL_MS,
  MODES,
  OFFLINE_AFTER_MS,
  PROTOCOL_VERSION,
  defaultProfiles,
  detectDeviceType,
  deviceNameKey,
  formatPairingCode,
  generatePairingCode,
  isDeviceOnline,
  isValidPairingCode,
  newDeviceId,
  normalizePairingCode,
  toPublicDevice,
  validateDeviceName,
} from './protocol.js'

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a), 'hex')
  const right = Buffer.from(String(b), 'hex')
  return left.length === right.length && timingSafeEqual(left, right)
}

const ALIAS_MAX_LENGTH = 40

/** 备注名：只影响展示与来源标签，不要求唯一、不改变配对名称；留空表示恢复默认。 */
function validateAlias(value) {
  if (value === undefined || value === null) return { ok: true, alias: '' }
  if (typeof value !== 'string') return { ok: false, error: '备注名必须是字符串' }
  const alias = value.replace(/\s+/g, ' ').trim()
  if (alias.length > ALIAS_MAX_LENGTH) {
    return { ok: false, error: `备注名不能超过 ${ALIAS_MAX_LENGTH} 个字符` }
  }
  return { ok: true, alias }
}

/** 校验连接参数；保证生成的配对链接可用（尤其是 SSH 需要主机、用户与同步服务端口）。 */
function validateConnectionProfile(mode, profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return '连接参数必须是对象'
  }
  if (mode === 'ssh') {
    if (!String(profile.host ?? '').trim()) return '请填写 SSH 主机'
    if (!String(profile.user ?? '').trim()) return '请填写 SSH 用户'
    if (profile.remotePort === '' || profile.remotePort == null) return '请填写同步服务端口'
    for (const [key, label] of [
      ['port', 'SSH 端口'],
      ['remotePort', '同步服务端口'],
    ]) {
      const value = profile[key]
      if (value === '' || value == null) continue
      const port = Number(value)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return `${label}必须是 1-65535 的整数`
      }
    }
    return null
  }
  const baseUrl = String(profile.baseUrl ?? '').trim()
  if (!baseUrl) return null
  try {
    const url = new URL(baseUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return '地址必须以 http:// 或 https:// 开头'
    }
  } catch {
    return '地址格式不正确'
  }
  return null
}

/**
 * @param {object} [options]
 * @param {string|null} [options.file] 持久化文件；null = 仅内存（测试）
 * @param {() => number} [options.now] 时钟注入
 * @param {number} [options.codeTtlMs] 配对码有效期
 * @param {number} [options.offlineAfterMs] 离线判定阈值
 */
export function createRegistry({
  file = null,
  now = () => Date.now(),
  codeTtlMs = CODE_TTL_MS,
  offlineAfterMs = OFFLINE_AFTER_MS,
  random = randomBytes,
} = {}) {
  const state = {
    version: 1,
    devices: {},
    codes: {},
    profiles: defaultProfiles(),
    settings: {},
  }

  if (file && fs.existsSync(file)) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (raw && typeof raw === 'object') {
      state.devices = raw.devices ?? {}
      state.codes = raw.codes ?? {}
      state.profiles = { ...defaultProfiles(), ...(raw.profiles ?? {}) }
      state.settings = raw.settings ?? {}
    }
  }

  function save() {
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}`
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, file)
  }

  /**
   * 同一个 profile 可能同时跑多个 DSH 进程，它们共用这份 registry.json。
   * 每个操作前先重读磁盘，避免一个进程用旧快照覆盖另一个进程刚写入的变更。
   */
  function refresh() {
    if (!file) return
    let raw
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return
    }
    if (!raw || typeof raw !== 'object') return
    state.devices = raw.devices ?? {}
    state.codes = raw.codes ?? {}
    state.profiles = { ...defaultProfiles(), ...(raw.profiles ?? {}) }
    state.settings = raw.settings ?? {}
  }

  function isCodeExpired(record, at = now()) {
    return record.expiresAt <= at
  }

  function findCode(input) {
    const canonical = normalizePairingCode(input)
    if (!isValidPairingCode(canonical)) {
      return { ok: false, status: 400, error: '配对码格式不正确，请检查后重试' }
    }
    const record = state.codes[canonical]
    if (!record) {
      return { ok: false, status: 404, error: '配对码不存在，请在 Web 端重新生成' }
    }
    // 重新生成配对码会吊销此前未使用的旧码：旧链接必须明确失效，
    // 不能因为「还没用过」就继续可用。
    if (record.revokedAt) {
      return { ok: false, status: 410, error: '配对链接已失效，请重新生成', record }
    }
    if (isCodeExpired(record)) {
      return { ok: false, status: 410, error: '配对码已过期，请重新生成', record }
    }
    return { ok: true, canonical, record }
  }

  function setCodeError(canonical, error) {
    const record = state.codes[canonical]
    if (!record) return
    record.lastError = error
    record.lastErrorAt = now()
    save()
  }

  /** 需求 1：选择模式后立即生成配对码。 */
  function createCode(mode, profile) {
    refresh()
    if (!MODES.includes(mode)) {
      return { ok: false, status: 400, error: `未知连接模式：${mode}` }
    }
    let code = generatePairingCode(random)
    for (let i = 0; i < 20 && state.codes[code]; i += 1) {
      code = generatePairingCode(random)
    }
    const inputProfile =
      profile && typeof profile === 'object' && !Array.isArray(profile)
        ? profile
        : state.profiles[mode] ?? {}
    const profileError = validateConnectionProfile(mode, inputProfile)
    if (profileError) return { ok: false, status: 400, error: profileError }
    const profileSnapshot = {}
    for (const [key, value] of Object.entries(inputProfile)) {
      if (value === undefined || value === null) continue
      profileSnapshot[key] = typeof value === 'string' ? value.trim() : value
    }
    // 参数校验通过、确实要生成新码时，才吊销旧码：生成失败不能把旧码也弄失效。
    // 过期配对码没有任何用途：顺手清理，避免 registry.json 无限增长。
    // 同一实例只保留最新一枚可用配对码：把此前未使用、未过期的旧码标记吊销，
    // 避免旧链接在生成新码后仍然可用（用户以为已经作废）。
    const timestamp = now()
    for (const [key, record] of Object.entries(state.codes)) {
      if (record.expiresAt <= timestamp) {
        delete state.codes[key]
        continue
      }
      if (!record.usedAt && !record.revokedAt) record.revokedAt = timestamp
    }
    const record = {
      code,
      mode,
      createdAt: now(),
      expiresAt: now() + codeTtlMs,
      profile: profileSnapshot,
      usedAt: null,
      usedBy: [],
      revokedAt: null,
      lastError: null,
    }
    state.codes[code] = record
    save()
    return { ok: true, record: publicCode(record) }
  }

  function publicCode(record) {
    const expired = isCodeExpired(record)
    return {
      code: record.code,
      codeText: formatPairingCode(record.code),
      mode: record.mode,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      expired,
      used: Boolean(record.usedAt),
      usedAt: record.usedAt ?? null,
      revoked: Boolean(record.revokedAt),
      revokedAt: record.revokedAt ?? null,
      profile: record.profile ?? null,
      pairedCount: record.usedBy.length,
      lastError: record.lastError ?? null,
    }
  }

  function getCode(input) {
    refresh()
    const found = findCode(input)
    if (!found.ok) {
      return {
        ok: false,
        status: found.status,
        error: found.error,
        code: found.record ? publicCode(found.record) : null,
      }
    }
    return { ok: true, code: publicCode(found.record) }
  }

  function findDeviceByName(name) {
    const key = deviceNameKey(name)
    return Object.values(state.devices).find((device) => device.nameKey === key) ?? null
  }

  /**
   * 桌面端配对：校验配对码 + 设备名称唯一性，签发设备 token。
   * token 明文只返回一次，落盘只存 sha256。
   */
  function pair({ code, deviceName, os = {} }) {
    refresh()
    const nameCheck = validateDeviceName(deviceName)
    if (!nameCheck.ok) {
      return { ok: false, status: 400, error: nameCheck.error }
    }
    const found = findCode(code)
    if (!found.ok) {
      if (found.record) setCodeError(normalizePairingCode(code), found.error)
      return { ok: false, status: found.status, error: found.error }
    }
    if (found.record.usedAt) {
      const error = '配对链接已被使用，请重新生成'
      setCodeError(found.canonical, error)
      return { ok: false, status: 410, error }
    }
    const duplicate = findDeviceByName(nameCheck.name)
    if (duplicate) {
      const error = '名称已存在，请修改'
      setCodeError(found.canonical, error)
      return { ok: false, status: 409, error, conflictWith: duplicate.name }
    }

    const token = randomBytes(32).toString('base64url')
    const timestamp = now()
    const device = {
      id: newDeviceId(),
      name: nameCheck.name,
      nameKey: deviceNameKey(nameCheck.name),
      alias: '',
      type: detectDeviceType(os),
      mode: found.record.mode,
      os: {
        platform: os.platform ?? 'unknown',
        release: os.release ?? '',
        arch: os.arch ?? '',
      },
      tokenHash: sha256(token),
      createdAt: timestamp,
      connectedAt: timestamp,
      lastSeenAt: timestamp,
      latencyMs: null,
    }
    state.devices[device.id] = device
    found.record.usedAt = timestamp
    found.record.usedBy.push(device.id)
    found.record.lastError = null
    save()
    return {
      ok: true,
      protocolVersion: PROTOCOL_VERSION,
      token,
      device: toPublicDevice(device, timestamp, offlineAfterMs),
      mode: device.mode,
      profile: found.record.profile ?? state.profiles[device.mode] ?? {},
    }
  }

  /**
   * 回滚恢复一次性配对码：配对成功（码被标记 used）但接入端后续建通道/延迟探测
   * 失败时，撤销设备登记之外还要把码恢复成「未使用」，用户才能直接用同一链接重试。
   *
   * 只有满足全部条件才恢复，避免被滥用成「任意重放已用配对码」：
   *   - 码存在、未过期、未被重新生成吊销
   *   - 该码的使用者恰好只有 deviceId 这一台设备（一次性码正常只会有一台）
   * 返回 { ok, status?, restored?, error?, code? }；code 为公开视图（used/revoked 等）。
   */
  function restorePairing({ code, deviceId } = {}) {
    if (!deviceId) return { ok: false, status: 400, error: '缺少设备 ID' }
    const found = findCode(code)
    if (!found.ok) return { ok: false, status: found.status, error: found.error }
    const record = found.record
    if (!record.usedAt && (record.usedBy ?? []).length === 0) {
      // 幂等：码本来就没被消费，直接告诉调用方可重试。
      return { ok: true, restored: false, code: publicCode(record) }
    }
    const usedBy = record.usedBy ?? []
    if (usedBy.length !== 1 || usedBy[0] !== deviceId) {
      return { ok: false, status: 409, error: '配对码已被其他设备使用，无法恢复' }
    }
    record.usedAt = null
    record.usedBy = []
    record.lastError = null
    save()
    return { ok: true, restored: true, code: publicCode(record) }
  }

  function authenticate(deviceId, token) {
    refresh()
    const device = state.devices[deviceId]
    if (!device || !token) return null
    return safeEqualHex(device.tokenHash, sha256(String(token))) ? device : null
  }

  function heartbeat(deviceId, token, { latencyMs } = {}) {
    refresh()
    const device = authenticate(deviceId, token)
    if (!device) return { ok: false, status: 401, error: '设备凭证无效' }
    const timestamp = now()
    const wasOnline = isDeviceOnline(device, timestamp, offlineAfterMs)
    device.lastSeenAt = timestamp
    if (!wasOnline) device.connectedAt = timestamp
    if (Number.isFinite(latencyMs)) device.latencyMs = Math.round(latencyMs)
    save()
    return { ok: true, device: toPublicDevice(device, timestamp, offlineAfterMs) }
  }

  function listDevices() {
    refresh()
    const timestamp = now()
    return Object.values(state.devices)
      .sort((a, b) => b.connectedAt - a.connectedAt)
      .map((device) => toPublicDevice(device, timestamp, offlineAfterMs))
  }

  function getProfiles() {
    refresh()
    return JSON.parse(JSON.stringify(state.profiles))
  }

  /** 插件自身的持久化设置（如首次引导状态）。 */
  function getSettings() {
    refresh()
    return JSON.parse(JSON.stringify(state.settings))
  }

  function updateSettings(patch) {
    refresh()
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { ok: false, status: 400, error: '设置必须是对象' }
    }
    state.settings = { ...state.settings, ...patch }
    save()
    return { ok: true, settings: getSettings() }
  }

  function setProfile(mode, patch) {
    refresh()
    if (!MODES.includes(mode)) return { ok: false, status: 400, error: `未知连接模式：${mode}` }
    const current = state.profiles[mode] ?? {}
    const next = { ...current }
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (value === undefined || value === null) continue
      next[key] = typeof value === 'string' ? value.trim() : value
    }
    if (mode === 'ssh' && next.port !== undefined) {
      const port = Number(next.port)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, status: 400, error: 'SSH 端口必须是 1-65535 的整数' }
      }
      next.port = port
    }
    if (mode === 'ssh' && next.remotePort) {
      const remotePort = Number(next.remotePort)
      if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) {
        return { ok: false, status: 400, error: '同步服务端口必须是 1-65535 的整数' }
      }
      next.remotePort = remotePort
    }
    if (mode !== 'ssh') {
      const profileError = validateConnectionProfile(mode, next)
      if (profileError) return { ok: false, status: 400, error: profileError }
    }
    state.profiles[mode] = next
    save()
    return { ok: true, profiles: getProfiles() }
  }

  function revokeDevice(deviceId, token) {
    refresh()
    const device = authenticate(deviceId, token)
    if (!device) return { ok: false, status: 401, error: '设备凭证无效' }
    delete state.devices[deviceId]
    save()
    return { ok: true }
  }

  /** 所有者（Web 界面会话）移除设备，不需要设备自身 token。 */
  function removeDevice(deviceId) {
    refresh()
    const device = state.devices[deviceId]
    if (!device) return { ok: false, status: 404, error: '设备不存在' }
    delete state.devices[deviceId]
    save()
    return { ok: true, name: device.name }
  }

  /** 所有者（Web 界面会话）设置设备备注名；空字符串清除。 */
  function setDeviceAlias(deviceId, alias) {
    refresh()
    const device = state.devices[deviceId]
    if (!device) return { ok: false, status: 404, error: '设备不存在' }
    const check = validateAlias(alias)
    if (!check.ok) return { ok: false, status: 400, error: check.error }
    if (check.alias) device.alias = check.alias
    else delete device.alias
    save()
    return { ok: true, device: toPublicDevice(device, now(), offlineAfterMs) }
  }

  /** 在线状态快照（服务端用于判断是否需要推送 SSE）。 */
  function statusFingerprint() {
    refresh()
    const timestamp = now()
    return Object.values(state.devices)
      .map((device) => `${device.id}:${isDeviceOnline(device, timestamp, offlineAfterMs) ? 1 : 0}:${device.lastSeenAt}`)
      .sort()
      .join('|')
  }

  return {
    state,
    now,
    offlineAfterMs,
    createCode,
    getCode,
    pair,
    heartbeat,
    authenticate,
    listDevices,
    getProfiles,
    setProfile,
    getSettings,
    updateSettings,
    revokeDevice,
    restorePairing,
    removeDevice,
    setDeviceAlias,
    statusFingerprint,
    save,
  }
}
