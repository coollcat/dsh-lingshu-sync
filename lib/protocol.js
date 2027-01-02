/**
 * 灵枢同步 · 共享协议
 *
 * 纯函数与常量：配对码、设备模型、时间格式、模式定义。
 * 服务端（server/）与桌面端（desktop/）都从这里取同一份口径，
 * 避免两端各写一套判断（配对码格式、名称唯一性、在线判定）。
 */
import { randomBytes, randomUUID } from 'node:crypto'

/** 协议版本：两端握手时校验，不同版本直接拒绝。 */
export const PROTOCOL_VERSION = 1

/** 三种连接模式。 */
export const MODES = Object.freeze(['ssh', 'lan', 'public'])

/** 模式的中文展示名。 */
export const MODE_LABELS = Object.freeze({
  ssh: 'SSH',
  lan: '局域网 (LAN)',
  public: '公网 (Public Internet)',
})

/** 配对码有效期：24 小时（需求 5）。 */
export const CODE_TTL_MS = 24 * 60 * 60 * 1000

/** 心跳间隔与离线判定。 */
export const HEARTBEAT_MS = 10_000
export const OFFLINE_AFTER_MS = 30_000

/** 配对码字母表：去掉易混字符 I O 0 1。 */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_PREFIX = 'LS'
const CODE_RANDOM_LENGTH = 8

/** 设备名称长度上限。 */
export const DEVICE_NAME_MAX = 40

/** 配对链接的 scheme（桌面端可整段粘贴）。 */
export const PAIRING_LINK_SCHEME = 'lingshu-sync'

/** 默认连接配置：Web 端可改，配对时随码下发给桌面端。 */
export function defaultProfiles() {
  return {
    ssh: { host: '', port: 22, user: '', remotePath: '', remotePort: '' },
    lan: { baseUrl: '' },
    public: { baseUrl: '' },
  }
}

/**
 * 生成配对码（规范形式：LS + 8 位字母数字）。
 * @param {(size:number)=>Buffer} random 可注入，便于测试。
 */
export function generatePairingCode(random = randomBytes) {
  const bytes = random(CODE_RANDOM_LENGTH)
  let out = CODE_PREFIX
  for (let i = 0; i < CODE_RANDOM_LENGTH; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return out
}

/**
 * 规范化用户输入的配对码：去空格/连字符、转大写，缺前缀时补 LS。
 * 返回空串表示不可识别。
 */
export function normalizePairingCode(input) {
  const raw = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!raw) return ''
  if (raw.startsWith(CODE_PREFIX)) return raw
  return CODE_PREFIX + raw
}

/** 展示形式：LS-ABCD-2345。 */
export function formatPairingCode(code) {
  const canonical = normalizePairingCode(code)
  if (canonical.length !== CODE_PREFIX.length + CODE_RANDOM_LENGTH) return canonical
  const body = canonical.slice(CODE_PREFIX.length)
  return `${CODE_PREFIX}-${body.slice(0, 4)}-${body.slice(4)}`
}

/**
 * 一次性配对链接：
 *   lingshu-sync://pair?code=LS-...&mode=lan&server=http%3A%2F%2Fhost%3A3080
 * SSH 模式的 server 是 ssh://user@host:22，port 是同步服务（DSH Web）端口。
 */
export function buildPairingLink({ code, mode, server, remotePort, basePath } = {}) {
  const params = new URLSearchParams()
  params.set('code', normalizePairingCode(code))
  if (mode) params.set('mode', mode)
  if (server) params.set('server', server)
  if (remotePort) params.set('port', String(remotePort))
  if (basePath) params.set('path', basePath)
  return `${PAIRING_LINK_SCHEME}://pair?${params.toString()}`
}

/**
 * 解析配对链接，或直接粘贴的配对码。
 * @returns {{code:string, mode:string|null, server:string|null, remotePort:number|null, basePath:string}|null}
 */
export function parsePairingLink(input) {
  const text = String(input ?? '').trim()
  if (!text) return null
  if (!text.includes('://')) {
    const code = normalizePairingCode(text)
    return isValidPairingCode(code)
      ? { code, mode: null, server: null, remotePort: null, basePath: '' }
      : null
  }
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== `${PAIRING_LINK_SCHEME}:`) return null
  const code = normalizePairingCode(url.searchParams.get('code') ?? '')
  if (!isValidPairingCode(code)) return null
  const remotePort = Number(url.searchParams.get('port'))
  return {
    code,
    mode: url.searchParams.get('mode') || null,
    server: url.searchParams.get('server') || null,
    remotePort: Number.isInteger(remotePort) && remotePort > 0 ? remotePort : null,
    basePath: url.searchParams.get('path') || '',
  }
}

/** 规范形式的合法性。 */
export function isValidPairingCode(code) {
  const canonical = normalizePairingCode(code)
  return (
    canonical.length === CODE_PREFIX.length + CODE_RANDOM_LENGTH &&
    canonical.startsWith(CODE_PREFIX) &&
    [...canonical.slice(CODE_PREFIX.length)].every((ch) => CODE_ALPHABET.includes(ch))
  )
}

/** 设备名称校验：必填、1..40 字符、不含控制字符。 */
export function validateDeviceName(input) {
  const name = String(input ?? '').trim()
  if (!name) return { ok: false, error: '请先为设备设定名称' }
  if (name.length > DEVICE_NAME_MAX) {
    return { ok: false, error: `设备名称不能超过 ${DEVICE_NAME_MAX} 个字符` }
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return { ok: false, error: '设备名称不能包含控制字符' }
  }
  return { ok: true, name }
}

/** 唯一性判据：去空白、大小写不敏感。 */
export function deviceNameKey(name) {
  return String(name ?? '').trim().toLowerCase()
}

/**
 * 设备类型自动识别（需求 4）。
 * @param {{platform:string, release?:string, androidHint?:boolean}} os
 */
export function detectDeviceType(os = {}) {
  const platform = String(os.platform ?? '')
  if (os.androidHint) return 'Android'
  if (platform === 'win32') return 'Windows PC'
  if (platform === 'darwin') return 'macOS'
  if (platform === 'linux') return 'Linux Server'
  if (platform === 'android') return 'Android'
  return platform ? `其他 (${platform})` : '未知设备'
}

/**
 * 把时间格式化为 YYYY-MM-DD HH:mm（需求 4：上线时间精确到分钟）。
 * @param {number|string|Date} value 毫秒时间戳 / ISO 字符串 / Date
 * @param {string} [timeZone] IANA 时区；缺省使用运行环境本地时区
 */
export function formatMinute(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: timeZone || undefined,
  }).formatToParts(date)
  const get = (type) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

/** 设备是否在线：最后一次心跳在离线阈值内。 */
export function isDeviceOnline(device, now, offlineAfterMs = OFFLINE_AFTER_MS) {
  if (!device?.lastSeenAt) return false
  return now - device.lastSeenAt < offlineAfterMs
}

/**
 * 设备对外视图（Web 端设备列表的字段口径）。
 * 只暴露展示所需字段，绝不含 token/tokenHash。
 */
export function toPublicDevice(device, now, offlineAfterMs = OFFLINE_AFTER_MS) {
  const online = isDeviceOnline(device, now, offlineAfterMs)
  return {
    id: device.id,
    name: device.name,
    alias: device.alias ?? '',
    type: device.type,
    connectedAt: device.connectedAt,
    connectedAtText: formatMinute(device.connectedAt),
    lastSeenAt: device.lastSeenAt,
    mode: device.mode,
    modeLabel: MODE_LABELS[device.mode] ?? device.mode,
    status: online ? 'online' : 'offline',
    statusLabel: online ? '在线' : '离线',
    latencyMs: Number.isFinite(device.latencyMs) ? device.latencyMs : null,
    os: device.os ?? null,
  }
}

/** 中位数（延迟统计用）。 */
export function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (!list.length) return null
  const mid = Math.floor(list.length / 2)
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2
}

/** 新设备 id。 */
export function newDeviceId() {
  return randomUUID()
}
