import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { apply, resolveRuntimeInfo } from '../index.js'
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

test('profile 识别：profileContext 的 desktop 优先于环境变量并得到 local site', () => {
  const home = tmpHome('lingshu-profile-home-')
  const dshHome = path.join(home, '.dsh')
  const profileDir = path.join(dshHome, 'profiles', 'desktop')
  const info = resolveRuntimeInfo({
    config: {},
    ctx: {
      get: (name) =>
        name === 'profileContext'
          ? {
              name: 'desktop',
              dir: profileDir,
              home: dshHome,
              startedBundles: ['@deepseek-ai/dsh-desktop-host'],
            }
          : undefined,
    },
    env: { DSH_PROFILE: 'web' },
    argv: ['node', 'server.js'],
    versions: {},
    home,
  })
  assert.equal(info.role, 'desktop')
  assert.equal(info.roleSource, 'profileContext')
  assert.equal(info.profileName, 'desktop')
  assert.equal(info.profileDir, path.resolve(profileDir))
  assert.equal(info.site, 'local')
})

test('profile 识别：profileContext 的 web 优先于环境变量并得到 server site', () => {
  const home = tmpHome('lingshu-profile-home-')
  const dshHome = path.join(home, '.dsh')
  const profileDir = path.join(dshHome, 'profiles', 'web')
  const info = resolveRuntimeInfo({
    config: {},
    ctx: {
      get: (name) =>
        name === 'profileContext'
          ? { name: 'web', dir: profileDir, home: dshHome, startedBundles: ['@deepseek-ai/dsh-web-app'] }
          : undefined,
    },
    env: { DSH_PROFILE: 'desktop' },
    argv: ['node', 'server.js'],
    versions: { electron: '37.0.0' },
    home,
  })
  assert.equal(info.role, 'web')
  assert.equal(info.roleSource, 'profileContext')
  assert.equal(info.profileName, 'web')
  assert.equal(info.profileDir, path.resolve(profileDir))
  assert.equal(info.site, 'server')
})

test('profile 识别：无 profileContext/env 时 Electron 后备判定 desktop', () => {
  const home = tmpHome('lingshu-profile-home-')
  const info = resolveRuntimeInfo({
    config: {},
    ctx: undefined,
    env: {},
    argv: ['electron', 'app.asar'],
    versions: { electron: '37.0.0' },
    home,
  })
  assert.equal(info.role, 'desktop')
  assert.equal(info.roleSource, 'electron')
  assert.equal(info.profileName, 'desktop')
  assert.equal(info.profileDir, path.resolve(path.join(home, '.dsh', 'profiles', 'desktop')))
  assert.equal(info.site, 'local')
})

test('profile 识别：argv 中的 dsh-desktop-host 线索也作为 Electron 后备', () => {
  const home = tmpHome('lingshu-profile-home-')
  const info = resolveRuntimeInfo({
    config: {},
    ctx: undefined,
    env: {},
    argv: ['electron', path.join('D:', 'app.asar', 'dsh-desktop-host', 'lib', 'index.js')],
    versions: {},
    home,
  })
  assert.equal(info.role, 'desktop')
  assert.equal(info.roleSource, 'electron')
  assert.equal(info.site, 'local')
})

test('profile 识别：显式 role 最高优先，且 site 跟随解析后的 role', () => {
  const home = tmpHome('lingshu-profile-home-')
  const profileDir = path.join(home, '.dsh', 'profiles', 'desktop')
  const info = resolveRuntimeInfo({
    config: { role: 'web' },
    ctx: {
      get: (name) =>
        name === 'profileContext'
          ? { name: 'desktop', dir: profileDir, home: path.join(home, '.dsh') }
          : undefined,
    },
    env: {},
    argv: [],
    versions: { electron: '37.0.0' },
    home,
  })
  assert.equal(info.role, 'web')
  assert.equal(info.roleSource, 'config')
  assert.equal(info.profileDir, path.resolve(profileDir))
  assert.equal(info.site, 'server')
})

test('profileDir 优先级：config > DSH_PROFILE_DIR > profileContext.dir > argv', () => {
  const home = tmpHome('lingshu-profile-home-')
  const ctxDir = path.join(home, 'profiles', 'ctx-desktop')
  const envDir = path.join(home, 'profiles', 'env-web')
  const configDir = path.join(home, 'profiles', 'config-custom')
  const argvDir = path.join(home, 'profiles', 'argv-clue')
  const ctx = {
    get: (name) =>
      name === 'profileContext'
        ? { name: 'desktop', dir: ctxDir, home: path.join(home, '.dsh') }
        : undefined,
  }
  const base = { ctx, env: {}, argv: ['node', argvDir], versions: {}, home }
  assert.equal(
    resolveRuntimeInfo({ ...base, config: { profileDir: configDir } }).profileDir,
    path.resolve(configDir),
  )
  assert.equal(
    resolveRuntimeInfo({ ...base, config: {}, env: { DSH_PROFILE_DIR: envDir } }).profileDir,
    path.resolve(envDir),
  )
  assert.equal(resolveRuntimeInfo({ ...base, config: {} }).profileDir, path.resolve(ctxDir))
  assert.equal(
    resolveRuntimeInfo({ ...base, config: {}, ctx: undefined, env: {} }).profileDir,
    path.resolve(argvDir),
  )
})

test('profileContext：apply 自动判定 desktop 并读取真实 profile 清单', async () => {
  const home = tmpHome('lingshu-index-desktop-')
  const dshHome = path.join(home, '.dsh')
  const profileDir = path.join(dshHome, 'profiles', 'desktop')
  fs.mkdirSync(profileDir, { recursive: true })
  fs.writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({
      dependencies: { 'dsh-fairy-skin': '1.0.0' },
      dsh: { profile: { bundles: ['dsh-fairy-skin'] } },
    }),
  )
  const syncRoot = path.join(home, 'sync')
  const memoryRoot = path.join(home, 'memory')
  fs.mkdirSync(syncRoot, { recursive: true })
  fs.mkdirSync(memoryRoot, { recursive: true })
  const state = { registered: null, disposer: null, logged: [] }
  const profileContext = {
    name: 'desktop',
    dir: profileDir,
    home: dshHome,
    startedBundles: ['@deepseek-ai/dsh-desktop-host'],
  }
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
    get(name) {
      return name === 'profileContext' ? profileContext : undefined
    },
    logger: {
      info: (...args) => state.logged.push(args),
      warn: (...args) => state.logged.push(args),
      error: (...args) => state.logged.push(args),
    },
  }
  apply(ctx, {
    dataDir: path.join(home, 'data'),
    syncRoot,
    memoryRoot,
    profileDir,
    skillRoot: path.join(home, '.dsh', 'skills'),
  })
  try {
    const readJsonRoute = async (pathname) => {
      let body = ''
      const res = {
        headersSent: false,
        writableEnded: false,
        writeHead() {
          this.headersSent = true
        },
        end(chunk) {
          body += chunk ? String(chunk) : ''
          this.writableEnded = true
        },
      }
      await state.registered.handler({ url: pathname, method: 'GET', headers: {} }, res)
      return JSON.parse(body)
    }
    const status = await readJsonRoute('/lingshu-sync/api/plugin/status')
    assert.equal(status.role, 'desktop')
    assert.equal(status.pluginSync.summary.total, 1)
    const skill = await readJsonRoute('/lingshu-sync/api/plugin/skill-sync')
    assert.equal(skill.skillSync.site, 'local')
    assert.ok(
      state.logged.some(
        (args) =>
          String(args[0]).includes('role=desktop') &&
          String(args[0]).includes(`profile=${path.resolve(profileDir)}`),
      ),
    )
  } finally {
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
