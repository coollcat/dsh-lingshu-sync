/**
 * 灵枢同步 · 节点代理（多对端）
 *
 * 每个 DSH 实例都同时是「核心」与「接入端」：
 *   - 核心：注册表 + 记忆目录接口 + 配对链接（server/index 侧）
 *   - 接入：本模块，可按链接接入任意数量的其他节点
 *
 * 拓扑由此自然形成：
 *   中心化  一台核心，其余设备都接入它
 *   去中心化 设备两两互相接入（每台既生成链接也使用对方的链接），形成网状
 *
 * 状态语义：
 *   未连接  没有已连接的对端，且灵枢未配置
 *   已配置  灵枢已安装并写好记忆根，但没有在线对端
 *   已连接  至少一个对端在线
 *   错误    最近一次操作失败；lastError 带完整日志，绝不静默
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
import { mergeMemoryRoot } from './memory-files.js'
import { createMemorySync } from './sync.js'
import { createTransport } from './transport.js'

const SYNC_INTERVAL_MS = 5000

function osInfo() {
  const platform = os.platform()
  return {
    platform,
    release: os.release(),
    arch: os.arch(),
    androidHint:
      platform === 'linux' &&
      (fs.existsSync('/system/build.prop') || Boolean(process.env.ANDROID_ROOT)),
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
  if (!config.peers || typeof config.peers !== 'object') config.peers = {}
  const transports = new Map()
  const syncs = new Map()
  let timers = []
  let initialTimer = null
  let lastError = null
  let latencyMs = null
  let busy = false
  let lingshuState = null
  let syncChain = Promise.resolve()
  let syncRunning = false
  const syncStatus = new Map()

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

  function peerList() {
    return Object.values(config.peers)
  }

  function aggregateStatus() {
    if (peerList().some((peer) => peer.status === 'connected')) return '已连接'
    if (lastError) return '错误'
    if (peerList().length || lingshu.readConfiguredRoot()) return '已配置'
    return '未连接'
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
    const status = aggregateStatus()
    return {
      protocolVersion: PROTOCOL_VERSION,
      status,
      statusLabel: status,
      deviceName: config.deviceName ?? '',
      deviceType: detectDeviceType(osInfo()),
      peers: peerList().map((peer) => ({
        id: peer.id,
        label: peer.label ?? peer.baseUrl ?? '',
        baseUrl: peer.baseUrl ?? '',
        mode: peer.mode ?? null,
        modeLabel: peer.mode ? MODE_LABELS[peer.mode] : null,
        latencyMs: peer.latencyMs ?? null,
        status: peer.status ?? 'idle',
        statusLabel:
          peer.status === 'connected' ? '已连接' : peer.status === 'error' ? '错误' : '未连接',
        connectedAt: peer.connectedAt ?? null,
        lastError: peer.lastError ?? null,
        authError: peer.authError ?? null,
        lastSync: syncStatus.get(peer.id) ?? null,
      })),
      peerCount: peerList().length,
      syncing: syncRunning,
      latencyMs: latencyMs == null ? null : Math.round(latencyMs * 10) / 10,
      mode: peerList()[0]?.mode ?? null,
      modeLabel: peerList()[0]?.mode ? MODE_LABELS[peerList()[0].mode] : null,
      syncRoot,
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

  async function openTransport({ mode, profile = {}, remotePort }) {
    const channel = await transportFactory({ mode, profile, remotePort, fetch: fetchImpl, log })
    await channel.start()
    return channel
  }

  function stopLoops() {
    for (const timer of timers) clearInterval(timer)
    timers = []
    if (initialTimer) clearTimeout(initialTimer)
    initialTimer = null
  }

  async function closePeer(peerId) {
    const transport = transports.get(peerId)
    transports.delete(peerId)
    syncs.delete(peerId)
    syncStatus.delete(peerId)
    if (transport) {
      try {
        await transport.stop()
      } catch {
        /* 关闭失败不阻塞 */
      }
    }
  }

  async function heartbeat(peer) {
    const transport = transports.get(peer.id)
    if (!transport?.baseUrl) return
    const response = await fetchImpl(`${transport.baseUrl}/api/devices/${peer.deviceId}/heartbeat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${peer.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ latencyMs: peer.latencyMs }),
    })
    if (!response.ok) throw new Error(`心跳失败：HTTP ${response.status}`)
  }

  function beatAll() {
    for (const peer of peerList()) {
      if (peer.status !== 'connected') continue
      heartbeat(peer).catch((error) => {
        peer.lastError = error.message
        log(`${peer.label ?? peer.id}：${error.message}`)
      })
    }
  }

  /** 串行同步所有对端，避免多个对端同时改写本机记忆目录。 */
  function syncAll() {
    // 上一轮还没跑完就跳过这一轮：首次全量同步很慢，不能让 5 秒定时器堆出一串任务。
    if (syncRunning) return
    syncRunning = true
    syncChain = syncChain
      .then(async () => {
        for (const peer of peerList()) {
          const sync = syncs.get(peer.id)
          if (!sync || peer.authError) continue
          try {
            const result = await sync.syncOnce()
            peer.lastError = null
            syncStatus.set(peer.id, {
              at: now(),
              ok: true,
              pulled: result?.pulled ?? 0,
              pushed: result?.pushed ?? 0,
            })
          } catch (error) {
            peer.lastError = error.message
            syncStatus.set(peer.id, { at: now(), ok: false, error: error.message })
            if ((error.status === 401 || error.status === 403) && !peer.authError) {
              peer.authError = error.message
              persist()
              log(`${peer.label ?? peer.id} 设备凭证已失效，已暂停同步；请重新配对`)
            }
            log(`${peer.label ?? peer.id} 同步失败：${error.message}`)
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        syncRunning = false
      })
  }

  function startLoops() {
    if (timers.length) return
    timers.push(setInterval(beatAll, HEARTBEAT_MS))
    timers.push(setInterval(syncAll, SYNC_INTERVAL_MS))
    beatAll()
    initialTimer = setTimeout(syncAll, 200)
  }

  /** 确保灵枢已安装且记忆根指向同步目录（只在需要时改写，写前备份）。 */
  async function ensureLingshu() {
    if (!refreshLingshu().installed) {
      log('本机未检测到灵枢，开始静默安装…')
      const result = await lingshu.install({ log })
      log(result.log)
      if (!result.ok) {
        lastError = `${result.error}\n\n${result.log}`
        throw new Error(result.error)
      }
      refreshLingshu()
    } else {
      log(`已检测到灵枢（${lingshuState.via}）`)
    }

    const current = lingshu.readConfiguredRoot()
    if (current && path.resolve(current) === path.resolve(syncRoot)) {
      log(`灵枢记忆根已指向同步目录：${syncRoot}`)
      return { ok: true, root: syncRoot, previousRoot: null, skipped: true }
    }
    fs.mkdirSync(syncRoot, { recursive: true })
    // 改根前先把旧根的记忆文档合并过来（只补缺失文件，不覆盖新根），
    // 否则首次同步会把旧记忆丢在原处、用户看起来像「记忆没了」。
    let migration = null
    if (current) {
      try {
        migration = mergeMemoryRoot(current, syncRoot)
        log(
          `旧记忆根 ${current} 已合并到 ${syncRoot}：复制 ${migration.copied} 个文件、` +
            `跳过 ${migration.skipped} 个已存在文件`,
        )
      } catch (error) {
        log(`旧记忆根合并失败（继续配置新根）：${error.message}`)
      }
    }
    const configured = lingshu.configure({ root: syncRoot })
    if (!configured.ok) {
      lastError = configured.error
      throw new Error(configured.error)
    }
    log(
      `灵枢记忆根已配置：${configured.root}` +
        (configured.previousRoot
          ? `（原记忆根 ${configured.previousRoot}，paths.json 已备份到 ${configured.backup}）`
          : '') +
        '；运行中的灵枢需要重启后才会使用新根',
    )
    return { ...configured, migration, needsRestart: Boolean(current) }
  }

  /**
   * 接入一个对端：配对 → 通道 → 延迟 → 灵枢检测/安装/配置 → 心跳与同步。
   * `link` 可整段粘贴核心端生成的一次性配对链接。
   */
  async function connect({ deviceName, code, serverUrl, link, label } = {}) {
    if (busy) throw new Error('正在连接，请稍候')
    busy = true
    lastError = null
    let peer = null
    let channel = null
    let pairedInfo = null
    let pairingBase = null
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
          'http://127.0.0.1:7787',
      ).replace(/\/$/, '')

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
      let mode = parsed?.mode ?? 'lan'
      if (sshHint) mode = 'ssh'

      if (!pairingCode) {
        throw new Error('请提供配对链接或配对码')
      }

      // 先确保本机灵枢就绪，再消费一次性配对码：安装/配置失败时配对码还没用掉，
      // 用户可以修好后直接重试，不会卡在「设备已登记、同名不能再配对」。
      await ensureLingshu()

      let apiBase = target + basePath
      let profile = {}
      if (mode === 'ssh') {
        profile = { ...(sshHint ?? {}) }
        channel = await openTransport({ mode, profile, remotePort: sshHint?.remotePort })
        apiBase = channel.baseUrl + basePath
      }
      log(`正在配对（${apiBase}）…`)
      const paired = await postJson(`${apiBase}/api/pair`, {
        code: pairingCode,
        deviceName: nameCheck.name,
        os: osInfo(),
      })
      pairedInfo = paired
      pairingBase = apiBase
      log(`配对成功：设备「${paired.device.name}」（${paired.device.type}），模式 ${MODE_LABELS[paired.mode]}`)

      profile = { ...(paired.profile ?? {}) }
      if (paired.mode === 'ssh' && sshHint) Object.assign(profile, sshHint)
      if (!channel) {
        const finalProfile = { ...profile }
        if (paired.mode !== 'ssh') finalProfile.baseUrl = apiBase
        channel = await openTransport({ mode: paired.mode, profile: finalProfile, remotePort: sshHint?.remotePort })
      }

      const latency = await probeLatency(channel.baseUrl)
      log(`通道延迟中位数 ${latency.toFixed(1)} ms`)

      peer = {
        id: paired.device.id,
        label: label || apiBase,
        deviceId: paired.device.id,
        token: paired.token,
        mode: paired.mode,
        profile,
        baseUrl: channel.baseUrl,
        serverPort: sshHint?.remotePort ?? null,
        latencyMs: Math.round(latency * 10) / 10,
        connectedAt: now(),
        status: 'connected',
        lastError: null,
      }
      // 同一核心重复接入时替换旧记录
      for (const existing of peerList()) {
        if (existing.baseUrl === peer.baseUrl || existing.deviceId === peer.deviceId) {
          await closePeer(existing.id)
          delete config.peers[existing.id]
        }
      }
      config.peers[peer.id] = peer
      transports.set(peer.id, channel)
      channel = null
      syncs.set(
        peer.id,
        syncFactory({
          baseUrl: peer.baseUrl,
          deviceId: peer.deviceId,
          token: peer.token,
          localRoot: syncRoot,
          stateFile: path.join(stateDir, 'sync', `${peer.id}.json`),
          fetch: fetchImpl,
          log,
        }),
      )
      latencyMs = latency
      persist()
      startLoops()
      log(`已接入 ${peer.label}：心跳与记忆同步已启动`)
      return snapshot()
    } catch (error) {
      if (!lastError) lastError = error.message
      // 配对已成功、但本地还没保存对端：撤销核心端的设备登记，避免同名重试被拒绝。
      if (pairedInfo && !peer) {
        try {
          const response = await fetchImpl(`${pairingBase}/api/devices/${pairedInfo.device.id}`, {
            method: 'DELETE',
            headers: { authorization: `Bearer ${pairedInfo.token}` },
          })
          if (response.ok) log('连接失败，已撤销核心端的设备登记')
          else log(`连接失败，撤销设备登记失败：HTTP ${response.status}`)
        } catch (rollbackError) {
          log(`连接失败，撤销设备登记失败：${rollbackError.message}`)
        }
      }
      if (peer && config.peers[peer.id]) {
        config.peers[peer.id].status = 'error'
        config.peers[peer.id].lastError = error.message
      }
      log(`接入失败：${error.message}`)
      if (channel) {
        try {
          await channel.stop()
        } catch {
          /* 忽略 */
        }
      }
      throw error
    } finally {
      busy = false
    }
  }

  /** 重新连接一个已保存但当前未在线的对端（无需配对码）。 */
  async function resume(peerId) {
    const peer = config.peers[peerId]
    if (!peer) throw new Error('连接不存在')
    if (transports.has(peerId)) return snapshot()
    const channel = await openTransport({
      mode: peer.mode,
      profile: peer.profile ?? {},
      remotePort: peer.serverPort,
    })
    transports.set(peerId, channel)
    syncs.set(
      peerId,
      syncFactory({
        baseUrl: channel.baseUrl,
        deviceId: peer.deviceId,
        token: peer.token,
        localRoot: syncRoot,
        stateFile: path.join(stateDir, 'sync', `${peerId}.json`),
        fetch: fetchImpl,
        log,
      }),
    )
    peer.baseUrl = channel.baseUrl
    peer.status = 'connected'
    peer.lastError = null
    peer.authError = null
    persist()
    startLoops()
    log(`已重新连接 ${peer.label ?? peerId}`)
    return snapshot()
  }

  /** 断开指定对端；不传 peerId 时断开全部。 */
  async function disconnect(peerId) {
    const targets = peerId ? [peerId] : peerList().map((peer) => peer.id)
    for (const id of targets) {
      await closePeer(id)
      delete config.peers[id]
    }
    persist()
    if (!peerList().length) stopLoops()
    log(peerId ? `已断开 ${peerId}` : '已断开全部连接')
    return snapshot()
  }

  async function disconnectAll() {
    await disconnect()
  }

  /** 插件卸载/重载：停循环、关通道，但保留 peers 配置，下次启动可自动重连。 */
  async function shutdown() {
    stopLoops()
    for (const id of [...syncs.keys()]) await closePeer(id)
    for (const id of [...transports.keys()]) await closePeer(id)
  }

  /** 启动时重连已保存的对端；失败只标记错误，不删除配置。 */
  async function resumeAll() {
    for (const peer of peerList()) {
      if (transports.has(peer.id)) continue
      try {
        await resume(peer.id)
      } catch (error) {
        peer.status = 'error'
        peer.lastError = error.message
        persist()
        log(`自动重连 ${peer.label ?? peer.id} 失败：${error.message}`)
      }
    }
  }

  /**
   * 引导用：静默安装灵枢（已安装时直接返回）。
   * 失败时返回完整命令日志，不静默。
   */
  async function installLingshu() {
    const detected = refreshLingshu()
    if (detected.installed) {
      return { ok: true, already: true, log: '', error: null, state: lingshuSummary() }
    }
    log('引导：本机未检测到灵枢，开始安装…')
    const result = await lingshu.install({ log })
    log(result.log)
    refreshLingshu()
    if (!result.ok) lastError = `${result.error}\n\n${result.log}`
    return {
      ok: result.ok,
      already: false,
      log: result.log,
      error: result.error ?? null,
      state: lingshuSummary(),
    }
  }

  return {
    connect,
    resume,
    resumeAll,
    shutdown,
    disconnect,
    disconnectAll,
    installLingshu,
    snapshot,
    detect: refreshLingshu,
    getConfig: () => JSON.parse(JSON.stringify(config)),
    log,
  }
}
