import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  isConflictCopyPath,
  isInternalMemoryPath,
  isSyncableMemoryPath,
  mergeMemoryRoot,
  walkMemoryFiles,
} from '../lib/memory-files.js'
import { createMemorySync } from '../lib/sync.js'
import { jsonFetch, startTestServer } from './helpers.js'

function tmpRoot(prefix = 'lingshu-sync-root-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function writeFile(file, content, mtimeMs) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  if (Number.isFinite(mtimeMs)) {
    const date = new Date(mtimeMs)
    fs.utimesSync(file, date, date)
  }
}

function authHeaders(auth) {
  return { authorization: `Bearer ${auth.token}`, 'x-device-id': auth.deviceId }
}

async function pairDevice(t, name) {
  const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
    method: 'POST',
    body: JSON.stringify({ mode: 'lan' }),
  })
  assert.equal(created.status, 201)
  const paired = await jsonFetch(`${t.baseUrl}/api/pair`, {
    method: 'POST',
    body: JSON.stringify({
      code: created.payload.pairing.code,
      deviceName: name,
      os: { platform: 'linux' },
    }),
  })
  assert.equal(paired.status, 200)
  return { token: paired.payload.token, deviceId: paired.payload.device.id }
}

function makeSync(t, localRoot, auth, stateFile = path.join(tmpRoot('lingshu-state-'), 'sync.json')) {
  return createMemorySync({
    baseUrl: t.baseUrl,
    deviceId: auth.deviceId,
    token: auth.token,
    localRoot,
    stateFile,
    log: () => {},
  })
}

function conflictFiles(root) {
  return walkMemoryFiles(root).filter((entry) => isConflictCopyPath(entry.path))
}

test('冲突副本识别与同步路径过滤', () => {
  assert.equal(isConflictCopyPath('a/b.md.conflict-home-20261213154502123'), true)
  assert.equal(isConflictCopyPath('a/.conflict-dir/b.md'), true)
  assert.equal(isConflictCopyPath('a/b.md'), false)

  assert.equal(isSyncableMemoryPath('contextual/mem_1.md'), true)
  assert.equal(isSyncableMemoryPath('contextual/mem_1.md.conflict-x'), false)
  assert.equal(isSyncableMemoryPath('.conflict-dir/mem_1.md'), false)
  assert.equal(isSyncableMemoryPath('../escape.md'), false)
  assert.equal(isSyncableMemoryPath('a/.git/HEAD'), false)
  assert.equal(isSyncableMemoryPath('a/node_modules/x.js'), false)
  assert.equal(isSyncableMemoryPath('a/b.lock'), false)
  assert.equal(isSyncableMemoryPath('a/b.md.tmp-123-abc'), false)
  assert.equal(isSyncableMemoryPath('a//b.md'), false)
})

test('walkMemoryFiles：可选跳过冲突副本', () => {
  const root = tmpRoot()
  writeFile(path.join(root, 'keep.md'), 'k')
  writeFile(path.join(root, 'keep.md.conflict-dev-1'), 'c')
  writeFile(path.join(root, '.git', 'HEAD'), 'g')

  assert.deepEqual(
    walkMemoryFiles(root).map((entry) => entry.path),
    ['keep.md', 'keep.md.conflict-dev-1'],
  )
  assert.deepEqual(
    walkMemoryFiles(root, { skipConflicts: true }).map((entry) => entry.path),
    ['keep.md'],
  )
})

test('双向同步：A 写入推到 B，B 写入再推回 A', async () => {
  const t = await startTestServer()
  try {
    const a = await pairDevice(t, '客户端A')
    const b = await pairDevice(t, '客户端B')
    const rootA = tmpRoot()
    const rootB = tmpRoot()
    const syncA = makeSync(t, rootA, a)
    const syncB = makeSync(t, rootB, b)
    const now = Date.now()

    writeFile(path.join(rootA, 'contextual/a.md'), 'from A', now)
    await syncA.syncOnce()
    await syncB.syncOnce()
    assert.equal(fs.readFileSync(path.join(rootB, 'contextual/a.md'), 'utf8'), 'from A')

    writeFile(path.join(rootB, 'contextual/b.md'), 'from B', now + 1000)
    await syncB.syncOnce()
    await syncA.syncOnce()
    assert.equal(fs.readFileSync(path.join(rootA, 'contextual/b.md'), 'utf8'), 'from B')
  } finally {
    await t.close()
  }
})

test('新客户端不拉取也不推送冲突副本，服务端清单保持旧协议兼容', async () => {
  const t = await startTestServer()
  try {
    writeFile(path.join(t.memoryRoot, 'foo.md'), 'foo')
    writeFile(path.join(t.memoryRoot, 'foo.md.conflict-old-1'), 'old-copy')
    const auth = await pairDevice(t, '客户端A')
    const localRoot = tmpRoot()
    writeFile(path.join(localRoot, 'local.md.conflict-dev-1'), 'local-copy')

    const sync = makeSync(t, localRoot, auth)
    await sync.pull()
    assert.equal(fs.existsSync(path.join(localRoot, 'foo.md')), true)
    assert.equal(fs.existsSync(path.join(localRoot, 'foo.md.conflict-old-1')), false)

    await sync.push()
    const manifest = await jsonFetch(`${t.baseUrl}/api/memory/manifest`, {
      headers: authHeaders(auth),
    })
    const paths = manifest.payload.files.map((entry) => entry.path)
    // 旧客户端仍能从清单看到冲突副本：协议不变。
    assert.ok(paths.includes('foo.md.conflict-old-1'))
    assert.ok(!paths.includes('local.md.conflict-dev-1'))
  } finally {
    await t.close()
  }
})

test('两端都改：远端为准，本地版本保留为带设备 id 的冲突副本', async () => {
  const t = await startTestServer()
  try {
    const a = await pairDevice(t, '客户端A')
    const b = await pairDevice(t, '客户端B')
    const c = await pairDevice(t, '客户端C')
    const rootA = tmpRoot()
    const rootB = tmpRoot()
    const rootC = tmpRoot()
    const syncA = makeSync(t, rootA, a)
    const syncB = makeSync(t, rootB, b)
    const syncC = makeSync(t, rootC, c)
    const base = Date.now() - 60_000

    writeFile(path.join(rootA, 'contextual/shared.md'), 'v1', base)
    await syncA.syncOnce()
    await syncB.syncOnce()
    assert.equal(fs.readFileSync(path.join(rootB, 'contextual/shared.md'), 'utf8'), 'v1')

    // A、B 各自在本地继续写，谁都没先同步。
    writeFile(path.join(rootA, 'contextual/shared.md'), 'v2-from-A', base + 5000)
    writeFile(path.join(rootB, 'contextual/shared.md'), 'v3-from-B', base + 10_000)

    await syncA.syncOnce() // A 先推送 v2
    await syncB.syncOnce() // B 发现两端都改：保留 v3 副本，自身收敛到 v2

    assert.equal(fs.readFileSync(path.join(rootB, 'contextual/shared.md'), 'utf8'), 'v2-from-A')
    const conflicts = conflictFiles(rootB)
    assert.equal(conflicts.length, 1)
    assert.match(path.basename(conflicts[0].path), /\.conflict-[A-Za-z0-9]+-\d{17}$/)
    assert.equal(fs.readFileSync(path.join(rootB, conflicts[0].path), 'utf8'), 'v3-from-B')

    // 远端仍是 v2，冲突副本没有被推上去。
    const manifest = await jsonFetch(`${t.baseUrl}/api/memory/manifest`, {
      headers: authHeaders(a),
    })
    const shared = manifest.payload.files.filter((entry) => entry.path.includes('shared.md'))
    assert.deepEqual(shared.map((entry) => entry.path), ['contextual/shared.md'])

    // 第三个客户端拿到的是收敛后的 v2。
    await syncC.syncOnce()
    assert.equal(fs.readFileSync(path.join(rootC, 'contextual/shared.md'), 'utf8'), 'v2-from-A')

    // A 再同步也不会把冲突副本拉回来。
    await syncA.syncOnce()
    assert.equal(conflictFiles(rootA).length, 0)
  } finally {
    await t.close()
  }
})

test('基线跨实例持久化：重建 sync 不会重复下载或产生冲突', async () => {
  const t = await startTestServer()
  try {
    const auth = await pairDevice(t, '客户端A')
    const localRoot = tmpRoot()
    const stateFile = path.join(tmpRoot('lingshu-state-'), 'sync.json')
    const now = Date.now()
    writeFile(path.join(localRoot, 'contextual/x.md'), 'x', now)

    const first = makeSync(t, localRoot, auth, stateFile)
    await first.syncOnce()

    const second = makeSync(t, localRoot, auth, stateFile)
    await second.syncOnce()

    assert.equal(fs.readFileSync(path.join(localRoot, 'contextual/x.md'), 'utf8'), 'x')
    assert.equal(conflictFiles(localRoot).length, 0)
  } finally {
    await t.close()
  }
})

test('冲突副本：相同内容复用，单路径最多保留 3 份', async () => {
  const t = await startTestServer()
  try {
    const a = await pairDevice(t, '客户端A')
    const b = await pairDevice(t, '客户端B')
    const rootA = tmpRoot()
    const rootB = tmpRoot()
    const syncA = makeSync(t, rootA, a)
    const syncB = makeSync(t, rootB, b)
    const base = Date.now() - 120_000
    const file = 'contextual/churn.md'

    writeFile(path.join(rootA, file), 'v1', base)
    await syncA.syncOnce()
    await syncB.syncOnce()

    // 同一份本地内容连续出现两次：第二次复用已有副本。
    for (let i = 0; i < 2; i += 1) {
      writeFile(path.join(rootB, file), 'same-local', base + 5000 + i * 2000)
      writeFile(path.join(rootA, file), `remote-${i}`, base + 6000 + i * 2000)
      await syncA.syncOnce()
      await syncB.syncOnce()
    }
    assert.equal(conflictFiles(rootB).length, 1)

    // 四份不同内容：数量封顶 3。
    for (let i = 0; i < 4; i += 1) {
      writeFile(path.join(rootB, file), `local-${i}`, base + 20_000 + i * 2000)
      writeFile(path.join(rootA, file), `remote-next-${i}`, base + 21_000 + i * 2000)
      await syncA.syncOnce()
      await syncB.syncOnce()
    }
    assert.equal(conflictFiles(rootB).length, 3)
  } finally {
    await t.close()
  }
})

test('内部状态不参与同步，_plugin_sync 保留', () => {
  assert.equal(isInternalMemoryPath('_index.json'), true)
  assert.equal(isInternalMemoryPath('_hot/segment-1.json'), true)
  assert.equal(isInternalMemoryPath('_node_locks/x'), true)
  assert.equal(isInternalMemoryPath('_plugin_sync/devices/ps_a.json'), false)
  assert.equal(isInternalMemoryPath('knowledge/mem_1.md'), false)

  const root = tmpRoot()
  writeFile(path.join(root, '_index.json'), '{}')
  writeFile(path.join(root, '_hot', 'segment-1.json'), '{}')
  writeFile(path.join(root, '_plugin_sync', 'devices', 'ps_a.json'), '{}')
  writeFile(path.join(root, 'knowledge', 'mem_1.md'), 'm')
  assert.deepEqual(
    walkMemoryFiles(root).map((entry) => entry.path),
    ['_plugin_sync/devices/ps_a.json', 'knowledge/mem_1.md'],
  )
})

test('记忆根迁移：只补缺失文件，跳过内部状态与已存在文件', () => {
  const from = tmpRoot('lingshu-old-root-')
  const to = tmpRoot('lingshu-new-root-')
  writeFile(path.join(from, 'knowledge', 'a.md'), 'a')
  writeFile(path.join(from, 'knowledge', 'b.md'), 'old-b')
  writeFile(path.join(from, '_index.json'), '{}')
  writeFile(path.join(from, 'x.lock'), '')
  writeFile(path.join(to, 'knowledge', 'b.md'), 'new-b')

  const result = mergeMemoryRoot(from, to)
  assert.equal(result.copied, 1)
  assert.equal(result.skipped, 1)
  assert.equal(fs.readFileSync(path.join(to, 'knowledge', 'a.md'), 'utf8'), 'a')
  assert.equal(fs.readFileSync(path.join(to, 'knowledge', 'b.md'), 'utf8'), 'new-b')
  assert.equal(fs.existsSync(path.join(to, '_index.json')), false)
  assert.equal(fs.existsSync(path.join(to, 'x.lock')), false)
})

test('首次同步不删除更早的冲突副本', async () => {
  const t = await startTestServer()
  try {
    const auth = await pairDevice(t, '客户端A')
    const localRoot = tmpRoot()
    const base = Date.now() - 60_000
    for (let i = 0; i < 3; i += 1) {
      writeFile(path.join(localRoot, 'contextual', `shared.md.conflict-old-${i}`), `old-${i}`, base)
    }
    writeFile(path.join(localRoot, 'contextual', 'shared.md'), 'local', base + 1000)
    writeFile(path.join(t.memoryRoot, 'contextual', 'shared.md'), 'remote', base + 5000)

    const sync = makeSync(t, localRoot, auth)
    await sync.pull()

    // 没有基线时不剪枝：3 份旧副本 + 本次保留的本地版本。
    assert.equal(conflictFiles(localRoot).length, 4)
    assert.equal(fs.readFileSync(path.join(localRoot, 'contextual', 'shared.md'), 'utf8'), 'remote')
  } finally {
    await t.close()
  }
})

test('首次同步本地较新也不覆盖远端，本地版本保留为冲突副本', async () => {
  const t = await startTestServer()
  try {
    const auth = await pairDevice(t, '客户端A')
    const localRoot = tmpRoot()
    const base = Date.now() - 60_000
    writeFile(path.join(localRoot, 'contextual', 'shared.md'), 'local-newer', base + 10_000)
    writeFile(path.join(t.memoryRoot, 'contextual', 'shared.md'), 'remote-older', base)

    const sync = makeSync(t, localRoot, auth)
    await sync.pull()
    assert.equal(fs.readFileSync(path.join(localRoot, 'contextual', 'shared.md'), 'utf8'), 'remote-older')
    const conflicts = conflictFiles(localRoot)
    assert.equal(conflicts.length, 1)
    assert.equal(fs.readFileSync(path.join(localRoot, conflicts[0].path), 'utf8'), 'local-newer')

    // 推送阶段不会把本地版本盖回远端。
    await sync.push()
    const manifest = await jsonFetch(`${t.baseUrl}/api/memory/manifest`, {
      headers: authHeaders(auth),
    })
    assert.equal(
      manifest.payload.files.find((entry) => entry.path === 'contextual/shared.md').size,
      Buffer.byteLength('remote-older'),
    )
  } finally {
    await t.close()
  }
})

test('长推送会续租，避免首次全量同步中途过期', async () => {
  const localRoot = tmpRoot()
  for (const name of ['a', 'b', 'c']) writeFile(path.join(localRoot, `${name}.md`), name)
  let clock = 1_000_000
  const renews = []
  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url)
    if (target.pathname === '/api/memory/lease') {
      const body = JSON.parse(init.body ?? '{}')
      if (body.action === 'renew') renews.push(clock)
      return json({ ok: true, lease: { owner: 'dev', active: true } })
    }
    if (target.pathname === '/api/memory/manifest') return json({ ok: true, files: [] })
    if (target.pathname === '/api/memory/file' && init.method === 'PUT') {
      const file = target.searchParams.get('path')
      clock += 31_000
      return json({ ok: true, entry: { path: file, size: 1, mtimeMs: clock } })
    }
    throw new Error(`unexpected ${init.method ?? 'GET'} ${target.pathname}`)
  }
  const sync = createMemorySync({
    baseUrl: 'http://fake',
    deviceId: 'dev',
    token: 'token',
    localRoot,
    fetch: fetchImpl,
    now: () => clock,
  })
  const pushed = await sync.push()
  assert.equal(pushed, 3)
  assert.ok(renews.length >= 1, '超过 30 秒后应续租')
})

test('空闲同步轮次只拉一次清单，不获取写租约', async () => {
  const t = await startTestServer()
  try {
    const auth = await pairDevice(t, '空闲客户端')
    const localRoot = tmpRoot()
    writeFile(path.join(localRoot, 'contextual', 'a.md'), 'a')
    const calls = []
    const realFetch = globalThis.fetch
    const fetchImpl = (url, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
      return realFetch(url, init)
    }
    const sync = createMemorySync({
      baseUrl: t.baseUrl,
      deviceId: auth.deviceId,
      token: auth.token,
      localRoot,
      stateFile: path.join(tmpRoot('lingshu-state-'), 'sync.json'),
      fetch: fetchImpl,
      log: () => {},
    })
    await sync.syncOnce()
    calls.length = 0
    await sync.syncOnce()
    assert.deepEqual(calls, ['GET /api/memory/manifest'])
  } finally {
    await t.close()
  }
})

test('有本机改动时才获取写租约并上传', async () => {
  const t = await startTestServer()
  try {
    const auth = await pairDevice(t, '改动客户端')
    const localRoot = tmpRoot()
    writeFile(path.join(localRoot, 'contextual', 'a.md'), 'v1')
    const calls = []
    const realFetch = globalThis.fetch
    const fetchImpl = (url, init = {}) => {
      const method = init.method ?? 'GET'
      let detail = ''
      if (new URL(url).pathname === '/api/memory/lease') {
        detail = ':' + JSON.parse(init.body ?? '{}').action
      }
      calls.push(`${method} ${new URL(url).pathname}${detail}`)
      return realFetch(url, init)
    }
    const sync = createMemorySync({
      baseUrl: t.baseUrl,
      deviceId: auth.deviceId,
      token: auth.token,
      localRoot,
      stateFile: path.join(tmpRoot('lingshu-state-'), 'sync.json'),
      fetch: fetchImpl,
      log: () => {},
    })
    await sync.syncOnce()
    calls.length = 0
    writeFile(path.join(localRoot, 'contextual', 'a.md'), 'v2')
    await sync.syncOnce()
    assert.deepEqual(calls, [
      'GET /api/memory/manifest',
      'POST /api/memory/lease:acquire',
      'GET /api/memory/manifest',
      'PUT /api/memory/file',
      'POST /api/memory/lease:release',
    ])
  } finally {
    await t.close()
  }
})
