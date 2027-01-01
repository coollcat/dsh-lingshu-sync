/**
 * 灵枢同步 · HTTP 层
 *
 * 拆成两块，便于 DSH 插件复用同一套 API：
 *   createApiRouter  纯 API（配对/设备/SSE/记忆同步），挂在任意 HTTP 载体上
 *   createSyncServer 独立运行时的完整服务（API + Web 静态页）
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MODES, PROTOCOL_VERSION, buildPairingLink } from '../lib/protocol.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB_DIR = path.join(HERE, 'web')
const MAX_JSON_BODY = 256 * 1024
const MAX_FILE_BODY = 32 * 1024 * 1024

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let tooLarge = false
    req.on('data', (chunk) => {
      if (tooLarge) return
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        chunks.length = 0
        reject(new HttpError(413, '请求体过大'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks))
    })
    req.on('error', (error) => {
      if (!tooLarge) reject(error)
    })
  })
}

export async function readJson(req) {
  const raw = await readBody(req, MAX_JSON_BODY)
  if (!raw.length) return {}
  let value
  try {
    value = JSON.parse(raw.toString('utf8'))
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, '请求体必须是 JSON 对象')
  }
  return value
}

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

/** 简易滑动窗口限流（按 IP + 路由组）。 */
export function createRateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  const hits = new Map()
  let lastSweep = 0
  return function allow(key) {
    const timestamp = Date.now()
    // 定期清掉整窗没有请求的 key，否则轮换 IP 会让 Map 无限增长。
    if (timestamp - lastSweep >= windowMs) {
      lastSweep = timestamp
      for (const [entryKey, list] of hits) {
        const fresh = list.filter((t) => timestamp - t < windowMs)
        if (fresh.length) hits.set(entryKey, fresh)
        else hits.delete(entryKey)
      }
    }
    const list = (hits.get(key) ?? []).filter((t) => timestamp - t < windowMs)
    if (list.length >= max) {
      hits.set(key, list)
      return false
    }
    list.push(timestamp)
    hits.set(key, list)
    return true
  }
}

export function bearerToken(req) {
  const header = req.headers.authorization ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match ? match[1].trim() : ''
}

function clientIp(req) {
  const remote = req.socket.remoteAddress ?? 'unknown'
  // 只在直连方是本机反代（nginx）时采信 X-Forwarded-For，避免外部伪造绕过限流。
  const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
  if (loopback) {
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')[0]
      .trim()
    if (forwarded) return forwarded
  }
  return remote
}

/** 请求方看到的本服务地址（反向代理头优先）。 */
export function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim()
  return `${proto || (req.socket.encrypted ? 'https' : 'http')}://${host || req.headers.host || '127.0.0.1'}`
}

/** 按连接模式把配对码拼成一次性配对链接。 */
export function pairingLink(record, origin, mountPath = '') {
  const profile = record.profile ?? {}
  if (record.mode === 'ssh') {
    const url = new URL(origin)
    const host = profile.host || url.hostname
    const port = Number(profile.port) || 22
    const user = profile.user || ''
    const remotePort =
      Number(profile.remotePort) || Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
    return buildPairingLink({
      code: record.code,
      mode: record.mode,
      server: `ssh://${user ? `${user}@` : ''}${host}:${port}`,
      remotePort,
      basePath: mountPath,
    })
  }
  return buildPairingLink({
    code: record.code,
    mode: record.mode,
    server: profile.baseUrl || origin,
    basePath: mountPath,
  })
}

/**
 * 纯 API 路由：挂在独立 HTTP 服务或 DSH 的 webServer 前缀路由上。
 * @returns {{handle:(req:import('node:http').IncomingMessage,res:import('node:http').ServerResponse,url:URL)=>Promise<boolean>, broadcastDevices:()=>void, startTicker:()=>void, close:()=>void}}
 */
export function createApiRouter({ registry, memory = null, mountPath = '' } = {}) {
  if (!registry) throw new Error('registry 必填')
  const sseClients = new Map()
  const pairLimiter = createRateLimiter({ max: 30 })
  const codeLimiter = createRateLimiter({ max: 120 })
  let lastFingerprint = ''
  let ticker = null

  function broadcastDevices() {
    const payload = JSON.stringify({
      devices: registry.listDevices(),
      serverTime: Date.now(),
      protocolVersion: PROTOCOL_VERSION,
    })
    for (const [res, cleanup] of [...sseClients.entries()]) {
      try {
        res.write(`event: devices\ndata: ${payload}\n\n`)
      } catch {
        cleanup()
        res.destroy?.()
      }
    }
  }

  function handleSse(req, res) {
    let closed = false
    let keepAlive = null
    const cleanup = () => {
      if (closed) return
      closed = true
      if (keepAlive) clearInterval(keepAlive)
      keepAlive = null
      sseClients.delete(res)
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 3000\n\n')
    res.write(
      `event: devices\ndata: ${JSON.stringify({ devices: registry.listDevices(), serverTime: Date.now() })}\n\n`,
    )
    sseClients.set(res, cleanup)
    keepAlive = setInterval(() => {
      if (closed) return
      try {
        res.write(': keep-alive\n\n')
      } catch {
        cleanup()
      }
    }, 15_000)
    keepAlive.unref?.()
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
  }

  function authDevice(req) {
    const token = bearerToken(req)
    const deviceId = req.headers['x-device-id']
    if (!deviceId) return null
    return registry.authenticate(String(deviceId), token)
  }

  async function handle(req, res, url) {
    const { pathname } = url
    const method = req.method ?? 'GET'

    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        name: 'lingshu-sync',
        protocolVersion: PROTOCOL_VERSION,
        modes: MODES,
        serverTime: Date.now(),
      })
      return true
    }

    if (pathname === '/api/ping') {
      sendJson(res, 200, { ok: true, serverTime: Date.now() })
      return true
    }

    if (pathname === '/api/events' && method === 'GET') {
      handleSse(req, res)
      return true
    }

    if (pathname === '/api/devices' && method === 'GET') {
      sendJson(res, 200, { ok: true, devices: registry.listDevices(), serverTime: Date.now() })
      return true
    }

    if (pathname === '/api/pairing' && method === 'POST') {
      if (!codeLimiter(`code:${clientIp(req)}`)) {
        sendJson(res, 429, { ok: false, error: '请求过于频繁，请稍后再试' })
        return true
      }
      const body = await readJson(req)
      const result = registry.createCode(body.mode, body.profile)
      if (!result.ok) {
        sendJson(res, result.status ?? 400, { ok: false, error: result.error })
        return true
      }
      broadcastDevices()
      const origin = requestOrigin(req)
      sendJson(res, 201, {
        ok: true,
        pairing: { ...result.record, link: pairingLink(result.record, origin, mountPath), origin },
      })
      return true
    }

    const pairingMatch = /^\/api\/pairing\/([^/]+)$/.exec(pathname)
    if (pairingMatch && method === 'GET') {
      const result = registry.getCode(decodeURIComponent(pairingMatch[1]))
      if (!result.ok) {
        sendJson(res, result.status ?? 400, { ok: false, error: result.error, pairing: result.code })
        return true
      }
      sendJson(res, 200, {
        ok: true,
        pairing: {
          ...result.code,
          link: pairingLink(result.code, requestOrigin(req), mountPath),
        },
      })
      return true
    }

    if (pathname === '/api/profiles' && method === 'GET') {
      sendJson(res, 200, { ok: true, profiles: registry.getProfiles() })
      return true
    }

    if (pathname === '/api/info' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        origin: requestOrigin(req),
        profiles: registry.getProfiles(),
        protocolVersion: PROTOCOL_VERSION,
      })
      return true
    }

    const profileMatch = /^\/api\/profiles\/([a-z]+)$/.exec(pathname)
    if (profileMatch && method === 'PUT') {
      const body = await readJson(req)
      const result = registry.setProfile(profileMatch[1], body)
      if (!result.ok) {
        sendJson(res, result.status ?? 400, { ok: false, error: result.error })
        return true
      }
      sendJson(res, 200, { ok: true, profiles: result.profiles })
      return true
    }

    if (pathname === '/api/pair' && method === 'POST') {
      if (!pairLimiter(`pair:${clientIp(req)}`)) {
        sendJson(res, 429, { ok: false, error: '配对尝试过于频繁，请稍后再试' })
        return true
      }
      const body = await readJson(req)
      const result = registry.pair({ code: body.code, deviceName: body.deviceName, os: body.os ?? {} })
      if (!result.ok) {
        sendJson(res, result.status ?? 400, { ok: false, error: result.error })
        return true
      }
      broadcastDevices()
      sendJson(res, 200, result)
      return true
    }

    // 配对成功后若接入端建通道/测延迟失败，允许用设备自身 token 把一次性码恢复，
    // 让同一链接可以重试；设备匹配与过期/吊销校验由 registry 负责。
    const restoreMatch = /^\/api\/pairings\/([^/]+)\/restore$/.exec(pathname)
    if (restoreMatch && method === 'POST') {
      const body = await readJson(req)
      const deviceId = typeof body?.deviceId === 'string' ? body.deviceId : ''
      const device = registry.authenticate(deviceId, bearerToken(req))
      if (!device) {
        sendJson(res, 401, { ok: false, error: '设备凭证无效' })
        return true
      }
      const result = registry.restorePairing({ code: decodeURIComponent(restoreMatch[1]), deviceId })
      if (!result.ok) {
        sendJson(res, result.status ?? 400, { ok: false, error: result.error })
        return true
      }
      sendJson(res, 200, { ok: true, restored: result.restored, pairing: result.code })
      return true
    }

    const heartbeatMatch = /^\/api\/devices\/([^/]+)\/heartbeat$/.exec(pathname)
    if (heartbeatMatch && method === 'POST') {
      const body = await readJson(req)
      const result = registry.heartbeat(decodeURIComponent(heartbeatMatch[1]), bearerToken(req), {
        latencyMs: body.latencyMs,
      })
      if (!result.ok) {
        sendJson(res, result.status ?? 401, { ok: false, error: result.error })
        return true
      }
      broadcastDevices()
      sendJson(res, 200, result)
      return true
    }

    const deviceMatch = /^\/api\/devices\/([^/]+)$/.exec(pathname)
    if (deviceMatch && method === 'DELETE') {
      const result = registry.revokeDevice(decodeURIComponent(deviceMatch[1]), bearerToken(req))
      if (!result.ok) {
        sendJson(res, result.status ?? 401, { ok: false, error: result.error })
        return true
      }
      broadcastDevices()
      sendJson(res, 200, { ok: true })
      return true
    }

    // ── 记忆同步（需要设备凭证）────────────────────────────
    if (pathname.startsWith('/api/memory/')) {
      if (!memory) {
        sendJson(res, 503, { ok: false, error: '服务端未配置记忆目录' })
        return true
      }
      const device = authDevice(req)
      if (!device) {
        sendJson(res, 401, { ok: false, error: '设备凭证无效' })
        return true
      }

      if (pathname === '/api/memory/manifest' && method === 'GET') {
        sendJson(res, 200, { ok: true, ...memory.manifest(), serverTime: Date.now() })
        return true
      }

      if (pathname === '/api/memory/lease' && method === 'POST') {
        const body = await readJson(req)
        const action = body.action
        let result
        if (action === 'acquire') result = memory.acquireLease(device.id)
        else if (action === 'renew') result = memory.renewLease(device.id)
        else if (action === 'release') result = memory.releaseLease(device.id)
        else {
          sendJson(res, 400, { ok: false, error: '未知租约动作' })
          return true
        }
        sendJson(res, result.ok ? 200 : result.status ?? 409, result)
        return true
      }

      if (pathname === '/api/memory/file') {
        const relative = url.searchParams.get('path') ?? ''
        if (method === 'GET') {
          const result = memory.readFile(relative)
          if (!result.ok) {
            sendJson(res, result.status ?? 404, { ok: false, error: result.error })
            return true
          }
          res.writeHead(200, {
            'content-type': 'application/octet-stream',
            'content-length': result.content.length,
            'x-content-type-options': 'nosniff',
          })
          res.end(result.content)
          return true
        }
        if (method === 'PUT') {
          const content = await readBody(req, MAX_FILE_BODY)
          const mtimeMs = Number(url.searchParams.get('mtime')) || undefined
          const result = memory.writeFile(relative, content, { deviceId: device.id, mtimeMs })
          if (!result.ok) {
            sendJson(res, result.status ?? 409, { ok: false, error: result.error })
            return true
          }
          sendJson(res, 200, { ok: true, entry: result.entry })
          return true
        }
        if (method === 'DELETE') {
          const result = memory.removeFile(relative, { deviceId: device.id })
          if (!result.ok) {
            sendJson(res, result.status ?? 409, { ok: false, error: result.error })
            return true
          }
          sendJson(res, 200, { ok: true })
          return true
        }
      }
      sendJson(res, 404, { ok: false, error: '接口不存在' })
      return true
    }

    return false
  }

  function startTicker(intervalMs = 5000) {
    if (ticker) clearInterval(ticker)
    ticker = setInterval(() => {
      const fingerprint = registry.statusFingerprint()
      if (fingerprint !== lastFingerprint) {
        lastFingerprint = fingerprint
        broadcastDevices()
      }
    }, intervalMs)
    ticker.unref?.()
  }

  function close() {
    if (ticker) clearInterval(ticker)
    ticker = null
    for (const [res, cleanup] of [...sseClients.entries()]) {
      cleanup()
      try {
        res.end()
      } catch {
        /* 忽略已关闭连接 */
      }
    }
    sseClients.clear()
  }

  return { handle, broadcastDevices, startTicker, close }
}

function serveStatic(req, res, pathname, webDir) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const abs = path.resolve(webDir, relative)
  if (abs !== webDir && !abs.startsWith(webDir + path.sep)) {
    return sendJson(res, 403, { ok: false, error: '禁止访问' })
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return sendJson(res, 404, { ok: false, error: '页面不存在' })
  }
  const body = fs.readFileSync(abs)
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[path.extname(abs)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

/**
 * 独立运行时：API + Web 静态页。
 * @param {object} options
 * @param {ReturnType<import('../lib/registry.js').createRegistry>} options.registry
 * @param {ReturnType<import('../lib/memory.js').createMemoryService>|null} [options.memory]
 * @param {string} [options.webDir]
 */
export function createSyncServer({ registry, memory = null, webDir = WEB_DIR } = {}) {
  if (!registry) throw new Error('registry 必填')
  const router = createApiRouter({ registry, memory })

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    router
      .handle(req, res, url)
      .then((handled) => {
        if (handled) return
        if ((req.method ?? 'GET') === 'GET') return serveStatic(req, res, url.pathname, webDir)
        return sendJson(res, 404, { ok: false, error: '接口不存在' })
      })
      .catch((error) => {
        const status =
          error instanceof HttpError
            ? error.status
            : Number.isInteger(error.status)
              ? error.status
              : 500
        if (status === 500) console.error('[lingshu-sync]', error)
        if (!res.headersSent) sendJson(res, status, { ok: false, error: error.message || '服务内部错误' })
        else res.end()
      })
  })

  function listen({ host = '127.0.0.1', port = 0 } = {}) {
    return new Promise((resolve) => {
      server.listen(port, host, () => {
        router.startTicker()
        resolve(server.address())
      })
    })
  }

  function close() {
    router.close()
    return new Promise((resolve) => server.close(resolve))
  }

  return { server, listen, close, router, registry, memory }
}
