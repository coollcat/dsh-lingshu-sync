import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { apply } from '../index.js'
import { jsonFetch, startTestServer, tmpHome } from './helpers.js'

function setupPlugin() {
  const home = tmpHome('lingshu-index-home-')
  const dataDir = path.join(home, 'data')
  const syncRoot = path.join(home, 'sync')
  const memoryRoot = path.join(home, 'memory')
  const profileDir = path.join(home, 'profile')
  fs.mkdirSync(memoryRoot, { recursive: true })
  fs.mkdirSync(profileDir, { recursive: true })
  const state = { registered: null, disposer: null, logged: [] }
  const ctx = {
    webServer: {
      register(options) {
        state.registered = options
        return () => {
          state.disposed = true
        }
      },
    },
    effect(fn) {
      state.disposer = fn()
      return state.disposer
    },
    get() {
      return undefined
    },
    logger: {
      info: (...args) => state.logged.push(args),
      warn: (...args) => state.logged.push(args),
      error: (...args) => state.logged.push(args),
    },
  }
  apply(ctx, {
    dataDir,
    syncRoot,
    memoryRoot,
    profileDir,
    // 测试不要扫描真实家目录里的 skill。
    skillRoot: path.join(home, '.dsh', 'skills'),
    role: 'web',
  })
  return { home, state, memoryRoot }
}

function listen(handler) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: error.message }))
      } else {
        res.end()
      }
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done)),
      })
    })
  })
}

test('prefix 路由：非法 JSON 返回 400 JSON 并保持鉴权策略', async () => {
  const { state } = setupPlugin()
  const app = await listen(state.registered.handler)
  try {
    const auth = state.registered.auth
    assert.equal(auth({ url: new URL('http://x/lingshu-sync/api/pair') }), 'anonymous')
    assert.equal(auth({ url: new URL('http://x/lingshu-sync/api/health') }), 'anonymous')
    assert.equal(auth({ url: new URL('http://x/lingshu-sync/api/plugin/status') }), 'required')
    const response = await fetch(`${app.baseUrl}/lingshu-sync/api/plugin/onboarding`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{bad',
    })
    assert.equal(response.status, 400)
    assert.match(response.headers.get('content-type'), /application\/json/)
    const payload = await response.json()
    assert.equal(payload.ok, false)
    assert.match(payload.error, /合法 JSON/)
  } finally {
    await app.close()
    await state.disposer?.()
  }
})

test('prefix 路由：记忆路径越界返回 400 JSON', async () => {
  const { state } = setupPlugin()
  const app = await listen(state.registered.handler)
  try {
    const created = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    assert.equal(created.status, 201)
    const paired = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/pair`, {
      method: 'POST',
      body: JSON.stringify({
        code: created.payload.pairing.code,
        deviceName: '路由设备',
        os: { platform: 'linux' },
      }),
    })
    assert.equal(paired.status, 200)
    const traversal = await fetch(
      `${app.baseUrl}/lingshu-sync/api/memory/file?path=${encodeURIComponent('../escape.txt')}`,
      {
        headers: {
          authorization: `Bearer ${paired.payload.token}`,
          'x-device-id': paired.payload.device.id,
        },
      },
    )
    assert.equal(traversal.status, 400)
    const payload = await traversal.json()
    assert.equal(payload.ok, false)
    assert.match(payload.error, /越界/)
  } finally {
    await app.close()
    await state.disposer?.()
  }
})

test('prefix 路由：未知异常返回 500 JSON 并记录日志', async () => {
  const { state } = setupPlugin()
  try {
    const res = {
      headersSent: false,
      writableEnded: false,
      statusCode: 0,
      headers: null,
      body: '',
      writeHead(status, headers) {
        this.statusCode = status
        this.headers = headers
        this.headersSent = true
      },
      end(chunk) {
        if (chunk) this.body += chunk
        this.writableEnded = true
      },
    }
    await state.registered.handler({ url: 'http://[::1', method: 'GET', headers: {} }, res)
    assert.equal(res.statusCode, 500)
    const payload = JSON.parse(res.body)
    assert.equal(payload.ok, false)
    assert.ok(state.logged.some((args) => String(args[0]).includes('请求处理失败')))
  } finally {
    await state.disposer?.()
  }
})

test('prefix 路由：connect 透传 skipLingshu 与 serverUrl', async () => {
  const { home, state } = setupPlugin()
  const app = await listen(state.registered.handler)
  const t = await startTestServer()
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    const response = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/connect`, {
      method: 'POST',
      body: JSON.stringify({
        deviceName: '路由跳过机',
        code: created.payload.pairing.code,
        serverUrl: t.baseUrl,
        skipLingshu: true,
      }),
    })
    assert.equal(response.status, 200)
    assert.equal(response.payload.ok, true)
    assert.equal(response.payload.agent.status, '已连接')
    assert.equal(fs.existsSync(path.join(home, 'sync')), true)
    assert.equal(fs.existsSync(path.join(home, '.dsh', '.dsh-memory', 'paths.json')), false)
    const peerId = response.payload.agent.peers[0].id
    const disconnected = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/disconnect`, {
      method: 'POST',
      body: JSON.stringify({ peerId }),
    })
    assert.equal(disconnected.status, 200)
  } finally {
    await t.close()
    await app.close()
    await state.disposer?.()
  }
})

test('prefix 路由：skill 同步读取、更新与扫描', async () => {
  const { home, state } = setupPlugin()
  const skillDir = path.join(home, '.dsh', 'skills', 'demo')
  fs.mkdirSync(skillDir, { recursive: true })
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    '---\nname: demo\ndescription: demo skill\n---\n\nbody\n',
  )
  const app = await listen(state.registered.handler)
  try {
    const got = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/skill-sync`)
    assert.equal(got.status, 200)
    assert.equal(got.payload.skillSync.site, 'server')
    assert.ok(got.payload.skillSync.rows.some((row) => row.id === 'demo'))

    const put = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/skill-sync`, {
      method: 'PUT',
      body: JSON.stringify({ site: 'local', skillId: 'demo', mode: 'both' }),
    })
    assert.equal(put.status, 200)
    assert.equal(put.payload.skillSync.site, 'local')
    const row = put.payload.skillSync.rows.find((item) => item.id === 'demo')
    assert.equal(row.mode, 'both')
    assert.equal(row.effective, true)

    const scan = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/skill-sync/scan`, {
      method: 'POST',
    })
    assert.equal(scan.status, 200)
    assert.equal(scan.payload.skillSync.summary.total, 1)

    const reset = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/skill-sync/reset`, {
      method: 'POST',
    })
    assert.equal(reset.status, 200)
    const resetRow = reset.payload.skillSync.rows.find((item) => item.id === 'demo')
    assert.equal(resetRow.mode, 'both')
    assert.equal(resetRow.at, null)
  } finally {
    await app.close()
    await state.disposer?.()
  }
})

test('prefix 路由：所有者设置与清除设备备注名', async () => {
  const { state } = setupPlugin()
  const app = await listen(state.registered.handler)
  try {
    assert.equal(
      state.registered.auth({ url: new URL('http://x/lingshu-sync/api/plugin/devices/abc/alias') }),
      'required',
    )
    const created = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    const paired = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/pair`, {
      method: 'POST',
      body: JSON.stringify({ code: created.payload.pairing.code, deviceName: 'home-本机', os: { platform: 'win32' } }),
    })
    const id = paired.payload.device.id
    const saved = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/devices/${id}/alias`, {
      method: 'PUT',
      body: JSON.stringify({ alias: '家里的电脑' }),
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.payload.device.alias, '家里的电脑')
    const list = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/devices`)
    assert.equal(list.payload.devices[0].alias, '家里的电脑')
    const cleared = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/devices/${id}/alias`, {
      method: 'PUT',
      body: JSON.stringify({ alias: '' }),
    })
    assert.equal(cleared.status, 200)
    assert.equal(cleared.payload.device.alias, '')
    const missing = await jsonFetch(`${app.baseUrl}/lingshu-sync/api/plugin/devices/nope/alias`, {
      method: 'PUT',
      body: JSON.stringify({ alias: 'x' }),
    })
    assert.equal(missing.status, 404)
  } finally {
    await app.close()
    await state.disposer?.()
  }
})
