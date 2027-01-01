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
const HEARTBEAT_FAILURE_LIMIT = 3

function withBasePath(baseUrl, basePath) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '')
  const pathPart = String(basePath ?? '').replace(/\/+$/, '')
  return pathPart ? `${base}${pathPart}` : base
}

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
  heartbeatIntervalMs = HEARTBEAT_MS,
  syncIntervalMs = SYNC_INTERVAL_MS,
  initialSyncDelayMs = 200,
  retryBaseMs = 30_000,
  retryMaxMs = 300_000,
} = {}) {
  const configFile = path.join(stateDir, 'config.json')
  const logFile = path.join(stateDir, 'agent.log')
  const logs = []
  let config = readConfig()
  if (!config.peers || typeof config.peers !== 'object') config.peers = {}
  const transports = new Map()
  const syncs = new Map()
  const heartbeatFailures = new Map()
  const heartbeating = new Set()
  const resuming = new Map()
  const deviceInfo = osInfo()
  const deviceType = detectDeviceType(deviceInfo)
  let timers = []
  let initialTimer = null
  let lastError = null
  let latencyMs = null
  let busy = false
  let disposed = false
  let retryTimer = null
  let retryDelayMs = retryBaseMs
  let lingshuState = null
  // 本次连接是否改写了灵枢记忆根（运行中的灵枢需要重启 DSH 才会使用新根）。
  let restartRequired = false
  let syncChain = Promise.resolve()
  let syncRunning = false
  let resumeRun = null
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

  function aggregateStatus(configuredRoot) {
    if (peerList().some((peer) => peer.status === 'connected')) return '已连接'
    if (peerList().some((peer) => peer.status === 'error')) return '错误'
    if (lastError) return '错误'
    if (peerList().length || configuredRoot) return '已配置'
    return '未连接'
  }

  function refreshLingshu() {
    lingshuState = lingshu.detect()
    return lingshuState
  }

  function lingshuSummary(configuredRoot) {
    return {
      installed: Boolean(lingshuState?.installed),
      via: lingshuState?.via ?? null,
      stateRoot: lingshuState?.stateRoot ?? lingshu.stateRoot(),
      pathsFile: lingshuState?.pathsFile ?? lingshu.pathsFile(),
      configuredRoot: configuredRoot ?? lingshu.readConfiguredRoot(),
    }
  }

  function snapshot() {
    // paths.json 只读一次；快照会被 Web 面板每 2 秒轮询一次。
    const configuredRoot = lingshu.readConfiguredRoot()
    const status = aggregateStatus(configuredRoot)
    return {
      protocolVersion: PROTOCOL_VERSION,
      status,
      statusLabel: status,
      deviceName: config.deviceName ?? '',
      deviceType,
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
      // additive：记忆根被改写后提醒界面需要重启；保留需求里的两种命名。
      restartRequired,
      needsRestart: restartRequired,
      lingshu: lingshuSummary(configuredRoot),
      logs: logs.slice(-200),
    }
  }

  async function postJson(url, payload, headers = {}) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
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
      const response = await fetchImpl(`${baseUrl}/api/ping`, {
        signal: AbortSignal.timeout(5_000),
      })
      if (!response.ok) throw new Error(`延迟探测失败：HTTP ${response.status}`)
      await response.json().catch(() => ({}))
      values.push(clock() - started)
    }
    const value = median(values)
    return value == null ? 0 : value
  }

  /**
   * 只给核心地址（未带 pair 链接里的 path）时，判断它是独立服务（根路径 `/api`）
   * 还是挂在 DSH 下的 `/lingshu-sync/api`。用匿名 health 探测，不消耗配对码。
   */
  async function detectBasePath(origin) {
    if (!origin) return ''
    for (const candidate of ['', '/lingshu-sync']) {
      try {
        const response = await fetchImpl(`${origin}${candidate}/api/health`, {
          signal: AbortSignal.timeout(5_000),
        })
        if (!response.ok) continue
        const payload = await response.json().catch(() => null)
        if (payload?.name === 'lingshu-sync') return candidate
      } catch {
        /* 尝试下一个候选路径 */
      }
    }
    return ''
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
    heartbeatFailures.delete(peerId)
    if (transport) {
      try {
        await transport.stop()
      } catch {
        /* 关闭失败不阻塞 */
      }
    }
  }

  /**
   * 通道（SSH 隧道进程等）在连接成功后意外退出：关闭该对端的通道与同步任务、
   * 标记 error、持久化并安排退避重试，而不是让对端表面 connected 实际已死。
   */
  function handleChannelExit(peerId, channel, info) {
    if (disposed) return
    // 过期通道（已被新连接替换）或已被主动关闭的通道不再处理。
    if (transports.get(peerId) !== channel) return
    const peer = config.peers[peerId]
    const error = info instanceof Error ? info : info?.error instanceof Error ? info.error : null
    const message = error?.message ?? info?.message ?? '通道已断开'
    void (async () => {
      await closePeer(peerId)
      if (disposed) return
      if (peer) {
        peer.status = 'error'
        peer.lastError = message
        persist()
        log(`${peer.label ?? peerId}：通道已断开（${message}），准备重连`)
      }
      scheduleResumeRetry()
    })().catch(() => {})
  }

  /** 监听通道退出（如 SSH 隧道子进程退出）；不支持的通道直接跳过。 */
  function attachExitWatch(peerId, channel) {
    if (!channel || typeof channel.onExit !== 'function') return
    try {
      channel.onExit((info) => handleChannelExit(peerId, channel, info))
    } catch {
      /* 注册失败不影响连接 */
    }
  }

  async function heartbeat(peer) {
    const transport = transports.get(peer.id)
    const baseUrl = peer.baseUrl || transport?.baseUrl
    if (!baseUrl) return
    const response = await fetchImpl(`${baseUrl}/api/devices/${peer.deviceId}/heartbeat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${peer.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ latencyMs: peer.latencyMs }),
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) throw new Error(`心跳失败：HTTP ${response.status}`)
  }

  function beatAll() {
    for (const peer of peerList()) {
      const transport = transports.get(peer.id)
      if (!transport) continue
      // 上一次心跳还没结束时跳过本轮，避免慢网络下请求与失败计数堆积。
      if (heartbeating.has(peer.id)) continue
      heartbeating.add(peer.id)
      heartbeat(peer)
        .then(() => {
          // 心跳返回前通道已被关闭/替换：不要把已死的对端重新标成 connected。
          if (transports.get(peer.id) !== transport) return
          const failures = heartbeatFailures.get(peer.id) ?? 0
          heartbeatFailures.set(peer.id, 0)
          if (peer.status !== 'connected') {
            peer.status = 'connected'
            peer.lastError = null
            persist()
            log(`${peer.label ?? peer.id}：心跳恢复，已重新连接`)
          } else if (failures > 0) {
            peer.lastError = null
            persist()
            log(`${peer.label ?? peer.id}：心跳恢复`)
          }
        })
        .catch((error) => {
          if (transports.get(peer.id) !== transport) return
          const failures = (heartbeatFailures.get(peer.id) ?? 0) + 1
          heartbeatFailures.set(peer.id, failures)
          peer.lastError = error.message
          if (failures >= HEARTBEAT_FAILURE_LIMIT && peer.status !== 'error') {
            peer.status = 'error'
            persist()
            log(`${peer.label ?? peer.id}：心跳连续失败 ${failures} 次，已标记为错误`)
          } else {
            log(`${peer.label ?? peer.id}：${error.message}`)
          }
        })
        .finally(() => {
          heartbeating.delete(peer.id)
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
          if (disposed) break
          const sync = syncs.get(peer.id)
          if (!sync || peer.authError) continue
          try {
            const result = await sync.syncOnce()
            if (syncs.get(peer.id) !== sync) continue
            const wasDisconnected = peer.status !== 'connected'
            const hadFailures = (heartbeatFailures.get(peer.id) ?? 0) > 0
            const hadLastError = peer.lastError !== null && peer.lastError !== undefined
            heartbeatFailures.set(peer.id, 0)
            peer.lastError = null
            if (wasDisconnected) {
              peer.status = 'connected'
              persist()
              log(`${peer.label ?? peer.id}：同步恢复，已重新连接`)
            } else if (hadFailures || hadLastError) {
              persist()
            }
            syncStatus.set(peer.id, {
              at: now(),
              ok: true,
              pulled: result?.pulled ?? 0,
              pushed: result?.pushed ?? 0,
            })
          } catch (error) {
            if (syncs.get(peer.id) !== sync) continue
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
    if (disposed) return
    if (timers.length) return
    timers.push(setInterval(beatAll, heartbeatIntervalMs))
    timers.push(setInterval(syncAll, syncIntervalMs))
    beatAll()
    initialTimer = setTimeout(syncAll, initialSyncDelayMs)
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
      if (!refreshLingshu().installed) {
        const reason = result.needsRestart
          ? '灵枢已安装，但需要重启 DSH 后才会生效；请重启 DSH 后重试连接'
          : '灵枢安装完成但未能检测到，请查看安装日志'
        lastError = `${reason}\n\n${result.log}`
        throw new Error(reason)
      }
    } else {
      log(`已检测到灵枢（${lingshuState.via}）`)
    }

    const current = lingshu.readConfiguredRoot()
    if (current && path.resolve(current) === path.resolve(syncRoot)) {
      log(`灵枢记忆根已指向同步目录：${syncRoot}`)
      return { ok: true, root: syncRoot, previousRoot: null, skipped: true, needsRestart: false }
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
    // 只要这次真的改写了 paths.json（哪怕之前根本没有 paths.json），运行中的
    // 灵枢都还拿着旧根，必须重启 DSH 才会使用同步目录。
    return { ...configured, migration, needsRestart: true }
  }

  /**
   * 接入一个对端：配对 → 通道 → 延迟 → 灵枢检测/安装/配置 → 心跳与同步。
   * `link` 可整段粘贴核心端生成的一次性配对链接。
   */
  async function connect({ deviceName, code, serverUrl, link, label, skipLingshu = false } = {}) {
    if (busy) throw new Error('正在连接，请稍候')
    busy = true
    lastError = null
    let peer = null
    let channel = null
    let pairedInfo = null
    let pairingBase = null
    let pairingCode = null
    try {
      const nameCheck = validateDeviceName(deviceName ?? config.deviceName)
      if (!nameCheck.ok) throw new Error(nameCheck.error)
      config.deviceName = nameCheck.name

      const parsed = link ? parsePairingLink(link) : null
      if (link && !parsed) throw new Error('配对链接格式不正确')
      pairingCode = code ?? parsed?.code ?? null
      let basePath = (parsed?.basePath ?? '').replace(/\/+$/, '')
      const httpServer = parsed?.server?.startsWith('http') ? parsed.server : null
      const sshServer = parsed?.server?.startsWith('ssh://') ? parsed.server : null
      const explicitServer =
        typeof serverUrl === 'string' && serverUrl.trim() ? serverUrl.trim() : null
      if (!explicitServer && !httpServer && !sshServer) {
        throw new Error('仅粘贴配对码时还需要核心地址，或粘贴完整配对链接')
      }
      // 链接里带了服务器地址（http(s) 或 ssh）时以链接为准；请求体里的旧 serverUrl
      // 只用于「只粘贴裸配对码」的兜底，绝不能覆盖链接指向的核心。
      const target = String(httpServer ?? (sshServer ? '' : explicitServer) ?? '').replace(/\/+$/, '')

      let sshHint = null
      if (sshServer) {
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
      if (skipLingshu) {
        fs.mkdirSync(syncRoot, { recursive: true })
        log('已跳过灵枢检测与配置，仅建立连接并同步文件/插件')
      } else {
        const ensured = await ensureLingshu()
        if (ensured?.needsRestart) restartRequired = true
      }

      if (mode !== 'ssh' && !basePath) {
        basePath = await detectBasePath(target)
      }
      let apiBase = target + basePath
      let profile = {}
      if (mode === 'ssh') {
        profile = { ...(sshHint ?? {}) }
        channel = await openTransport({ mode, profile, remotePort: sshHint?.remotePort })
        if (!basePath) basePath = await detectBasePath(channel.baseUrl)
        apiBase = withBasePath(channel.baseUrl, basePath)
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

      const finalProfile = { ...(paired.profile ?? {}) }
      if (paired.mode === 'ssh') {
        if (sshHint) {
          if (sshHint.host) finalProfile.host = sshHint.host
          if (sshHint.user) finalProfile.user = sshHint.user
          if (sshHint.port) finalProfile.port = sshHint.port
          if (sshHint.remotePort) finalProfile.remotePort = sshHint.remotePort
        }
        if (basePath) finalProfile.basePath = basePath
      } else {
        finalProfile.baseUrl = apiBase
      }
      profile = finalProfile
      const remotePort =
        paired.mode === 'ssh'
          ? Number(profile.remotePort) || sshHint?.remotePort || null
          : sshHint?.remotePort ?? null
      if (!channel) {
        channel = await openTransport({ mode: paired.mode, profile, remotePort })
      }
      const effectiveBaseUrl =
        paired.mode === 'ssh' ? withBasePath(channel.baseUrl, basePath) : channel.baseUrl

      const latency = await probeLatency(effectiveBaseUrl)
      log(`通道延迟中位数 ${latency.toFixed(1)} ms`)

      peer = {
        id: paired.device.id,
        label: label || apiBase,
        deviceId: paired.device.id,
        token: paired.token,
        mode: paired.mode,
        profile,
        baseUrl: effectiveBaseUrl,
        serverPort: remotePort,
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
      const activeChannel = channel
      transports.set(peer.id, activeChannel)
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
      // 所有状态就绪后再监听通道退出，避免同步触发的退出回调早于 syncs 建立。
      attachExitWatch(peer.id, activeChannel)
      log(`已接入 ${peer.label}：心跳与记忆同步已启动`)
      return snapshot()
    } catch (error) {
      if (!lastError) lastError = error.message
      // 配对已成功、但本地还没保存对端：撤销核心端的设备登记，避免同名重试被拒绝。
      if (pairedInfo && !peer) {
        const deviceId = pairedInfo.device.id
        // 先把一次性配对码恢复成未使用（需要设备 token 认证，必须在删除设备之前调用），
        // 再撤销设备登记；这样用户可以直接用同一链接重试，而不是卡在「链接已被使用」。
        try {
          const response = await fetchImpl(
            `${pairingBase}/api/pairings/${encodeURIComponent(pairingCode)}/restore`,
            {
              method: 'POST',
              headers: {
                authorization: `Bearer ${pairedInfo.token}`,
                'content-type': 'application/json',
              },
              body: JSON.stringify({ deviceId }),
              signal: AbortSignal.timeout(10_000),
            },
          )
          if (response.ok) log('连接失败，已恢复一次性配对码，可直接重试')
          else log(`连接失败，恢复配对码失败：HTTP ${response.status}`)
        } catch (rollbackError) {
          log(`连接失败，恢复配对码失败：${rollbackError.message}`)
        }
        try {
          const response = await fetchImpl(`${pairingBase}/api/devices/${deviceId}`, {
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
  async function doResume(peerId) {
    const peer = config.peers[peerId]
    if (!peer) throw new Error('连接不存在')
    const existing = transports.get(peerId)
    if (existing) {
      const channelDead = existing.alive === false || existing.exited === true
      if (peer.status === 'connected' && !channelDead) return snapshot()
      // 旧通道还在 map 里但已不可用（隧道进程退出/心跳判错）：先彻底关闭再重建，
      // 否则 transports.has 直接返回，所谓「重连」其实什么都没做。
      await closePeer(peerId)
    }
    let channel = null
    let attached = false
    try {
      let profile = peer.profile ?? {}
      let basePath = String(profile.basePath ?? '').replace(/\/+$/, '')
      // 兼容旧版本保存的对端：profile 缺少 baseUrl 时回退到已保存的 baseUrl。
      // 旧版本还可能只把挂载前缀写进 peer.baseUrl（profile.baseUrl 仍是站点根），
      // 重连时必须把前缀恢复回来，否则会请求到 /api/health 并被 DSH 根路由以 401 拒绝。
      if (peer.mode !== 'ssh') {
        const savedBaseUrl = String(peer.baseUrl ?? '').replace(/\/+$/, '')
        const profileBaseUrl = String(profile.baseUrl ?? '').replace(/\/+$/, '')
        if (savedBaseUrl && !profileBaseUrl) {
          profile = { ...profile, baseUrl: savedBaseUrl }
        } else if (savedBaseUrl && profileBaseUrl && savedBaseUrl.startsWith(`${profileBaseUrl}/`)) {
          // 旧版本只把挂载前缀写进 peer.baseUrl：以完整地址为准，
          // 否则通道探测会打到站点根（/api/health）并被 401 拒绝。
          profile = { ...profile, baseUrl: savedBaseUrl }
          basePath = ''
        }
      }
      const remotePort = peer.serverPort ?? (Number(profile.remotePort) || null)
      channel = await openTransport({ mode: peer.mode, profile, remotePort })
      if (disposed) {
        // 插件卸载发生在建连过程中：不要留下孤儿隧道，也不要把循环重新拉起。
        try {
          await channel.stop()
        } catch {
          /* 忽略 */
        }
        channel = null
        throw new Error('插件已卸载')
      }
      const effectiveBaseUrl = withBasePath(channel.baseUrl, basePath)
      const nextSync = syncFactory({
        baseUrl: effectiveBaseUrl,
        deviceId: peer.deviceId,
        token: peer.token,
        localRoot: syncRoot,
        stateFile: path.join(stateDir, 'sync', `${peerId}.json`),
        fetch: fetchImpl,
        log,
      })
      const activeChannel = channel
      transports.set(peerId, activeChannel)
      syncs.set(peerId, nextSync)
      attached = true
      channel = null
      peer.profile = profile
      peer.baseUrl = effectiveBaseUrl
      peer.status = 'connected'
      peer.lastError = null
      peer.authError = null
      heartbeatFailures.set(peerId, 0)
      persist()
      startLoops()
      attachExitWatch(peerId, activeChannel)
      log(`已重新连接 ${peer.label ?? peerId}`)
      return snapshot()
    } catch (error) {
      if (attached) {
        await closePeer(peerId)
      } else if (channel) {
        try {
          await channel.stop()
        } catch {
          /* 忽略 */
        }
      }
      peer.status = 'error'
      peer.lastError = error.message
      persist()
      log(`重新连接 ${peer.label ?? peerId} 失败：${error.message}`)
      throw error
    }
  }

  /** 同一对端的重连只跑一次：双击重连或自动重试撞车时共用同一个 Promise。 */
  function resume(peerId) {
    const pending = resuming.get(peerId)
    if (pending) return pending
    const task = doResume(peerId).finally(() => {
      resuming.delete(peerId)
    })
    resuming.set(peerId, task)
    return task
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
    if (!peerList().some((peer) => !transports.has(peer.id))) {
      clearRetry()
      retryDelayMs = retryBaseMs
    }
    log(peerId ? `已断开 ${peerId}` : '已断开全部连接')
    return snapshot()
  }

  async function disconnectAll() {
    await disconnect()
  }

  /** 插件卸载/重载：停循环、关通道，但保留 peers 配置，下次启动可自动重连。 */
  async function shutdown() {
    disposed = true
    clearRetry()
    stopLoops()
    for (const id of [...syncs.keys()]) await closePeer(id)
    for (const id of [...transports.keys()]) await closePeer(id)
  }

  function clearRetry() {
    if (!retryTimer) return
    clearTimeout(retryTimer)
    retryTimer = null
  }

  /**
   * 重连失败后按指数退避重试：没有定时器时，一次网络抖动会让对端永久停在
   * error（同步与心跳循环也不会启动），只能靠人工 resume 或重启。
   */
  function scheduleResumeRetry() {
    if (disposed) return
    if (retryTimer) return
    if (!peerList().some((peer) => !transports.has(peer.id))) {
      retryDelayMs = retryBaseMs
      return
    }
    const delay = retryDelayMs
    retryDelayMs = Math.min(retryDelayMs * 2, retryMaxMs)
    retryTimer = setTimeout(() => {
      retryTimer = null
      void resumeAll()
    }, delay)
    retryTimer.unref?.()
  }

  /** 启动时重连已保存的对端；失败只标记错误，不删除配置。 */
  function resumeAll() {
    if (disposed) return Promise.resolve()
    if (resumeRun) return resumeRun
    resumeRun = runResumeAll().finally(() => {
      resumeRun = null
    })
    return resumeRun
  }

  async function runResumeAll() {
    let failed = false
    for (const peer of peerList()) {
      if (transports.has(peer.id)) continue
      try {
        await resume(peer.id)
        retryDelayMs = retryBaseMs
      } catch (error) {
        failed = true
        peer.status = 'error'
        peer.lastError = error.message
        persist()
        log(`自动重连 ${peer.label ?? peer.id} 失败：${error.message}`)
      }
    }
    if (failed) scheduleResumeRetry()
    else clearRetry()
  }

  /**
   * 引导用：静默安装灵枢（已安装时直接返回）。
   * 失败时返回完整命令日志，不静默。
   */
  async function installLingshu() {
    const detected = refreshLingshu()
    if (detected.installed) {
      return {
        ok: true,
        already: true,
        application: null,
        needsRestart: false,
        restartReason: null,
        log: '',
        error: null,
        state: lingshuSummary(),
      }
    }
    log('引导：本机未检测到灵枢，开始安装…')
    const result = await lingshu.install({ log })
    log(result.log)
    const after = refreshLingshu()
    let ok = Boolean(result.ok)
    let error = result.error ?? null
    if (ok && !after.installed && !result.needsRestart) {
      ok = false
      error = '灵枢安装完成但未能检测到，请查看安装日志'
    }
    if (ok) lastError = null
    else lastError = `${error ?? '灵枢安装失败'}\n\n${result.log}`
    return {
      ok,
      already: false,
      application: result.application ?? null,
      needsRestart: Boolean(result.needsRestart),
      restartReason: result.restartReason ?? null,
      log: result.log,
      error,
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
