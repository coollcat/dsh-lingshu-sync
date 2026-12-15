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
