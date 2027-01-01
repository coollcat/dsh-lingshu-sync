import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createAgent } from '../lib/agent.js'
import { createLingshu } from '../lib/lingshu.js'
import { jsonFetch, startTestServer, tmpHome } from './helpers.js'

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
