/**
 * 灵枢同步 · 桌面端设置界面（本地 HTTP）
 * 只监听 127.0.0.1，提供状态查询、连接/断开与日志查看。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function serveStatic(res, pathname) {
  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const abs = path.resolve(HERE, file)
  if (abs !== HERE && !abs.startsWith(HERE + path.sep)) return sendJson(res, 403, { ok: false, error: '禁止访问' })
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return sendJson(res, 404, { ok: false, error: '页面不存在' })
  const body = fs.readFileSync(abs)
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[path.extname(abs)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-cache',
  })
  res.end(body)
}

export function startDesktopUi({ agent, host = '127.0.0.1', port = 7788 } = {}) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const { pathname } = url
    const method = req.method ?? 'GET'
    try {
      if (pathname === '/api/status' && method === 'GET') {
        return sendJson(res, 200, { ok: true, status: agent.snapshot() })
      }
      if (pathname === '/api/connect' && method === 'POST') {
        const body = await readJson(req)
        try {
          const status = await agent.connect(body)
          return sendJson(res, 200, { ok: true, status })
        } catch (error) {
          return sendJson(res, 400, { ok: false, error: error.message, status: agent.snapshot() })
        }
      }
      if (pathname === '/api/disconnect' && method === 'POST') {
        const status = await agent.disconnect()
        return sendJson(res, 200, { ok: true, status })
      }
      if (method === 'GET') return serveStatic(res, pathname)
      return sendJson(res, 404, { ok: false, error: '接口不存在' })
    } catch (error) {
      return sendJson(res, 500, { ok: false, error: error.message })
    }
  })

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolve({
        server,
        address: server.address(),
        close: () => new Promise((done) => server.close(done)),
      })
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}
