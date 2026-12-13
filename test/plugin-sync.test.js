import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createPluginSync, readPatchEntries } from '../lib/plugin-sync.js'

function tmpDir(prefix = 'lingshu-plugin-sync-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function writeJson(file, value) {
  write(file, JSON.stringify(value, null, 2))
}

function makeProfile() {
  const dir = tmpDir('lingshu-profile-')
  const localPlugin = tmpDir('lingshu-local-plugin-')
  writeJson(path.join(localPlugin, 'package.json'), { name: 'dsh-fairy-skin', version: '1.0.0' })
  write(path.join(localPlugin, 'lib', 'index.js'), 'export const index = 1\n')
  write(path.join(localPlugin, 'lib', 'client.js'), 'export const client = 1\n')
  write(path.join(localPlugin, 'src', 'internal.txt'), 'internal\n')
  writeJson(path.join(dir, 'package.json'), {
    name: 'test-profile',
    private: true,
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', 'dsh-fairy-skin', 'dsh-lingshu-sync', '@furongjun1999/dsh-memory'],
      },
    },
    dependencies: {
      '@deepseek-ai/dsh-base': '0.3.0',
      'dsh-fairy-skin': `link:${localPlugin.replaceAll('\\', '/')}`,
      'dsh-lingshu-sync': 'github:coollcat/dsh-lingshu-sync',
      '@furongjun1999/dsh-memory': '0.12.0',
    },
  })
  write(
    path.join(dir, 'cordis.patch.yml'),
    [
      '- id: fairy-skin',
      '  name: "dsh-fairy-skin"',
      '  config:',
      '    theme: dark',
      '- id: furongjun1999-dsh-memory',
      '  name: "@furongjun1999/dsh-memory"',
      '  config:',
      '    serverName: lingshu',
      '',
    ].join('\n'),
  )
  writeJson(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh-base', 'package.json'), { version: '0.3.0' })
  writeJson(path.join(dir, 'node_modules', 'dsh-fairy-skin', 'package.json'), { version: '1.0.0' })
  writeJson(path.join(dir, 'node_modules', 'dsh-lingshu-sync', 'package.json'), { version: '1.2.0' })
  writeJson(path.join(dir, 'node_modules', '@furongjun1999', 'dsh-memory', 'package.json'), {
    version: '0.12.0',
  })
  write(
    path.join(dir, 'node_modules', '@furongjun1999', 'dsh-memory', 'cordis.patch.yml'),
    ["- insert:", "    - id: furongjun1999-dsh-memory", "      name: '@furongjun1999/dsh-memory'", ''].join('\n'),
  )
  write(
    path.join(dir, 'node_modules', 'dsh-fairy-skin', 'cordis.patch.yml'),
    ['- id: fairy-skin', "  name: 'dsh-fairy-skin'", ''].join('\n'),
  )
  return { dir, localPlugin }
}

function makeSettings() {
  const mutations = []
  const descriptors = [
    {
      ns: 'include:furongjun1999-dsh-memory',
      revision: 3,
      schema: {
        type: 'object',
        properties: {
          serverName: { type: 'string' },
          tools: { type: 'string', enum: ['core', 'brain', 'all'] },
          memory: {
            type: 'object',
            properties: {
              userMessage: { type: 'boolean' },
              importance: { type: 'number' },
            },
          },
          env: {
            type: 'object',
            properties: {
              MDCG_TOKEN: { type: 'string' },
            },
          },
        },
      },
      value: {
        serverName: 'lingshu',
        tools: 'core',
        memory: { userMessage: true, importance: 0.6 },
        env: { MDCG_TOKEN: { path: ['env', 'MDCG_TOKEN'], set: true } },
      },
      secrets: [{ path: ['env', 'MDCG_TOKEN'], set: true }],
    },
    {
      ns: 'include:fairy-skin',
      revision: 7,
      schema: {
        type: 'object',
        properties: {
          theme: { type: 'string', enum: ['light', 'dark'] },
          mapProvider: { type: 'string' },
        },
      },
      value: { theme: 'dark', mapProvider: 'amap' },
      secrets: [],
    },
  ]
  return {
    mutations,
    describe: () => descriptors,
    mutate: async (ns, ops, revision) => mutations.push({ ns, ops, revision }),
  }
}

test('readPatchEntries 解析 profile 的 id/name', () => {
  const { dir: profile } = makeProfile()
  const entries = readPatchEntries(profile)
  assert.deepEqual(entries, [
    { id: 'fairy-skin', name: 'dsh-fairy-skin' },
    { id: 'furongjun1999-dsh-memory', name: '@furongjun1999/dsh-memory' },
  ])
})

test('插件分类：自带/不同步/需同步/待确认，且不猜测', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const settings = makeSettings()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceName: '测试机',
    deviceId: 'ps_test',
    settings,
    now: () => 1000,
  })
  const snapshot = sync.snapshot()
  const byId = Object.fromEntries(snapshot.plugins.map((plugin) => [plugin.id, plugin]))

  assert.equal(byId['@deepseek-ai/dsh-base'].category, 'builtin')
  assert.equal(byId['@deepseek-ai/dsh-base'].confirmed, true)
  assert.equal(byId['@deepseek-ai/dsh-base'].showSettings, false)

  assert.equal(byId['dsh-lingshu-sync'].category, 'no-sync')
  assert.equal(byId['dsh-lingshu-sync'].showSettings, false)

  assert.equal(byId['dsh-fairy-skin'].category, 'pending')
  assert.equal(byId['dsh-fairy-skin'].confirmed, false)
  assert.equal(byId['dsh-fairy-skin'].showPending, true)
  assert.equal(byId['dsh-fairy-skin'].showSettings, false)

  const memory = byId['@furongjun1999/dsh-memory']
  assert.equal(memory.category, 'sync')
  assert.equal(memory.showSettings, true)
  assert.equal(memory.entryId, 'include:furongjun1999-dsh-memory')
  assert.equal(memory.revision, 3)
  assert.equal(memory.fields.find((field) => field.path.join('.') === 'memory.userMessage').value, true)
  const token = memory.fields.find((field) => field.path.join('.') === 'env.MDCG_TOKEN')
  assert.equal(token.secret, true)
  assert.equal(token.syncable, false)

  assert.deepEqual(snapshot.summary, { total: 4, builtin: 1, noSync: 1, sync: 1, pending: 1 })
})

test('确认分类后发布到记忆根；其他设备文档可读', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const stateDir = tmpDir('lingshu-state-')
  const settings = makeSettings()
  const sync = createPluginSync({
    stateDir,
    syncRoot,
    profileDir: profile,
    deviceName: '测试机',
    deviceId: 'ps_test',
    settings,
    now: () => 2000,
  })

  const updated = sync.update({
    pluginId: 'dsh-fairy-skin',
    category: 'sync',
    confirmed: true,
    values: { theme: 'light' },
  })
  const fairy = updated.plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.category, 'sync')
  assert.equal(fairy.categorySource, 'manual')
  assert.equal(fairy.confirmed, true)
  assert.equal(fairy.showSettings, true)

  const published = JSON.parse(
    fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
  )
  assert.equal(published.device.name, '测试机')
  assert.equal(published.plugins['dsh-fairy-skin'].category, 'sync')
  assert.equal(published.plugins['dsh-fairy-skin'].fields.theme, 'light')
  assert.equal(published.plugins['@furongjun1999/dsh-memory'].fields['env.MDCG_TOKEN'], undefined)

  // 另一台设备的发布文档（单独写者，不会与本机冲突）。
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 3000 },
    plugins: {
      '@furongjun1999/dsh-memory': {
        category: 'sync',
        confirmed: true,
        fields: { 'memory.userMessage': false },
      },
    },
  })
  const peers = sync.snapshot().peers
  assert.equal(peers.length, 1)
  assert.equal(peers[0].device.name, '对端机')
})

test('应用对端配置：只允许非密钥字段，并带 revision', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const settings = makeSettings()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceName: '测试机',
    deviceId: 'ps_test',
    settings,
    now: () => 4000,
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 3000 },
    plugins: {
      '@furongjun1999/dsh-memory': {
        category: 'sync',
        confirmed: true,
        fields: { 'memory.userMessage': false, 'env.MDCG_TOKEN': 'leaked' },
      },
      'dsh-lingshu-sync': { category: 'no-sync', confirmed: true, fields: {} },
    },
  })

  const result = await sync.apply({
    pluginId: '@furongjun1999/dsh-memory',
    fromDeviceId: 'ps_peer',
  })
  assert.deepEqual(result.applied, ['memory.userMessage'])
  assert.equal(settings.mutations.length, 1)
  assert.equal(settings.mutations[0].ns, 'include:furongjun1999-dsh-memory')
  assert.equal(settings.mutations[0].revision, 3)
  assert.deepEqual(settings.mutations[0].ops, [
    { op: 'set', path: ['memory', 'userMessage'], value: false },
  ])

  await assert.rejects(
    sync.apply({ pluginId: 'dsh-lingshu-sync', fromDeviceId: 'ps_peer' }),
    /找不到|不是「需同步」/,
  )
})

test('多客户端：每个设备只写自己的发布文档', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const settings = makeSettings()
  const options = { profileDir: profile, settings, now: () => 5000 }
  const a = createPluginSync({ ...options, stateDir: tmpDir('lingshu-state-a-'), syncRoot, deviceId: 'ps_a', deviceName: 'A' })
  const b = createPluginSync({ ...options, stateDir: tmpDir('lingshu-state-b-'), syncRoot, deviceId: 'ps_b', deviceName: 'B' })
  a.publish()
  b.publish()

  const files = fs.readdirSync(path.join(syncRoot, '_plugin_sync', 'devices')).sort()
  assert.deepEqual(files, ['ps_a.json', 'ps_b.json'])
  assert.equal(a.snapshot().peers[0].device.id, 'ps_b')
  assert.equal(b.snapshot().peers[0].device.id, 'ps_a')
})

test('对端推送的更新需用户确认：pending 提示，应用后消失', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings: makeSettings(),
    now: () => 5500,
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      '@furongjun1999/dsh-memory': {
        name: '@furongjun1999/dsh-memory',
        category: 'sync',
        confirmed: true,
        fields: { 'memory.userMessage': false },
      },
      'dsh-lingshu-sync': { category: 'no-sync', confirmed: true, fields: {} },
    },
  })

  const pending = sync.snapshot().pending
  assert.equal(pending.length, 1)
  assert.equal(pending[0].pluginId, '@furongjun1999/dsh-memory')
  assert.equal(pending[0].deviceName, '对端机')
  assert.equal(pending[0].installed, true)
  assert.deepEqual(pending[0].fields, ['memory.userMessage'])

  await sync.apply({ pluginId: '@furongjun1999/dsh-memory', fromDeviceId: 'ps_peer' })
  assert.equal(sync.snapshot().pending.length, 0)
})

test('插件来源：本地 link 插件标记为 local 并估算包大小', () => {
  const { dir: profile } = makeProfile()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 6000,
  })
  const fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.source.kind, 'local')
  assert.ok(fairy.packageSync.estimate.files >= 2)
  assert.ok(fairy.packageSync.estimate.bytes > 0)
})

test('本地插件可点对点发布代码包，按 include 过滤', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 7000,
  })
  sync.update({
    pluginId: 'dsh-fairy-skin',
    category: 'sync',
    confirmed: true,
    packageSync: { code: true, include: ['lib', 'package.json'] },
  })
  const doc = JSON.parse(
    fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
  )
  const pkg = doc.plugins['dsh-fairy-skin'].package
  assert.equal(pkg.files, 3)
  assert.ok(pkg.manifest.every((entry) => entry.path === 'package.json' || entry.path.startsWith('lib/')))
  assert.ok(
    fs.existsSync(
      path.join(syncRoot, '_plugin_sync', 'packages', 'ps_test', 'dsh-fairy-skin', 'lib', 'index.js'),
    ),
  )
})

test('安装对端插件包：校验哈希、备份旧目录并更新 profile 依赖', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 8000,
  })
  const files = {
    'package.json': JSON.stringify({ name: 'dsh-fairy-skin', version: '9.9.9' }),
    'lib/index.js': 'export const peer = 1\n',
  }
  const manifest = Object.entries(files).map(([file, content]) => ({
    path: file,
    size: Buffer.byteLength(content),
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
  }))
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      'dsh-fairy-skin': {
        category: 'sync',
        confirmed: true,
        fields: {},
        package: { files: manifest.length, bytes: 100, manifest },
      },
    },
  })
  for (const [file, content] of Object.entries(files)) {
    write(path.join(syncRoot, '_plugin_sync', 'packages', 'ps_peer', 'dsh-fairy-skin', ...file.split('/')), content)
  }

  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const pending = sync.snapshot().pending
  assert.equal(pending.length, 1)
  assert.equal(pending[0].hasPackage, true)

  const result = await sync.applyPackage({ pluginId: 'dsh-fairy-skin', fromDeviceId: 'ps_peer' })
  assert.equal(result.files, 2)
  assert.equal(result.needsRestart, true)
  assert.ok(result.backup)
  assert.equal(
    fs.readFileSync(path.join(profile, 'node_modules', 'dsh-fairy-skin', 'lib', 'index.js'), 'utf8'),
    files['lib/index.js'],
  )
  const pkg = JSON.parse(fs.readFileSync(path.join(profile, 'package.json'), 'utf8'))
  assert.match(pkg.dependencies['dsh-fairy-skin'], /^file:/)
  assert.ok(pkg.dsh.profile.bundles.includes('dsh-fairy-skin'))
  assert.equal(sync.snapshot().pending.length, 0)
})

test('重置：清除分类/已选/已见记录，回到待确认', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const stateDir = tmpDir('lingshu-state-')
  const sync = createPluginSync({
    stateDir,
    syncRoot,
    profileDir: profile,
    deviceName: '测试机',
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 2000,
  })
  sync.update({
    pluginId: 'dsh-fairy-skin',
    category: 'sync',
    confirmed: true,
    values: { theme: 'light' },
  })
  assert.equal(
    sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin').categorySource,
    'manual',
  )
  const after = sync.reset({ pluginId: 'dsh-fairy-skin' })
  assert.notEqual(
    after.plugins.find((plugin) => plugin.id === 'dsh-fairy-skin').categorySource,
    'manual',
  )

  sync.update({ pluginId: '@furongjun1999/dsh-memory', category: 'no-sync', confirmed: true })
  sync.reset()
  assert.ok(sync.snapshot().plugins.every((plugin) => plugin.categorySource !== 'manual'))
})
