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

/** 等待端口可连接。 */
export function waitForPort(port, { host = '127.0.0.1', timeoutMs = 20_000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ port, host })
      socket.setTimeout(1000)
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      const retry = () => {
        socket.destroy()
        if (Date.now() > deadline) reject(new Error(`等待端口 ${port} 超时`))
        else setTimeout(attempt, intervalMs)
      }
      socket.once('error', retry)
      socket.once('timeout', retry)
    }
    attempt()
  })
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
  if (!response.ok) throw new Error(`连接 ${baseUrl} 失败：HTTP ${response.status}`)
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
 */
export async function createTransport({
  mode,
  profile = {},
  remotePort,
  fetch: fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  log = () => {},
} = {}) {
  if (mode === 'lan' || mode === 'public') {
    const baseUrl = String(profile.baseUrl ?? '').trim()
    if (!baseUrl) {
      throw new Error(mode === 'lan' ? 'Web 端未配置局域网地址' : 'Web 端未配置公网地址')
    }
    let started = false
    return {
      baseUrl: baseUrl.replace(/\/$/, ''),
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

  return {
    get baseUrl() {
      return localPort ? `http://127.0.0.1:${localPort}` : ''
    },
    describe: () => `SSH 隧道 → ${user}@${host}:${sshPort}`,
    async start() {
      localPort = await findFreePort()
      const args = buildSshArgs({ localPort, remotePort, host, port: sshPort, user })
      log(`建立 SSH 隧道：ssh ${args.join(' ')}`)
      child = spawnImpl('ssh', args, { stdio: ['ignore', 'ignore', 'pipe'] })
      child.stderr?.on('data', (chunk) => {
        stderr += chunk.toString()
      })
      let exited = null
      child.once('exit', (code, signal) => {
        exited = { code, signal }
      })
      try {
        await waitForPort(localPort, { timeoutMs: 20_000 })
      } catch (error) {
        child.kill('SIGTERM')
        throw new Error(`SSH 隧道建立失败：${stderr.trim() || error.message}`)
      }
      if (exited) {
        throw new Error(`SSH 隧道进程退出（code=${exited.code}）：${stderr.trim()}`)
      }
      log(`SSH 隧道已建立 127.0.0.1:${localPort} → 127.0.0.1:${remotePort}`)
    },
    async stop() {
      if (child && !child.killed) child.kill('SIGTERM')
      child = null
      log('SSH 隧道已关闭')
    },
  }
}
