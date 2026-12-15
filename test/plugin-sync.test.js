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
  // 已知插件只给说明与建议，不再替用户确认；未确认前是待确认。
  assert.equal(memory.category, 'pending')
  assert.equal(memory.confirmed, false)
  assert.equal(memory.showSettings, false)
  assert.equal(memory.showPending, true)
  assert.equal(memory.entryId, 'include:furongjun1999-dsh-memory')
  assert.equal(memory.revision, 3)
  assert.equal(memory.fields.find((field) => field.path.join('.') === 'memory.userMessage').value, true)
  assert.equal(memory.fields.find((field) => field.path.join('.') === 'memory.userMessage').enabled, false)
  const token = memory.fields.find((field) => field.path.join('.') === 'env.MDCG_TOKEN')
  assert.equal(token.secret, true)
  assert.equal(token.syncable, false)

  assert.deepEqual(snapshot.summary, { total: 4, builtin: 1, noSync: 1, sync: 0, pending: 2 })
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

  sync.update({ pluginId: '@furongjun1999/dsh-memory', category: 'sync', confirmed: true })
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

  sync.update({ pluginId: '@furongjun1999/dsh-memory', category: 'sync', confirmed: true })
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

test('发布同时写入 syncRoot 与 memoryRoot，读端合并两个根', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const memoryRoot = tmpDir('lingshu-memory-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    memoryRoot,
    profileDir: profile,
    deviceName: '测试机',
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 9000,
  })
  sync.update({
    pluginId: 'dsh-fairy-skin',
    category: 'sync',
    confirmed: true,
    packageSync: { code: true },
  })
  for (const root of [syncRoot, memoryRoot]) {
    const doc = JSON.parse(
      fs.readFileSync(path.join(root, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
    )
    assert.equal(doc.device.id, 'ps_test')
    assert.ok(
      fs.existsSync(
        path.join(root, '_plugin_sync', 'packages', 'ps_test', 'dsh-fairy-skin', 'package.json'),
      ),
    )
  }
  assert.deepEqual(sync.snapshot().publishPaths.sort(), [
    path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_test.json'),
    path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'),
  ].sort())

  // 对端文档只在 memoryRoot（核心端记忆根）也能读到。
  writeJson(path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'windows x64', updatedAt: 1 },
    plugins: {},
  })
  assert.equal(sync.snapshot().peers[0].device.id, 'ps_peer')
})

test('syncRoot 与 memoryRoot 相同时不重复写入', () => {
  const { dir: profile } = makeProfile()
  const root = tmpDir('lingshu-same-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: root,
    memoryRoot: root,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  sync.publish()
  assert.deepEqual(sync.snapshot().publishPaths, [
    path.join(root, '_plugin_sync', 'devices', 'ps_test.json'),
  ])
})

test('v1 已保存值迁移为「已启用」，未勾选的新字段不发布', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const stateDir = tmpDir('lingshu-state-')
  writeJson(path.join(stateDir, 'plugin-sync.json'), {
    version: 1,
    selected: { 'dsh-fairy-skin': { theme: 'light' } },
  })
  const sync = createPluginSync({
    stateDir,
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    now: () => 10_000,
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  const theme = fairy.fields.find((field) => field.path.join('.') === 'theme')
  assert.equal(theme.enabled, true)
  assert.equal(theme.saved, true)
  assert.equal(theme.selected, 'light')
  let doc = JSON.parse(fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'))
  assert.equal(doc.plugins['dsh-fairy-skin'].fields.theme, 'light')

  sync.update({ pluginId: 'dsh-fairy-skin', fields: { theme: { enabled: false } } })
  doc = JSON.parse(fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'))
  assert.equal(doc.plugins['dsh-fairy-skin'].fields.theme, undefined)
})

test('实验性插件固定不同步、不进入选择列表且不可修改', () => {
  const { dir: profile } = makeProfile()
  const pkgFile = path.join(profile, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
  pkg.dependencies['@scope/dsh-experimental-tool'] = '1.0.0'
  pkg.dsh.profile.bundles.push('@scope/dsh-experimental-tool')
  writeJson(pkgFile, pkg)
  writeJson(path.join(profile, 'node_modules', '@scope', 'dsh-experimental-tool', 'package.json'), {
    version: '1.0.0',
  })
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  const plugin = sync.snapshot().plugins.find((item) => item.id === '@scope/dsh-experimental-tool')
  assert.equal(plugin.experimental, true)
  assert.equal(plugin.category, 'no-sync')
  assert.equal(plugin.locked, true)
  assert.throws(
    () => sync.update({ pluginId: '@scope/dsh-experimental-tool', category: 'sync' }),
    /实验性插件/,
  )
})

test('DSH 自带插件可只同步设置，但不能同步代码', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const settings = makeSettings()
  settings.describe = () => [
    ...makeSettings().describe(),
    {
      ns: 'include:deepseek-ai-dsh-base',
      revision: 2,
      schema: {
        type: 'object',
        properties: {
          search: {
            type: 'object',
            properties: { provider: { type: 'string', enum: ['bing', 'ddg'] } },
          },
        },
      },
      value: { search: { provider: 'bing' } },
      secrets: [],
    },
  ]
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
    now: () => 11_000,
  })
  const base = sync.snapshot().plugins.find((plugin) => plugin.id === '@deepseek-ai/dsh-base')
  assert.equal(base.category, 'builtin')
  assert.equal(base.settingsAvailable, true)

  sync.update({ pluginId: '@deepseek-ai/dsh-base', category: 'sync', confirmed: true })
  sync.update({
    pluginId: '@deepseek-ai/dsh-base',
    fields: { 'search.provider': { enabled: true, value: 'ddg' } },
  })
  const updated = sync.snapshot().plugins.find((plugin) => plugin.id === '@deepseek-ai/dsh-base')
  assert.equal(updated.category, 'sync')
  const doc = JSON.parse(fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'))
  assert.equal(doc.plugins['@deepseek-ai/dsh-base'].fields['search.provider'], 'ddg')
  assert.throws(
    () => sync.update({ pluginId: '@deepseek-ai/dsh-base', packageSync: { code: true } }),
    /只能同步设置/,
  )
})

test('没有运行时描述符的已知插件：字段不可编辑、分类待确认', () => {
  const { dir: profile } = makeProfile()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: { describe: () => [], mutate: async () => {} },
  })
  const memory = sync.snapshot().plugins.find((plugin) => plugin.id === '@furongjun1999/dsh-memory')
  assert.equal(memory.category, 'pending')
  assert.equal(memory.confirmed, false)
  assert.equal(memory.settingsAvailable, false)
  assert.ok(memory.fields.length > 0)
  assert.ok(memory.fields.every((field) => field.editable === false))
})

test('清除已保存的同步项：状态与发布文档都移除', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  sync.update({ pluginId: 'dsh-fairy-skin', fields: { theme: { enabled: true, value: 'light' } } })
  let fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.fields.find((field) => field.path[0] === 'theme').saved, true)

  sync.update({ pluginId: 'dsh-fairy-skin', fields: { theme: { clear: true } } })
  fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.fields.find((field) => field.path[0] === 'theme').saved, false)
  const doc = JSON.parse(
    fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
  )
  assert.equal(doc.plugins['dsh-fairy-skin'].fields.theme, undefined)
})

test('嵌套在对象值里的密钥键也会被标记为不可同步', () => {
  const { dir: profile } = makeProfile()
  const settings = {
    describe: () => [
      {
        ns: 'include:fairy-skin',
        revision: 1,
        schema: {
          type: 'object',
          properties: { options: { type: 'object' } },
        },
        value: { options: { apiToken: 'nested-secret' } },
        secrets: [],
      },
    ],
    mutate: async () => {},
  }
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  const options = fairy.fields.find((field) => field.path.join('.') === 'options')
  assert.equal(options.secret, true)
  assert.equal(options.syncable, false)
})

test('发布失败不抛错：设置已保存并返回 warning', () => {
  const { dir: profile } = makeProfile()
  const blocker = path.join(tmpDir('lingshu-blocker-'), 'not-a-dir')
  fs.writeFileSync(blocker, 'x')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: path.join(blocker, 'sync'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  const result = sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  assert.ok(result.warning)
  assert.equal(
    result.plugins.find((plugin) => plugin.id === 'dsh-fairy-skin').category,
    'sync',
  )
})

test('memoryRoot 支持函数：发布时重新解析', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  let memoryRoot = tmpDir('lingshu-memory-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    memoryRoot: () => memoryRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  assert.ok(
    sync.snapshot().publishPaths.includes(
      path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_test.json'),
    ),
  )
  memoryRoot = tmpDir('lingshu-memory-root-')
  sync.publish()
  assert.ok(
    fs.existsSync(path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_test.json')),
  )
})

test('切换分类不丢失已保存的同步项', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  sync.update({ pluginId: 'dsh-fairy-skin', fields: { theme: { enabled: true, value: 'light' } } })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'pending', confirmed: true })

  let fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.category, 'pending')
  const theme = fairy.fields.find((field) => field.path.join('.') === 'theme')
  assert.equal(theme.saved, true)
  assert.equal(theme.enabled, true)

  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.category, 'sync')
  const doc = JSON.parse(
    fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
  )
  assert.equal(doc.plugins['dsh-fairy-skin'].fields.theme, 'light')
})
