/**
 * 灵枢同步 · 桌面端传输层
 *
 * 三种模式（需求 1）落到同一条通道上：
 *   SSH    → 本机 ssh 隧道（加密由 SSH 提供，适合公网/跨网段）
 *   LAN    → 局域网直连 HTTP
 *   公网   → 公网 HTTPS 直连
 * 隧道与端口探测都可注入，便于测试。
 */
import { spawn } from 'node:child_process'
import net from 'node:net'

/** SSH 隧道参数（单独导出便于断言）。 */
export function buildSshArgs({ localPort, remotePort, host, port = 22, user }) {
  const target = user ? `${user}@${host}` : host
  return [
    '-N',
    '-L',
    `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
    '-p',
    String(port),
    '-o',
    'BatchMode=yes',
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
    target,
  ]
}

/** 找一个空闲本地端口。 */
export function findFreePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, host, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** 等待端口可连接；signal 取消后立即结束等待（SSH 进程提前退出时不用空等超时）。 */
export function waitForPort(
  port,
  { host = '127.0.0.1', timeoutMs = 20_000, intervalMs = 100, signal } = {},
) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null
    let socket = null
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      timer = null
      signal?.removeEventListener('abort', onAbort)
      if (socket) {
        const current = socket
        socket = null
        current.removeAllListeners()
        current.on('error', () => {})
        current.destroy()
      }
      fn(value)
    }
    const onAbort = () => finish(reject, new Error('等待端口已取消'))
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const attempt = () => {
      if (settled) return
      socket = net.connect({ port, host })
      socket.setTimeout(1000)
      let failed = false
      socket.once('connect', () => finish(resolve))
      const retry = () => {
        if (failed || settled) return
        failed = true
        socket?.destroy()
        socket = null
        if (Date.now() > deadline) finish(reject, new Error(`等待端口 ${port} 超时`))
        else timer = setTimeout(attempt, intervalMs)
      }
      socket.once('error', retry)
      socket.once('timeout', retry)
    }
    attempt()
  })
}

function formatSpawnError(error) {
  const message = error?.message ?? String(error)
  if (error?.code === 'ENOENT') return `找不到 ssh 命令，请确认已安装 OpenSSH 客户端（${message}）`
  if (error?.code) return `${message}（${error.code}）`
  return message
}

async function assertReachable(baseUrl, fetchImpl) {
  let response
  try {
    response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/health`, {
      signal: AbortSignal.timeout(5000),
    })
  } catch (error) {
    throw new Error(`无法连接 ${baseUrl}：${error.message}`)
  }
  if (!response.ok) {
    const hint =
      response.status === 401 || response.status === 404
        ? '（该地址可能是 DSH 站点根路径；插件接口需要挂载前缀，如 /lingshu-sync）'
        : ''
    throw new Error(`连接 ${baseUrl} 失败：HTTP ${response.status}${hint}`)
  }
  return response.json()
}

/**
 * @param {object} options
 * @param {'ssh'|'lan'|'public'} options.mode
 * @param {object} options.profile Web 端下发的连接参数
 * @param {number} [options.remotePort] SSH 模式下隧道对端的同步服务端口
 * @param {typeof fetch} [options.fetch]
 * @param {typeof spawn} [options.spawnImpl]
 * @param {(msg:string)=>void} [options.log]
 * @param {(info:{code:number|null,signal:string|null,message:string,error:Error})=>void} [options.onExit]
 *   SSH 隧道进程在 start 成功之后意外退出时的回调（agent 据此清理通道并重连）
 */
export async function createTransport({
  mode,
  profile = {},
  remotePort,
  fetch: fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  log = () => {},
  onExit = null,
} = {}) {
  if (mode === 'lan' || mode === 'public') {
    const baseUrl = String(profile.baseUrl ?? '').trim()
    if (!baseUrl) {
      throw new Error(mode === 'lan' ? 'Web 端未配置局域网地址' : 'Web 端未配置公网地址')
    }
    let started = false
    return {
      baseUrl: baseUrl.replace(/\/$/, ''),
      get alive() {
        return started
      },
      // 直连模式没有常驻子进程，退出回调注册为空操作（接口与 SSH 通道一致）。
      onExit() {
        return () => {}
      },
      describe: () => `${mode === 'lan' ? '局域网' : '公网'}直连 ${baseUrl}`,
      async start() {
        await assertReachable(baseUrl, fetchImpl)
        started = true
        log(`已连接 ${baseUrl}`)
      },
      async stop() {
        if (started) log('已断开')
        started = false
      },
    }
  }

  if (mode !== 'ssh') throw new Error(`未知连接模式：${mode}`)
  const host = String(profile.host ?? '').trim()
  const user = String(profile.user ?? '').trim()
  const sshPort = Number(profile.port ?? 22)
  if (!host) throw new Error('Web 端未配置 SSH 主机')
  if (!user) throw new Error('Web 端未配置 SSH 用户')
  if (!remotePort) throw new Error('缺少同步服务端口，无法建立 SSH 隧道')

  let child = null
  let localPort = null
  let stderr = ''
  let stopping = false
  let started = false
  let exitedUnexpectedly = null
  const exitListeners = new Set()
  if (typeof onExit === 'function') exitListeners.add(onExit)

  function killChild(target) {
    if (target && !target.killed && typeof target.kill === 'function') {
      try {
        target.kill('SIGTERM')
      } catch {
        /* 忽略退出时的进程已结束错误 */
      }
    }
  }

  return {
    get baseUrl() {
      return localPort && !exitedUnexpectedly ? `http://127.0.0.1:${localPort}` : ''
    },
    /** 隧道进程当前是否仍在运行（agent 用来判断已有通道是否可用）。 */
    get alive() {
      return started && Boolean(child) && !exitedUnexpectedly
    },
    /**
     * 注册「start 成功后子进程意外退出」观察者，返回取消注册函数。
     * 若注册时隧道已经退出，则异步补发一次，避免错过退出事件。
     */
    onExit(callback) {
      if (typeof callback !== 'function') return () => {}
      if (exitedUnexpectedly) {
        queueMicrotask(() => callback(exitedUnexpectedly))
        return () => {}
      }
      exitListeners.add(callback)
      return () => exitListeners.delete(callback)
    },
    describe: () => `SSH 隧道 → ${user}@${host}:${sshPort}`,
    async start() {
      if (stopping) throw new Error('SSH 隧道已关闭')
      localPort = await findFreePort()
      const args = buildSshArgs({ localPort, remotePort, host, port: sshPort, user })
      log(`建立 SSH 隧道：ssh ${args.join(' ')}`)
      stderr = ''
      let spawned
      try {
        spawned = spawnImpl('ssh', args, { stdio: ['ignore', 'ignore', 'pipe'] })
      } catch (error) {
        localPort = null
        throw new Error(`SSH 隧道建立失败：${formatSpawnError(error)}`)
      }
      child = spawned
      spawned.stderr?.on('data', (chunk) => {
        stderr += chunk.toString()
      })
      const waitAbort = new AbortController()
      let exited = null
      let spawnFailure = null
      let failureHandler = null
      const failure = new Promise((_, reject) => {
        failureHandler = (error) => {
          if (!waitAbort.signal.aborted) reject(error)
        }
      })
      failure.catch(() => {
        /* start() 结束后进程退出属于正常关闭；避免未处理的 rejection */
      })
      const fail = (error) => {
        if (waitAbort.signal.aborted) return
        spawnFailure = error
        failureHandler(error)
        waitAbort.abort()
      }
      spawned.on('error', (error) => {
        fail(new Error(`SSH 隧道进程无法启动：${formatSpawnError(error)}`))
      })
      spawned.once('exit', (code, signal) => {
        exited = { code, signal }
        if (stopping) return
        const message = `SSH 隧道进程退出（code=${code}${signal ? ` signal=${signal}` : ''}）：${stderr.trim() || '无错误输出'}`
        if (started) {
          // start 成功后的退出不再走 failure 流程：通知观察者（agent 关闭通道/同步并安排重连）。
          exitedUnexpectedly = { code, signal, message, error: new Error(message) }
          child = null
          localPort = null
          log(`SSH 隧道意外退出（code=${code}${signal ? ` signal=${signal}` : ''}）`)
          for (const listener of [...exitListeners]) {
            try {
              listener(exitedUnexpectedly)
            } catch {
              /* 单个观察者异常不影响其他监听者 */
            }
          }
          return
        }
        fail(new Error(message))
      })
      try {
        await Promise.race([
          waitForPort(localPort, { timeoutMs: 20_000, signal: waitAbort.signal }),
          failure,
        ])
        if (spawnFailure) throw spawnFailure
        if (exited) {
          throw new Error(
            `SSH 隧道进程退出（code=${exited.code}）：${stderr.trim() || '无错误输出'}`,
          )
        }
        started = true
        log(`SSH 隧道已建立 127.0.0.1:${localPort} → 127.0.0.1:${remotePort}`)
      } catch (error) {
        waitAbort.abort()
        const current = child
        child = null
        killChild(current)
        localPort = null
        let message = error?.message ?? String(error)
        if (spawnFailure) message = spawnFailure.message
        else if (!message.startsWith('SSH 隧道')) message = stderr.trim() || message
        throw new Error(`SSH 隧道建立失败：${message}`)
      }
    },
    async stop() {
      if (stopping) return
      stopping = true
      started = false
      exitListeners.clear()
      const current = child
      child = null
      killChild(current)
      localPort = null
      log('SSH 隧道已关闭')
    },
  }
}
