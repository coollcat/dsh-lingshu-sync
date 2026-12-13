/**
 * 灵枢同步 · 桌面端代理
 *
 * 配对 → 建立通道 → 检测/安装灵枢 → 配置记忆根 → 心跳与同步。
 * 状态语义：
 *   未连接  尚未配对或已断开
 *   已配置  灵枢已安装并写好记忆根，但通道未就绪
 *   已连接  通道、心跳、同步都在运行
 *   错误    任何一步失败；lastError 带完整日志，绝不静默
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  HEARTBEAT_MS,
  MODE_LABELS,
  PROTOCOL_VERSION,
  detectDeviceType,
  median,
  parsePairingLink,
  validateDeviceName,
} from './protocol.js'
import { createLingshu } from './lingshu.js'
import { createMemorySync } from './sync.js'
import { createTransport } from './transport.js'

const SYNC_INTERVAL_MS = 5000

function osInfo() {
  const platform = os.platform()
  return {
    platform,
    release: os.release(),
    arch: os.arch(),
    androidHint: platform === 'linux' && (fs.existsSync('/system/build.prop') || Boolean(process.env.ANDROID_ROOT)),
  }
}

export function createAgent({
  home = os.homedir(),
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  clock = () => performance.now(),
  lingshu = createLingshu({ home, env }),
  transportFactory = createTransport,
  syncFactory = createMemorySync,
  stateDir = path.join(home, '.lingshu-sync'),
  syncRoot = path.join(stateDir, 'memory'),
} = {}) {
  const configFile = path.join(stateDir, 'config.json')
  const logFile = path.join(stateDir, 'agent.log')
  const logs = []
  let config = readConfig()
  let transport = null
  let memorySync = null
  let timers = []
  let status = '未连接'
  let lastError = null
  let latencyMs = null
  let busy = false
  let lingshuState = null

  function readConfig() {
    try {
      return JSON.parse(fs.readFileSync(configFile, 'utf8'))
    } catch {
      return {}
    }
  }

  function persist() {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2), { mode: 0o600 })
  }

  function log(text) {
    const entry = { at: now(), text: String(text) }
    logs.push(entry)
    if (logs.length > 400) logs.shift()
    try {
      fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 })
      fs.appendFileSync(logFile, `[${new Date(entry.at).toISOString()}] ${entry.text}\n`)
    } catch {
      /* 日志文件不可写不影响主流程；内存日志仍可见 */
    }
  }

  function refreshLingshu() {
    lingshuState = lingshu.detect()
    return lingshuState
  }

  function lingshuSummary() {
    return {
      installed: Boolean(lingshuState?.installed),
      via: lingshuState?.via ?? null,
      stateRoot: lingshuState?.stateRoot ?? lingshu.stateRoot(),
      pathsFile: lingshuState?.pathsFile ?? lingshu.pathsFile(),
      configuredRoot: lingshu.readConfiguredRoot(),
    }
  }

  function snapshot() {
    return {
      protocolVersion: PROTOCOL_VERSION,
      status,
      statusLabel: status,
      deviceName: config.deviceName ?? '',
      deviceType: detectDeviceType(osInfo()),
      deviceId: config.deviceId ?? null,
      mode: config.mode ?? null,
      modeLabel: config.mode ? MODE_LABELS[config.mode] : null,
      serverUrl: config.serverUrl ?? '',
      syncRoot,
      latencyMs: latencyMs == null ? null : Math.round(latencyMs * 10) / 10,
      lastError,
      lingshu: lingshuSummary(),
      logs: logs.slice(-200),
    }
  }

  async function postJson(url, payload, headers = {}) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${response.status}`)
    }
    return data
  }

  /** 延迟探测：20 次 /api/ping 的中位数。 */
  async function probeLatency(baseUrl, samples = 20) {
    const values = []
    for (let i = 0; i < samples; i += 1) {
      const started = clock()
      const response = await fetchImpl(`${baseUrl}/api/ping`)
      if (!response.ok) throw new Error(`延迟探测失败：HTTP ${response.status}`)
      await response.json().catch(() => ({}))
      values.push(clock() - started)
    }
    const value = median(values)
    return value == null ? 0 : value
  }

  function stopLoops() {
    for (const timer of timers) clearInterval(timer)
    timers = []
  }

  async function stopTransport() {
    stopLoops()
    memorySync = null
    if (transport) {
      try {
        await transport.stop()
      } catch {
        /* 关闭失败不阻塞状态切换 */
      }
      transport = null
    }
  }

  async function heartbeat() {
    if (!transport?.baseUrl || !config.deviceId || !config.token) return
    const response = await fetchImpl(`${transport.baseUrl}/api/devices/${config.deviceId}/heartbeat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ latencyMs }),
    })
    if (!response.ok) throw new Error(`心跳失败：HTTP ${response.status}`)
  }

  function startLoops() {
    stopLoops()
    const beat = () => {
      heartbeat().catch((error) => log(error.message))
    }
    beat()
    timers.push(setInterval(beat, HEARTBEAT_MS))

    const runSync = () => {
      if (!memorySync) return
      memorySync
        .syncOnce()
        .catch((error) => log(`同步失败：${error.message}`))
    }
    timers.push(setInterval(runSync, SYNC_INTERVAL_MS))
    setTimeout(runSync, 200)
  }

  /** 按模式打开一条已就绪的通道（SSH 起隧道；局域网/公网直连并做健康检查）。 */
  async function openTransport({ mode, profile = {}, remotePort }) {
    const channel = await transportFactory({
      mode,
      profile,
      remotePort,
      fetch: fetchImpl,
      log,
    })
    await channel.start()
    return channel
  }

  /**
   * 连接：配对 → 通道 → 延迟 → 灵枢检测/安装/配置 → 心跳与同步。
   * 名称必填（需求 3）；安装失败带完整日志（需求 5）。
   * `link` 可整段粘贴 Web 端生成的一次性配对链接。
   */
  async function connect({ deviceName, code, serverUrl, link } = {}) {
    if (busy) throw new Error('正在连接，请稍候')
    busy = true
    lastError = null
    try {
      const nameCheck = validateDeviceName(deviceName ?? config.deviceName)
      if (!nameCheck.ok) throw new Error(nameCheck.error)
      config.deviceName = nameCheck.name

      const parsed = link ? parsePairingLink(link) : null
      if (link && !parsed) throw new Error('配对链接格式不正确')
      const pairingCode = code ?? parsed?.code ?? null
      const basePath = (parsed?.basePath ?? '').replace(/\/$/, '')
      const target = String(
        serverUrl ??
          (parsed?.server?.startsWith('http') ? parsed.server : null) ??
          config.serverUrl ??
          'http://127.0.0.1:7787',
      ).replace(/\/$/, '')
      config.serverUrl = target

      let sshHint = null
      if (parsed?.server?.startsWith('ssh://')) {
        const url = new URL(parsed.server)
        sshHint = {
          host: url.hostname,
          port: Number(url.port) || 22,
          user: decodeURIComponent(url.username),
          remotePort: parsed.remotePort,
        }
      }
      let mode = parsed?.mode ?? config.mode ?? 'lan'
      if (sshHint) mode = 'ssh'

      let channel = null
      if (pairingCode) {
        let apiBase = target + basePath
        if (mode === 'ssh') {
          const profile = { ...(config.profile ?? {}), ...(sshHint ?? {}) }
          config.serverPort = sshHint?.remotePort ?? config.serverPort
          channel = await openTransport({ mode, profile, remotePort: config.serverPort })
          apiBase = channel.baseUrl + basePath
        }
        log(`正在配对（${apiBase}）…`)
        const paired = await postJson(`${apiBase}/api/pair`, {
          code: pairingCode,
          deviceName: nameCheck.name,
          os: osInfo(),
        })
        config.deviceId = paired.device.id
        config.token = paired.token
        config.mode = paired.mode
        config.profile = { ...(paired.profile ?? {}) }
        if (paired.mode === 'ssh' && sshHint) Object.assign(config.profile, sshHint)
        config.pairedAt = now()
        log(`配对成功：设备「${paired.device.name}」（${paired.device.type}），模式 ${MODE_LABELS[paired.mode]}`)
        if (!channel) {
          const profile = { ...config.profile }
          if (paired.mode !== 'ssh') profile.baseUrl = target + basePath
          channel = await openTransport({ mode: paired.mode, profile, remotePort: config.serverPort })
        }
      } else if (!config.deviceId || !config.token) {
        throw new Error('首次连接需要配对链接')
      } else {
        const profile = { ...(config.profile ?? {}) }
        if (config.mode !== 'ssh' && !profile.baseUrl) profile.baseUrl = target + basePath
        channel = await openTransport({ mode: config.mode, profile, remotePort: config.serverPort })
      }
      transport = channel
      persist()

      latencyMs = await probeLatency(transport.baseUrl)
      log(`通道延迟中位数 ${latencyMs.toFixed(1)} ms`)

      if (!refreshLingshu().installed) {
        log('本机未检测到灵枢，开始静默安装…')
        const result = lingshu.install({ log })
        log(result.log)
        if (!result.ok) {
          status = '错误'
          lastError = `${result.error}\n\n${result.log}`
          throw new Error(result.error)
        }
        refreshLingshu()
      } else {
        log(`已检测到灵枢（${lingshuState.via}）`)
      }

      fs.mkdirSync(syncRoot, { recursive: true })
      const configured = lingshu.configure({ root: syncRoot })
      if (!configured.ok) {
        status = '错误'
        lastError = configured.error
        throw new Error(configured.error)
      }
      log(
        `灵枢记忆根已配置：${configured.root}` +
          (configured.previousRoot ? `（原记忆根 ${configured.previousRoot}，已备份到 ${configured.backup}）` : ''),
      )
      status = '已配置'

      memorySync = syncFactory({
        baseUrl: transport.baseUrl,
        deviceId: config.deviceId,
        token: config.token,
        localRoot: syncRoot,
        fetch: fetchImpl,
        log,
      })
      startLoops()
      status = '已连接'
      persist()
      log('已连接：心跳与记忆同步已启动')
      return snapshot()
    } catch (error) {
      if (status !== '错误') status = transport ? '已配置' : '未连接'
      if (!lastError) lastError = error.message
      log(`连接失败：${error.message}`)
      await stopTransport()
      throw error
    } finally {
      busy = false
    }
  }

  async function disconnect() {
    await stopTransport()
    status = lingshu.readConfiguredRoot() ? '已配置' : '未连接'
    log('已断开连接')
    return snapshot()
  }

  return {
    connect,
    disconnect,
    snapshot,
    detect: refreshLingshu,
    getConfig: () => ({ ...config }),
    log,
  }
}
