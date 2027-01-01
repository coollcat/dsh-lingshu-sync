import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createAgent } from '../lib/agent.js'
import { createLingshu } from '../lib/lingshu.js'
import { jsonFetch, startTestServer, tmpHome } from './helpers.js'

async function waitFor(condition, { timeoutMs = 3000, stepMs = 10 } = {}) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  if (!(await condition())) throw new Error('等待条件超时')
}

function makeLingshu(home, { installed = true } = {}) {
  const run = (command, args) => {
    if (installed && ['python', 'python3', 'py'].includes(command) && args[0] === '-c') {
      return { status: 0, stdout: '/opt/md_cg/__init__.py', stderr: '' }
    }
    return { status: 1, stdout: '', stderr: 'not installed' }
  }
  return createLingshu({ home, env: {}, run })
}

async function newCode(t, mode = 'lan') {
  const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
    method: 'POST',
    body: JSON.stringify({ mode }),
  })
  return created.payload.pairing.code
}

test('端到端：配对 → 配置灵枢 → 已连接 → 设备在线', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const home = tmpHome()
    const agent = createAgent({ home, lingshu: makeLingshu(home) })
    const snapshot = await agent.connect({
      deviceName: '桌面测试机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.modeLabel, '局域网 (LAN)')
    assert.ok(snapshot.latencyMs < 100, `延迟 ${snapshot.latencyMs}ms 应小于 100ms`)

    const pathsFile = path.join(home, '.dsh', '.dsh-memory', 'paths.json')
    const paths = JSON.parse(fs.readFileSync(pathsFile, 'utf8'))
    assert.equal(paths.root, path.join(home, '.lingshu-sync', 'memory'))

    const devices = await jsonFetch(`${t.baseUrl}/api/devices`)
    const device = devices.payload.devices.find((item) => item.name === '桌面测试机')
    assert.ok(device)
    assert.equal(device.status, 'online')
    assert.match(device.connectedAtText, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)

    await agent.disconnect()
    const after = agent.snapshot()
    assert.equal(after.status, '已配置')
  } finally {
    await t.close()
  }
})

test('设备名称必填（首次连接前强制设定）', async () => {
  const home = tmpHome()
  const agent = createAgent({ home, lingshu: makeLingshu(home) })
  await assert.rejects(
    () => agent.connect({ deviceName: '   ', code: 'LS-ABCD-2345', serverUrl: 'http://127.0.0.1:1' }),
    /请先为设备设定名称/,
  )
})

test('重名设备被 Web 端阻止并提示', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const firstHome = tmpHome()
    const first = createAgent({ home: firstHome, lingshu: makeLingshu(firstHome) })
    await first.connect({ deviceName: '重复名称', code: await newCode(t), serverUrl: t.baseUrl })

    const secondHome = tmpHome()
    const second = createAgent({ home: secondHome, lingshu: makeLingshu(secondHome) })
    const duplicateCode = await newCode(t)
    await assert.rejects(
      () => second.connect({ deviceName: '重复名称', code: duplicateCode, serverUrl: t.baseUrl }),
      /名称已存在，请修改/,
    )
    await first.disconnect()
  } finally {
    await t.close()
  }
})

test('灵枢安装失败：状态为错误且带完整日志', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const home = tmpHome()
    const failing = createLingshu({
      home,
      env: {},
      run: () => ({ status: 1, stdout: '', stderr: 'pip: network unreachable' }),
    })
    const agent = createAgent({ home, lingshu: failing })
    const code = await newCode(t)
    await assert.rejects(
      () => agent.connect({ deviceName: '安装失败机', code, serverUrl: t.baseUrl }),
      /灵枢安装失败/,
    )
    const snapshot = agent.snapshot()
    assert.equal(snapshot.status, '错误')
    assert.match(snapshot.lastError, /灵枢安装失败/)
    assert.match(snapshot.lastError, /pip: network unreachable/)
    assert.match(snapshot.lastError, /npm install -g/)
    assert.equal(snapshot.lingshu.configuredRoot, null)

    // 配对码没有被消费：修好安装后可以用同一个码完成配对。
    const goodHome = tmpHome()
    const good = createAgent({ home: goodHome, lingshu: makeLingshu(goodHome) })
    const connected = await good.connect({
      deviceName: '安装失败机',
      code,
      serverUrl: t.baseUrl,
    })
    assert.equal(connected.status, '已连接')
    await good.disconnect()
  } finally {
    await t.close()
  }
})

test('首次连接：旧记忆根合并进同步目录，内部状态不迁移', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const home = tmpHome()
    const oldRoot = path.join(home, 'old-memory')
    fs.mkdirSync(path.join(oldRoot, 'knowledge'), { recursive: true })
    fs.writeFileSync(path.join(oldRoot, 'knowledge', 'note.md'), 'hello')
    fs.writeFileSync(path.join(oldRoot, '_index.json'), '{}')
    fs.mkdirSync(path.join(home, '.dsh', '.dsh-memory'), { recursive: true })
    fs.writeFileSync(
      path.join(home, '.dsh', '.dsh-memory', 'paths.json'),
      JSON.stringify({ root: oldRoot }),
    )

    const agent = createAgent({ home, lingshu: makeLingshu(home) })
    await agent.connect({ deviceName: '迁移机', code: await newCode(t), serverUrl: t.baseUrl })

    const syncRoot = path.join(home, '.lingshu-sync', 'memory')
    assert.equal(fs.readFileSync(path.join(syncRoot, 'knowledge', 'note.md'), 'utf8'), 'hello')
    assert.equal(fs.existsSync(path.join(syncRoot, '_index.json')), false)
    const paths = JSON.parse(
      fs.readFileSync(path.join(home, '.dsh', '.dsh-memory', 'paths.json'), 'utf8'),
    )
    assert.equal(paths.root, syncRoot)
    await agent.disconnect()
  } finally {
    await t.close()
  }
})

test('配对后建立通道失败：撤销设备登记，名称可重用', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const home = tmpHome()
    const agent = createAgent({
      home,
      lingshu: makeLingshu(home),
      transportFactory: async () => {
        throw new Error('通道建立失败')
      },
    })
    const rollbackCode = await newCode(t)
    await assert.rejects(
      () => agent.connect({ deviceName: '回滚机', code: rollbackCode, serverUrl: t.baseUrl }),
      /通道建立失败/,
    )
    const devices = (await jsonFetch(`${t.baseUrl}/api/devices`)).payload.devices
    assert.equal(devices.some((device) => device.name === '回滚机'), false)

    // 登记已撤销：同名设备可以重新配对。
    const retryHome = tmpHome()
    const retry = createAgent({ home: retryHome, lingshu: makeLingshu(retryHome) })
    const snapshot = await retry.connect({
      deviceName: '回滚机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    await retry.disconnect()
  } finally {
    await t.close()
  }
})

test('通过一次性配对链接连接，且同一链接不能复用', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const link = created.payload.pairing.link
    assert.match(link, /^lingshu-sync:\/\/pair\?/)

    const firstHome = tmpHome()
    const first = createAgent({ home: firstHome, lingshu: makeLingshu(firstHome) })
    const snapshot = await first.connect({ deviceName: '链接设备', link })
    assert.equal(snapshot.status, '已连接')
    await first.disconnect()

    const secondHome = tmpHome()
    const second = createAgent({ home: secondHome, lingshu: makeLingshu(secondHome) })
    await assert.rejects(
      () => second.connect({ deviceName: '复用设备', link }),
      /配对链接已被使用，请重新生成/,
    )
  } finally {
    await t.close()
  }
})

test('去中心化：同一设备可同时接入两个核心，断开一个不影响另一个', async () => {
  const a = await startTestServer()
  const b = await startTestServer()
  try {
    for (const server of [a, b]) {
      await jsonFetch(`${server.baseUrl}/api/profiles/lan`, {
        method: 'PUT',
        body: JSON.stringify({ baseUrl: server.baseUrl }),
      })
    }
    const home = tmpHome()
    const agent = createAgent({ home, lingshu: makeLingshu(home) })
    const linkA = (await jsonFetch(`${a.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: a.baseUrl } }),
    })).payload.pairing.link
    const linkB = (await jsonFetch(`${b.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: b.baseUrl } }),
    })).payload.pairing.link

    await agent.connect({ deviceName: '网状节点', link: linkA })
    const snap = await agent.connect({ deviceName: '网状节点', link: linkB })
    assert.equal(snap.peers.length, 2)
    assert.equal(snap.status, '已连接')

    const devicesA = (await jsonFetch(`${a.baseUrl}/api/devices`)).payload.devices
    const devicesB = (await jsonFetch(`${b.baseUrl}/api/devices`)).payload.devices
    assert.equal(devicesA.length, 1)
    assert.equal(devicesB.length, 1)
    assert.equal(devicesA[0].name, '网状节点')

    await agent.disconnect(snap.peers[0].id)
    const after = agent.snapshot()
    assert.equal(after.peers.length, 1)
    assert.equal(after.status, '已连接')
    await agent.disconnect()
  } finally {
    await a.close()
    await b.close()
  }
})

test('引导安装灵枢：已安装时直接返回', async () => {
  const home = tmpHome()
  const agent = createAgent({ home, lingshu: makeLingshu(home, { installed: true }) })
  const result = await agent.installLingshu()
  assert.equal(result.ok, true)
  assert.equal(result.already, true)
})

test('引导安装灵枢：失败返回完整日志', async () => {
  const home = tmpHome()
  const failing = createLingshu({
    home,
    env: {},
    run: () => ({ status: 1, stdout: '', stderr: 'npm ERR! offline' }),
  })
  const agent = createAgent({ home, lingshu: failing })
  const result = await agent.installLingshu()
  assert.equal(result.ok, false)
  assert.match(result.log, /npm install -g/)
  assert.match(result.log, /npm ERR! offline/)
  await agent.disconnectAll()
})

test('仅配对码且没有核心地址时明确拒绝，不默认连接 localhost', async () => {
  const home = tmpHome()
  const agent = createAgent({ home, lingshu: makeLingshu(home) })
  await assert.rejects(
    () => agent.connect({ deviceName: '仅配对码', code: 'LS-ABCD-2345' }),
    /核心地址|完整配对链接/,
  )
  assert.equal(agent.snapshot().peerCount, 0)
})

test('skipLingshu：连接不安装、不配置灵枢，仍建立通道并同步', async () => {
  const t = await startTestServer()
  try {
    const home = tmpHome()
    const neverRun = createLingshu({
      home,
      env: {},
      run: () => ({ status: 1, stdout: '', stderr: '不应调用外部命令' }),
    })
    const agent = createAgent({ home, lingshu: neverRun })
    const snapshot = await agent.connect({
      deviceName: '仅插件同步',
      code: await newCode(t),
      serverUrl: t.baseUrl,
      skipLingshu: true,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.lingshu.installed, false)
    assert.equal(snapshot.lingshu.configuredRoot, null)
    assert.equal(fs.existsSync(path.join(home, '.dsh', '.dsh-memory', 'paths.json')), false)
    assert.equal(fs.existsSync(path.join(home, '.lingshu-sync', 'memory')), true)
    await agent.disconnect()
  } finally {
    await t.close()
  }
})

test('重启后自动重连使用连接时保存的最终地址（profile.baseUrl 原本为空）', async () => {
  const t = await startTestServer()
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    const link = created.payload.pairing.link
    const seenProfiles = []
    const transportFactory = async ({ profile }) => {
      seenProfiles.push({ ...profile })
      return {
        baseUrl: t.baseUrl,
        describe: () => 'fake',
        async start() {},
        async stop() {},
      }
    }
    const home = tmpHome()
    const first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
    })
    const snapshot = await first.connect({ deviceName: '重启机', link })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.peers[0].baseUrl, t.baseUrl)
    assert.equal(seenProfiles[0].baseUrl, t.baseUrl)
    await first.shutdown()

    const second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
    })
    await second.resumeAll()
    assert.equal(second.snapshot().peers[0].status, 'connected')
    assert.equal(seenProfiles[seenProfiles.length - 1].baseUrl, t.baseUrl)
    await second.disconnect()
  } finally {
    await t.close()
  }
})

test('旧版本对端：profile.baseUrl 缺挂载前缀时，重连从 peer.baseUrl 恢复', async () => {
  const t = await startTestServer()
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    const link = created.payload.pairing.link
    const seenProfiles = []
    const transportFactory = async ({ profile }) => {
      seenProfiles.push({ ...profile })
      return {
        baseUrl: profile?.baseUrl || t.baseUrl,
        describe: () => 'fake',
        async start() {},
        async stop() {},
      }
    }
    const mounted = `${t.baseUrl}/lingshu-sync`
    // 模拟旧客户端：profile.baseUrl 只有站点根，挂载前缀只存在 peer.baseUrl。
    const fetchImpl = (url, init) =>
      globalThis.fetch(String(url).replace('/lingshu-sync', ''), init)
    const home = tmpHome()
    const first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
    })
    await first.connect({ deviceName: '旧版机', link })
    await first.shutdown()

    const configFile = path.join(home, '.lingshu-sync', 'config.json')
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    const peer = Object.values(config.peers)[0]
    peer.profile = { ...peer.profile, baseUrl: t.baseUrl }
    peer.baseUrl = mounted
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2))

    const second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
      fetch: fetchImpl,
    })
    await second.resumeAll()
    const resumed = second.snapshot().peers[0]
    assert.equal(resumed.status, 'connected')
    assert.equal(resumed.baseUrl, mounted)
    assert.equal(seenProfiles[seenProfiles.length - 1].baseUrl, mounted)
    await second.disconnect()
  } finally {
    await t.close()
  }
})

test('心跳连续失败标记错误，恢复后回到已连接', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    const home = tmpHome()
    let heartbeatsFail = false
    const realFetch = globalThis.fetch
    const fetchImpl = (url, init) => {
      if (heartbeatsFail && String(url).includes('/heartbeat')) {
        return Promise.reject(new Error('network down'))
      }
      return realFetch(url, init)
    }
    agent = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      fetch: fetchImpl,
      heartbeatIntervalMs: 20,
      syncIntervalMs: 60_000,
      initialSyncDelayMs: 60_000,
      syncFactory: () => ({ syncOnce: async () => ({ pulled: 0, pushed: 0 }) }),
    })
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const connected = await agent.connect({
      deviceName: '心跳机',
      link: created.payload.pairing.link,
    })
    assert.equal(connected.peers[0].status, 'connected')

    heartbeatsFail = true
    await new Promise((resolve) => setTimeout(resolve, 130))
    let snapshot = agent.snapshot()
    assert.equal(snapshot.peers[0].status, 'error')
    assert.match(snapshot.peers[0].lastError, /network down/)
    assert.equal(snapshot.status, '错误')
    const persisted = JSON.parse(
      fs.readFileSync(path.join(home, '.lingshu-sync', 'config.json'), 'utf8'),
    )
    assert.equal(Object.values(persisted.peers)[0].status, 'error')

    heartbeatsFail = false
    await new Promise((resolve) => setTimeout(resolve, 120))
    snapshot = agent.snapshot()
    assert.equal(snapshot.peers[0].status, 'connected')
    assert.equal(snapshot.peers[0].lastError, null)
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('只给核心地址时自动识别 DSH 挂载前缀 /lingshu-sync', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    const code = created.payload.pairing.code
    const realFetch = globalThis.fetch
    const mounted = (value) => String(value).replace('/lingshu-sync/api/', '/api/')
    const fetchImpl = (url, init) => {
      const text = String(url)
      if (text.includes('/api/health') && !text.includes('/lingshu-sync/api/health')) {
        return Promise.resolve(new Response('not found', { status: 404 }))
      }
      return realFetch(mounted(text), init)
    }
    const home = tmpHome()
    agent = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      fetch: fetchImpl,
      syncFactory: () => ({ syncOnce: async () => ({ pulled: 0, pushed: 0 }) }),
    })
    const snapshot = await agent.connect({
      deviceName: '挂载前缀机',
      code,
      serverUrl: t.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.peers[0].baseUrl, `${t.baseUrl}/lingshu-sync`)
    assert.equal(
      agent.getConfig().peers[snapshot.peers[0].id].profile.baseUrl,
      `${t.baseUrl}/lingshu-sync`,
    )
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('resume 失败标记 error 并持久化，成功恢复清理错误状态', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  let third = null
  try {
    const home = tmpHome()
    const fakeTransport = async ({ profile }) => ({
      baseUrl: profile.baseUrl || t.baseUrl,
      describe: () => 'fake',
      async start() {},
      async stop() {},
    })
    first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: fakeTransport,
    })
    const connected = await first.connect({
      deviceName: '恢复测试机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    const peerId = connected.peers[0].id
    await first.shutdown()
    first = null

    second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: async () => {
        throw new Error('通道已关闭')
      },
    })
    await assert.rejects(() => second.resume(peerId), /通道已关闭/)
    const failed = second.snapshot().peers[0]
    assert.equal(failed.status, 'error')
    assert.match(failed.lastError, /通道已关闭/)
    const configFile = path.join(home, '.lingshu-sync', 'config.json')
    const persisted = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    assert.equal(persisted.peers[peerId].status, 'error')
    assert.match(persisted.peers[peerId].lastError, /通道已关闭/)

    persisted.peers[peerId].authError = '旧凭证错误'
    fs.writeFileSync(configFile, JSON.stringify(persisted, null, 2))
    third = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: fakeTransport,
    })
    await third.resume(peerId)
    const restored = third.snapshot().peers[0]
    assert.equal(restored.status, 'connected')
    assert.equal(restored.lastError, null)
    assert.equal(restored.authError, null)
    await third.disconnect()
    third = null
  } finally {
    if (first) await first.shutdown().catch(() => {})
    if (second) await second.shutdown().catch(() => {})
    if (third) await third.disconnect().catch(() => {})
    await t.close()
  }
})

test('重连失败后按退避自动重试，成功后恢复连接', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  try {
    const home = tmpHome()
    const fakeTransport = async ({ profile }) => ({
      baseUrl: profile.baseUrl || t.baseUrl,
      describe: () => 'fake',
      async start() {},
      async stop() {},
    })
    first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: fakeTransport,
    })
    await first.connect({ deviceName: '重试机', code: await newCode(t), serverUrl: t.baseUrl })
    await first.shutdown()
    first = null

    let attempts = 0
    second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      retryBaseMs: 15,
      retryMaxMs: 40,
      transportFactory: async (options) => {
        attempts += 1
        if (attempts === 1) throw new Error('暂时断开')
        return fakeTransport(options)
      },
    })
    await second.resumeAll()
    assert.equal(second.snapshot().peers[0].status, 'error')
    const deadline = Date.now() + 2000
    while (Date.now() < deadline && second.snapshot().peers[0].status !== 'connected') {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(second.snapshot().peers[0].status, 'connected')
    assert.ok(attempts >= 2)
    await second.disconnect()
    second = null
  } finally {
    if (first) await first.shutdown().catch(() => {})
    if (second) await second.disconnect().catch(() => {})
    await t.close()
  }
})

test('SSH 配对保存完整 host/user/port 与远端端口，重启后可恢复', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({
        mode: 'ssh',
        profile: { host: 'example.com', port: 2222, user: 'ubuntu', remotePort: 3080 },
      }),
    })
    assert.equal(created.status, 201)
    const link = created.payload.pairing.link
    const seen = []
    const transportFactory = async (options) => {
      seen.push({ mode: options.mode, profile: { ...options.profile }, remotePort: options.remotePort })
      return {
        baseUrl: t.baseUrl,
        describe: () => 'fake-ssh',
        async start() {},
        async stop() {},
      }
    }
    const home = tmpHome()
    first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
    })
    const snapshot = await first.connect({ deviceName: 'SSH 测试机', link })
    assert.equal(snapshot.peers[0].mode, 'ssh')
    const peerId = snapshot.peers[0].id
    const saved = first.getConfig().peers[peerId]
    assert.equal(saved.serverPort, 3080)
    assert.equal(saved.profile.host, 'example.com')
    assert.equal(saved.profile.user, 'ubuntu')
    assert.equal(saved.profile.port, 2222)
    assert.equal(saved.profile.remotePort, 3080)
    await first.shutdown()
    first = null

    second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
    })
    await second.resumeAll()
    const resumed = seen.at(-1)
    assert.equal(resumed.mode, 'ssh')
    assert.equal(resumed.profile.host, 'example.com')
    assert.equal(resumed.profile.user, 'ubuntu')
    assert.equal(resumed.profile.port, 2222)
    assert.equal(resumed.remotePort, 3080)
    assert.equal(second.snapshot().peers[0].status, 'connected')
    await second.disconnect()
    second = null
  } finally {
    if (first) await first.shutdown().catch(() => {})
    if (second) await second.disconnect().catch(() => {})
    await t.close()
  }
})

test('引导安装灵枢：透传 application/needsRestart/restartReason', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => ({ status: 1, stdout: '', stderr: 'not installed' }),
    getPluginManager: () => ({
      installBundle: async () => ({
        changed: true,
        application: 'restart-required',
        restartReason: 'no-hmr',
      }),
    }),
  })
  const agent = createAgent({ home, lingshu })
  const result = await agent.installLingshu()
  assert.equal(result.ok, true)
  assert.equal(result.application, 'restart-required')
  assert.equal(result.needsRestart, true)
  assert.equal(result.restartReason, 'no-hmr')
  assert.match(result.log, /需要重启 DSH/)
})

test('ensureLingshu：插件管理器要求重启但检测仍不可用时拒绝连接且不改写记忆根', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => ({ status: 1, stdout: '', stderr: 'not installed' }),
    getPluginManager: () => ({
      installBundle: async () => ({
        changed: true,
        application: 'restart-required',
        restartReason: 'no-hmr',
      }),
    }),
  })
  const agent = createAgent({ home, lingshu })
  await assert.rejects(
    () =>
      agent.connect({
        deviceName: '待重启机',
        code: 'LS-ABCD-2345',
        serverUrl: 'http://127.0.0.1:1',
      }),
    /重启 DSH/,
  )
  assert.equal(agent.snapshot().peerCount, 0)
  assert.match(agent.snapshot().lastError, /重启 DSH/)
  assert.equal(fs.existsSync(path.join(home, '.dsh', '.dsh-memory', 'paths.json')), false)
})

test('并发重连同一对端只建立一条通道', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  try {
    const home = tmpHome()
    const base = {
      baseUrl: t.baseUrl,
      describe: () => 'fake',
      async start() {},
      async stop() {},
    }
    first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: async () => ({ ...base }),
    })
    const connected = await first.connect({
      deviceName: '并发重连机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    const peerId = connected.peers[0].id
    await first.shutdown()
    first = null

    let starts = 0
    second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: async () => ({
        ...base,
        async start() {
          starts += 1
          await new Promise((resolve) => setTimeout(resolve, 30))
        },
      }),
    })
    await Promise.all([second.resumeAll(), second.resume(peerId), second.resume(peerId)])
    assert.equal(starts, 1, '同一对端并发重连不应重复建立通道')
    assert.equal(second.snapshot().peers[0].status, 'connected')
  } finally {
    if (first) await first.shutdown().catch(() => {})
    if (second) await second.disconnect().catch(() => {})
    await t.close()
  }
})

test('卸载后不再自动重连或重建循环', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  try {
    const home = tmpHome()
    first = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory: async () => ({
        baseUrl: t.baseUrl,
        describe: () => 'fake',
        async start() {},
        async stop() {},
      }),
    })
    await first.connect({ deviceName: '卸载机', code: await newCode(t), serverUrl: t.baseUrl })
    await first.shutdown()
    first = null

    let attempts = 0
    second = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      retryBaseMs: 10,
      transportFactory: async () => {
        attempts += 1
        return {
          baseUrl: t.baseUrl,
          describe: () => 'fake',
          async start() {},
          async stop() {},
        }
      },
    })
    await second.shutdown()
    await second.resumeAll()
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(attempts, 0, '卸载后的实例不应再建立通道')
    second = null
  } finally {
    if (first) await first.shutdown().catch(() => {})
    if (second) await second.disconnect().catch(() => {})
    await t.close()
  }
})

test('心跳慢响应时不会叠加并发请求', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    const home = tmpHome()
    const realFetch = globalThis.fetch
    let active = 0
    let maxActive = 0
    const fetchImpl = async (url, init) => {
      if (!String(url).includes('/heartbeat')) return realFetch(url, init)
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 60))
      try {
        return await realFetch(url, init)
      } finally {
        active -= 1
      }
    }
    agent = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      fetch: fetchImpl,
      heartbeatIntervalMs: 10,
      syncIntervalMs: 60_000,
      initialSyncDelayMs: 60_000,
      syncFactory: () => ({ syncOnce: async () => ({ pulled: 0, pushed: 0 }) }),
    })
    await agent.connect({ deviceName: '慢心跳机', code: await newCode(t), serverUrl: t.baseUrl })
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(maxActive, 1, '心跳未返回时不应开始下一次心跳')
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('配对链接优先：请求体里旧的 serverUrl 不覆盖链接指向的 http 核心', async () => {
  const linkServer = await startTestServer()
  const staleServer = await startTestServer()
  let agent = null
  try {
    await jsonFetch(`${linkServer.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: linkServer.baseUrl }),
    })
    const created = await jsonFetch(`${linkServer.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: linkServer.baseUrl } }),
    })
    const home = tmpHome()
    agent = createAgent({ home, lingshu: makeLingshu(home) })
    const snapshot = await agent.connect({
      deviceName: '链接优先机',
      link: created.payload.pairing.link,
      serverUrl: staleServer.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.peers[0].baseUrl, linkServer.baseUrl)
    const onLink = (await jsonFetch(`${linkServer.baseUrl}/api/devices`)).payload.devices
    const onStale = (await jsonFetch(`${staleServer.baseUrl}/api/devices`)).payload.devices
    assert.equal(onLink.some((device) => device.name === '链接优先机'), true)
    assert.equal(onStale.length, 0)
    await agent.disconnect()
    agent = null
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await linkServer.close()
    await staleServer.close()
  }
})

test('配对链接优先：ssh 链接的服务器不被请求体旧 serverUrl 覆盖', async () => {
  const linkServer = await startTestServer()
  const staleServer = await startTestServer()
  let agent = null
  try {
    const created = await jsonFetch(`${linkServer.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({
        mode: 'ssh',
        profile: { host: 'example.com', user: 'ubuntu', port: 2222, remotePort: 3080 },
      }),
    })
    const seen = []
    const transportFactory = async (options) => {
      seen.push({ mode: options.mode, profile: { ...options.profile } })
      return {
        baseUrl: linkServer.baseUrl,
        describe: () => 'fake-ssh',
        async start() {},
        async stop() {},
      }
    }
    const home = tmpHome()
    agent = createAgent({ home, lingshu: makeLingshu(home), transportFactory })
    const snapshot = await agent.connect({
      deviceName: 'SSH链接优先机',
      link: created.payload.pairing.link,
      serverUrl: staleServer.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.peers[0].mode, 'ssh')
    assert.equal(seen[0].mode, 'ssh')
    assert.equal(seen[0].profile.host, 'example.com')
    assert.equal(seen[0].profile.user, 'ubuntu')
    assert.equal(seen[0].profile.port, 2222)
    const onLink = (await jsonFetch(`${linkServer.baseUrl}/api/devices`)).payload.devices
    const onStale = (await jsonFetch(`${staleServer.baseUrl}/api/devices`)).payload.devices
    assert.equal(onLink.some((device) => device.name === 'SSH链接优先机'), true)
    assert.equal(onStale.length, 0)
    await agent.disconnect()
    agent = null
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await linkServer.close()
    await staleServer.close()
  }
})

test('配对后建通道失败：恢复一次性配对码并可用同一链接直接重试', async () => {
  const t = await startTestServer()
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const link = created.payload.pairing.link
    const code = created.payload.pairing.code
    const realFetch = globalThis.fetch
    let restoreStatus = null
    let restoreCalls = 0
    // 模拟主代理即将接入的 POST /api/pairings/:code/restore 端点（Bearer 设备 token）。
    const fetchImpl = async (url, init) => {
      const match = /\/api\/pairings\/([^/]+)\/restore$/.exec(String(url))
      if (match) {
        restoreCalls += 1
        const body = JSON.parse(init?.body ?? '{}')
        const token = String(init?.headers?.authorization ?? '').replace(/^Bearer\s+/i, '')
        if (!t.registry.authenticate(body.deviceId, token)) {
          restoreStatus = 401
          return new Response(JSON.stringify({ ok: false, error: '设备凭证无效' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          })
        }
        const result = t.registry.restorePairing({
          code: decodeURIComponent(match[1]),
          deviceId: body.deviceId,
        })
        restoreStatus = result.ok ? 200 : result.status ?? 400
        return new Response(
          JSON.stringify({
            ok: result.ok,
            restored: result.restored,
            pairing: result.code,
            error: result.error,
          }),
          { status: restoreStatus, headers: { 'content-type': 'application/json' } },
        )
      }
      return realFetch(url, init)
    }
    const home = tmpHome()
    const agent = createAgent({
      home,
      lingshu: makeLingshu(home),
      fetch: fetchImpl,
      transportFactory: async () => {
        throw new Error('通道建立失败')
      },
    })
    await assert.rejects(
      () => agent.connect({ deviceName: '恢复码机', link }),
      /通道建立失败/,
    )
    assert.equal(restoreCalls, 1)
    assert.equal(restoreStatus, 200, '恢复端点必须在删除设备之前、凭设备 token 调用成功')
    const status = await jsonFetch(`${t.baseUrl}/api/pairing/${code}`)
    assert.equal(status.status, 200)
    assert.equal(status.payload.pairing.used, false)
    const devices = (await jsonFetch(`${t.baseUrl}/api/devices`)).payload.devices
    assert.equal(devices.some((device) => device.name === '恢复码机'), false)

    // 同一个链接直接重试（不同设备名/同名都可以，因为登记已撤销）。
    const retryHome = tmpHome()
    const retry = createAgent({ home: retryHome, lingshu: makeLingshu(retryHome) })
    const snapshot = await retry.connect({ deviceName: '恢复码机', link })
    assert.equal(snapshot.status, '已连接')
    await retry.disconnect()
  } finally {
    await t.close()
  }
})

test('重新生成配对链接吊销旧码：旧链接 410 已失效，新链接可接入', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const first = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const second = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const status = await jsonFetch(`${t.baseUrl}/api/pairing/${first.payload.pairing.code}`)
    assert.equal(status.status, 410)
    assert.equal(status.payload.error, '配对链接已失效，请重新生成')

    const home = tmpHome()
    agent = createAgent({ home, lingshu: makeLingshu(home) })
    await assert.rejects(
      () => agent.connect({ deviceName: '旧链接机', link: first.payload.pairing.link }),
      /配对链接已失效，请重新生成/,
    )
    const snapshot = await agent.connect({
      deviceName: '旧链接机',
      link: second.payload.pairing.link,
    })
    assert.equal(snapshot.status, '已连接')
    await agent.disconnect()
    agent = null
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('SSH 隧道进程退出：关闭旧通道、标记 error，resume 重新建通道', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({
        mode: 'ssh',
        profile: { host: 'example.com', user: 'ubuntu', remotePort: 3080 },
      }),
    })
    let starts = 0
    let stops = 0
    let exitHandler = null
    const transportFactory = async () => {
      starts += 1
      return {
        baseUrl: t.baseUrl,
        describe: () => 'fake-ssh',
        async start() {},
        async stop() {
          stops += 1
        },
        onExit(callback) {
          exitHandler = callback
          return () => {}
        },
      }
    }
    const home = tmpHome()
    agent = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      transportFactory,
      retryBaseMs: 60_000,
      retryMaxMs: 60_000,
      heartbeatIntervalMs: 60_000,
      syncIntervalMs: 60_000,
      initialSyncDelayMs: 60_000,
      syncFactory: () => ({ syncOnce: async () => ({ pulled: 0, pushed: 0 }) }),
    })
    const snapshot = await agent.connect({
      deviceName: '隧道退出机',
      link: created.payload.pairing.link,
    })
    const peerId = snapshot.peers[0].id
    assert.equal(snapshot.peers[0].status, 'connected')
    assert.equal(starts, 1)
    assert.equal(typeof exitHandler, 'function', 'agent 应注册通道退出回调')

    const tunnelExit = {
      code: 255,
      signal: null,
      message: 'SSH 隧道进程退出（code=255）：connection reset',
      error: new Error('SSH 隧道进程退出（code=255）：connection reset'),
    }
    exitHandler(tunnelExit)
    await waitFor(() => agent.snapshot().peers[0].status === 'error')
    const failed = agent.snapshot()
    assert.match(failed.peers[0].lastError, /code=255/)
    assert.equal(failed.status, '错误')
    assert.ok(stops >= 1, '退出后应关闭旧通道')
    assert.equal(starts, 1, '退避期内不应立即重连')
    const persisted = JSON.parse(
      fs.readFileSync(path.join(home, '.lingshu-sync', 'config.json'), 'utf8'),
    )
    assert.equal(persisted.peers[peerId].status, 'error')
    assert.match(persisted.peers[peerId].lastError, /code=255/)

    // 手动 resume：旧通道已清理，重新 spawn 一条新通道
    const resumed = await agent.resume(peerId)
    assert.equal(resumed.peers[0].status, 'connected')
    assert.equal(resumed.peers[0].lastError, null)
    assert.equal(starts, 2)

    // 新通道的退出同样可观察
    exitHandler({ error: new Error('tunnel died again') })
    await waitFor(() => agent.snapshot().peers[0].status === 'error')
    assert.match(agent.snapshot().peers[0].lastError, /tunnel died again/)
    await agent.disconnect()
    agent = null
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('心跳失败标记 error 但旧通道仍在时，resume 先关闭旧通道再重建', async () => {
  const t = await startTestServer()
  let agent = null
  try {
    const realFetch = globalThis.fetch
    let failHeartbeats = false
    const fetchImpl = (url, init) => {
      if (failHeartbeats && String(url).includes('/heartbeat')) {
        return Promise.reject(new Error('network down'))
      }
      return realFetch(url, init)
    }
    let starts = 0
    let stops = 0
    let exitHandler = null
    const transportFactory = async () => {
      starts += 1
      return {
        baseUrl: t.baseUrl,
        describe: () => 'fake',
        alive: true,
        async start() {},
        async stop() {
          stops += 1
        },
        onExit(callback) {
          exitHandler = callback
          return () => {}
        },
      }
    }
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan', profile: { baseUrl: t.baseUrl } }),
    })
    const home = tmpHome()
    agent = createAgent({
      home,
      lingshu: makeLingshu(home, { installed: true }),
      fetch: fetchImpl,
      transportFactory,
      heartbeatIntervalMs: 15,
      syncIntervalMs: 60_000,
      initialSyncDelayMs: 60_000,
      retryBaseMs: 60_000,
      retryMaxMs: 60_000,
      syncFactory: () => ({ syncOnce: async () => ({ pulled: 0, pushed: 0 }) }),
    })
    const snapshot = await agent.connect({
      deviceName: '心跳重连机',
      link: created.payload.pairing.link,
    })
    const peerId = snapshot.peers[0].id
    assert.equal(starts, 1)
    failHeartbeats = true
    await waitFor(() => agent.snapshot().peers[0].status === 'error')
    assert.equal(stops, 0, '心跳失败期间旧通道还没有被关闭')
    failHeartbeats = false

    // 旧实现这里 transports.has(peerId) 为 true 会直接返回，不会真的重连。
    const resumed = await agent.resume(peerId)
    assert.equal(resumed.peers[0].status, 'connected')
    assert.equal(starts, 2)
    assert.ok(stops >= 1, '旧通道应先被关闭再重建')
    assert.equal(typeof exitHandler, 'function')

    exitHandler({ error: new Error('rebuilt tunnel died') })
    await waitFor(() => agent.snapshot().peers[0].status === 'error')
    assert.match(agent.snapshot().peers[0].lastError, /rebuilt tunnel died/)
    await agent.disconnect()
    agent = null
  } finally {
    if (agent) await agent.disconnect().catch(() => {})
    await t.close()
  }
})

test('记忆根 needsRestart：首次写入 paths.json 为 true，已指向同步目录时为 false', async () => {
  const t = await startTestServer()
  let first = null
  let second = null
  try {
    await jsonFetch(`${t.baseUrl}/api/profiles/lan`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl: t.baseUrl }),
    })
    const home = tmpHome()
    const pathsFile = path.join(home, '.dsh', '.dsh-memory', 'paths.json')
    assert.equal(fs.existsSync(pathsFile), false)

    first = createAgent({ home, lingshu: makeLingshu(home) })
    const snapshot = await first.connect({
      deviceName: '需要重启机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    assert.equal(snapshot.status, '已连接')
    assert.equal(snapshot.restartRequired, true)
    assert.equal(snapshot.needsRestart, true)
    await first.disconnect()
    first = null

    assert.equal(fs.existsSync(pathsFile), true)
    const paths = JSON.parse(fs.readFileSync(pathsFile, 'utf8'))
    assert.equal(paths.root, path.join(home, '.lingshu-sync', 'memory'))

    second = createAgent({ home, lingshu: makeLingshu(home) })
    const again = await second.connect({
      deviceName: '无需重启机',
      code: await newCode(t),
      serverUrl: t.baseUrl,
    })
    assert.equal(again.status, '已连接')
    assert.equal(again.restartRequired, false)
    assert.equal(again.needsRestart, false)
    await second.disconnect()
    second = null
  } finally {
    if (first) await first.disconnect().catch(() => {})
    if (second) await second.disconnect().catch(() => {})
    await t.close()
  }
})
