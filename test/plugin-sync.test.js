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
    /找不到|不是「需同步」|没有发布/,
  )

  // 应用后本机也重新发布，其他设备能看到收敛后的值。
  const doc = JSON.parse(
    fs.readFileSync(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_test.json'), 'utf8'),
  )
  assert.equal(doc.plugins['@furongjun1999/dsh-memory'].fields['memory.userMessage'], false)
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

test('schemastery 信封 schema（真实 settings.describe 形状）能展开字段', () => {
  const { dir: profile } = makeProfile()
  const settings = makeSettings()
  settings.describe = () => [
    {
      ns: 'include:fairy-skin',
      revision: 7,
      schema: {
        uid: 21,
        refs: {
          2: { type: 'string', meta: { description: '主题', default: 'dark' } },
          3: { type: 'union', meta: {}, list: [5, 7] },
          5: { type: 'const', meta: { required: true }, value: 'light' },
          7: { type: 'const', meta: { required: true }, value: 'dark' },
          10: { type: 'number', meta: { min: 0, max: 1 } },
          11: { type: 'string', meta: {} },
          12: { type: 'array', meta: { default: [] }, inner: 11 },
          13: { type: 'string', meta: {} },
          14: { type: 'dict', meta: { default: {} }, inner: 13 },
          15: { type: 'string', meta: { role: 'secret' } },
          16: { type: 'boolean', meta: {} },
          17: { type: 'object', meta: { default: {} }, dict: { enabled: 16 } },
          18: { type: 'any', meta: {} },
          30: { type: 'boolean', meta: {} },
          31: { type: 'number', meta: {} },
          32: { type: 'union', meta: { default: 10 }, list: [30, 31] },
          21: {
            type: 'object',
            meta: { default: {} },
            dict: {
              theme: 2,
              mode: 3,
              count: 10,
              list: 12,
              map: 14,
              apiToken: 15,
              nested: 17,
              any: 18,
              turnReminder: 32,
            },
          },
        },
      },
      value: {
        theme: 'dark',
        mode: 'light',
        count: 0.5,
        list: ['a'],
        map: { k: 'v' },
        nested: { enabled: true },
        any: null,
        turnReminder: 10,
      },
      secrets: [{ path: ['apiToken'], set: true }],
    },
  ]
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  assert.equal(fairy.settingsAvailable, true)
  const fields = new Map(fairy.fields.map((field) => [field.path.join('.'), field]))
  assert.equal(fields.get('theme').type, 'string')
  assert.equal(fields.get('theme').label, '主题')
  assert.equal(fields.get('theme').value, 'dark')
  assert.equal(fields.get('mode').type, 'select')
  assert.deepEqual(fields.get('mode').options, ['light', 'dark'])
  assert.equal(fields.get('count').type, 'number')
  assert.equal(fields.get('count').min, 0)
  assert.equal(fields.get('count').max, 1)
  assert.equal(fields.get('list').type, 'array')
  assert.deepEqual(fields.get('list').value, ['a'])
  assert.equal(fields.get('map').type, 'object')
  assert.equal(fields.get('nested.enabled').type, 'boolean')
  assert.equal(fields.get('nested.enabled').value, true)
  assert.equal(fields.get('apiToken').secret, true)
  assert.equal(fields.get('apiToken').syncable, false)
  assert.equal(fields.get('any').type, 'object')
  // 布尔/数字混合 union 按 JSON 编辑，保存时由客户端还原类型。
  assert.equal(fields.get('turnReminder').type, 'object')
  assert.equal(fields.get('turnReminder').value, 10)
})

test('update 校验失败时不留下半更新状态', () => {
  const { dir: profile } = makeProfile()
  const stateDir = tmpDir('lingshu-state-')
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
    stateDir,
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  sync.update({ pluginId: '@deepseek-ai/dsh-base', category: 'sync', confirmed: true })
  sync.update({
    pluginId: '@deepseek-ai/dsh-base',
    fields: { 'search.provider': { enabled: true, value: 'bing' } },
  })
  const stateFile = path.join(stateDir, 'plugin-sync.json')
  const before = fs.readFileSync(stateFile, 'utf8')
  assert.throws(
    () =>
      sync.update({
        pluginId: '@deepseek-ai/dsh-base',
        category: 'no-sync',
        fields: { 'search.provider': { enabled: false, value: 'ddg' } },
        packageSync: { code: true },
      }),
    /只能同步设置/,
  )
  const base = sync.snapshot().plugins.find((plugin) => plugin.id === '@deepseek-ai/dsh-base')
  assert.equal(base.category, 'sync')
  assert.equal(base.packageSync.code, false)
  const provider = base.fields.find((field) => field.path.join('.') === 'search.provider')
  assert.equal(provider.enabled, true)
  assert.equal(provider.selected, 'bing')
  assert.equal(fs.readFileSync(stateFile, 'utf8'), before)
})

test('schemastery schema：已知插件保留 KNOWN_PLUGINS 的 label/type/options', () => {
  const { dir: profile } = makeProfile()
  const settings = makeSettings()
  settings.describe = () => [
    {
      ns: 'include:furongjun1999-dsh-memory',
      revision: 3,
      schema: {
        uid: 'root',
        refs: {
          root: {
            type: 'object',
            dict: {
              serverName: 's',
              tools: 't',
              memory: {
                type: 'object',
                dict: { userMessage: { type: 'boolean' } },
              },
            },
          },
          s: { type: 'string', meta: { description: 'schema 名称' } },
          t: {
            type: 'union',
            list: [
              { type: 'const', value: 'core' },
              { type: 'const', value: 'brain' },
            ],
          },
        },
      },
      value: { serverName: 'lingshu', tools: 'core', memory: { userMessage: true } },
      secrets: [],
    },
  ]
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  const memory = sync.snapshot().plugins.find((plugin) => plugin.id === '@furongjun1999/dsh-memory')
  assert.equal(memory.settingsAvailable, true)
  const fields = new Map(memory.fields.map((field) => [field.path.join('.'), field]))
  assert.equal(fields.get('serverName').label, '工具命名空间')
  assert.equal(fields.get('serverName').type, 'string')
  assert.equal(fields.get('serverName').value, 'lingshu')
  assert.equal(fields.get('tools').label, '工具集合')
  assert.equal(fields.get('tools').type, 'select')
  assert.deepEqual(fields.get('tools').options, ['core', 'brain', 'all'])
  assert.equal(fields.get('memory.userMessage').label, '自动记忆用户消息')
  assert.equal(fields.get('memory.userMessage').type, 'boolean')
  assert.equal(fields.get('memory.userMessage').value, true)
})

test('schemastery schema：transform/intersect、循环引用、const 与 meta.role=secret', () => {
  const { dir: profile } = makeProfile()
  const settings = {
    describe: () => [
      {
        ns: 'include:fairy-skin',
        revision: 8,
        schema: {
          uid: '1',
          refs: {
            1: {
              type: 'object',
              dict: {
                wrapped: { type: 'transform', inner: '2' },
                merged: { type: 'intersect', list: ['3', '4'] },
                cyclic: '1',
                signing: { type: 'string', meta: { role: 'secret', description: '签名材料' } },
                fixed: { type: 'const', value: 42 },
                flags: { type: 'array', inner: '2' },
              },
            },
            2: { type: 'number', meta: { description: '数值', min: 1, max: 9 } },
            3: { type: 'object', dict: { left: { type: 'boolean' } } },
            4: { type: 'object', dict: { right: { type: 'string', meta: { description: '右项' } } } },
          },
        },
        value: {},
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
  const fields = new Map(fairy.fields.map((field) => [field.path.join('.'), field]))
  assert.equal(fields.get('wrapped').type, 'number')
  assert.equal(fields.get('wrapped').label, '数值')
  assert.equal(fields.get('wrapped').min, 1)
  assert.equal(fields.get('wrapped').max, 9)
  assert.equal(fields.get('merged.left').type, 'boolean')
  assert.equal(fields.get('merged.right').label, '右项')
  assert.equal(fields.get('cyclic').type, 'object')
  assert.equal(fields.get('signing').secret, true)
  assert.equal(fields.get('signing').syncable, false)
  assert.equal(fields.get('fixed').type, 'select')
  assert.deepEqual(fields.get('fixed').options, [42])
  assert.equal(fields.get('flags').type, 'array')
})

test('应用对端配置：值中含密钥形状键时跳过该字段', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const mutations = []
  const settings = {
    describe: () => [
      {
        ns: 'include:fairy-skin',
        revision: 5,
        schema: {
          type: 'object',
          properties: {
            theme: { type: 'string', enum: ['light', 'dark'] },
            extra: { type: 'object' },
          },
        },
        value: { theme: 'dark', extra: { label: 'ok' } },
        secrets: [],
      },
    ],
    mutate: async (...args) => mutations.push(args),
  }
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      'dsh-fairy-skin': {
        name: 'dsh-fairy-skin',
        category: 'sync',
        confirmed: true,
        fields: { theme: 'light', extra: { apiToken: 'leaked' } },
      },
    },
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const result = await sync.apply({ pluginId: 'dsh-fairy-skin', fromDeviceId: 'ps_peer' })
  assert.deepEqual(result.applied, ['theme'])
  assert.equal(mutations.length, 1)
  assert.deepEqual(mutations[0][1], [{ op: 'set', path: ['theme'], value: 'light' }])
})

test('应用配置：发布失败不掩盖已应用事实并返回 warning', async () => {
  const { dir: profile } = makeProfile()
  const blocker = path.join(tmpDir('lingshu-blocker-'), 'not-a-dir')
  fs.writeFileSync(blocker, 'x')
  const memoryRoot = tmpDir('lingshu-memory-root-')
  const syncRoot = path.join(blocker, 'sync')
  const settings = makeSettings()
  writeJson(path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      '@furongjun1999/dsh-memory': {
        name: '@furongjun1999/dsh-memory',
        category: 'sync',
        confirmed: true,
        fields: { 'memory.userMessage': false },
      },
    },
  })
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    memoryRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
  })
  sync.update({ pluginId: '@furongjun1999/dsh-memory', category: 'sync', confirmed: true })
  const result = await sync.apply({
    pluginId: '@furongjun1999/dsh-memory',
    fromDeviceId: 'ps_peer',
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.applied, ['memory.userMessage'])
  assert.ok(result.warning)
  assert.equal(settings.mutations.length, 1)
})

test('包估算只为本地或已开启代码同步的插件计算，保持 estimate 形状', () => {
  const { dir: profile } = makeProfile()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  const snapshot = sync.snapshot()
  const byId = Object.fromEntries(snapshot.plugins.map((plugin) => [plugin.id, plugin]))
  for (const id of ['@deepseek-ai/dsh-base', 'dsh-lingshu-sync', '@furongjun1999/dsh-memory']) {
    assert.deepEqual(byId[id].packageSync.estimate, { files: 0, bytes: 0, root: null })
  }
  const local = byId['dsh-fairy-skin']
  assert.deepEqual(Object.keys(local.packageSync.estimate).sort(), ['bytes', 'files', 'root'])
  assert.ok(local.packageSync.estimate.files > 0)
  assert.ok(local.packageSync.estimate.bytes > 0)
})

test('多个同步根的对端文档按 updatedAt 取最新', () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const memoryRoot = tmpDir('lingshu-memory-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    memoryRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings: makeSettings(),
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', updatedAt: 2000 },
    plugins: {},
  })
  writeJson(path.join(memoryRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', updatedAt: 1000 },
    plugins: {},
  })
  const peers = sync.snapshot().peers
  assert.equal(peers.length, 1)
  assert.equal(peers[0].device.updatedAt, 2000)
})

test('只应用部分字段时其余更新仍保持待确认', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const settings = makeSettings()
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings,
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', updatedAt: 1 },
    plugins: {
      '@furongjun1999/dsh-memory': {
        name: '@furongjun1999/dsh-memory',
        category: 'sync',
        confirmed: true,
        fields: { serverName: 'peer-server', tools: 'all' },
      },
    },
  })
  sync.update({ pluginId: '@furongjun1999/dsh-memory', category: 'sync', confirmed: true })
  assert.equal(sync.snapshot().pending.length, 1)

  const first = await sync.apply({
    pluginId: '@furongjun1999/dsh-memory',
    fromDeviceId: 'ps_peer',
    paths: ['serverName'],
  })
  assert.deepEqual(first.applied, ['serverName'])
  assert.equal(sync.snapshot().pending.length, 1, '未应用的 tools 仍应提示待确认')

  const second = await sync.apply({
    pluginId: '@furongjun1999/dsh-memory',
    fromDeviceId: 'ps_peer',
    paths: ['tools'],
  })
  assert.deepEqual(second.applied, ['tools'])
  assert.equal(sync.snapshot().pending.length, 0)
  assert.equal(settings.mutations.length, 2)

  // 对端之后只新增一个字段：此前整份应用过，再应用新字段后应重新收敛。
  const peerFile = path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json')
  const peer = JSON.parse(fs.readFileSync(peerFile, 'utf8'))
  peer.plugins['@furongjun1999/dsh-memory'].fields['memory.importance'] = 0.9
  writeJson(peerFile, peer)
  assert.equal(sync.snapshot().pending.length, 1, '对端新增字段应提示待确认')
  await sync.apply({
    pluginId: '@furongjun1999/dsh-memory',
    fromDeviceId: 'ps_peer',
    paths: ['memory.importance'],
  })
  assert.equal(sync.snapshot().pending.length, 0)
  assert.equal(settings.mutations.length, 3)
})

test('插件包超限时保存返回 warning 而不是静默成功', () => {
  const { dir: profile, localPlugin } = makeProfile()
  const big = path.join(localPlugin, 'big.bin')
  fs.writeFileSync(big, '')
  fs.truncateSync(big, 33 * 1024 * 1024)
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings: makeSettings(),
  })
  const result = sync.update({
    pluginId: 'dsh-fairy-skin',
    category: 'sync',
    confirmed: true,
    packageSync: { code: true },
  })
  assert.ok(result.warning, '包超限应返回 warning')
  assert.match(result.warning, /插件包/)
  assert.equal(result.plugins.find((plugin) => plugin.id === 'dsh-fairy-skin').category, 'sync')
})

test('非法设备 id 的发布文档被忽略，applyPackage 拒绝越界来源', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings: makeSettings(),
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'evil.json'), {
    version: 1,
    device: { id: '../..', name: '坏设备', updatedAt: 1 },
    plugins: {
      'dsh-fairy-skin': { category: 'sync', confirmed: true, fields: { theme: 'light' } },
    },
  })
  assert.equal(sync.snapshot().peers.length, 0)
  await assert.rejects(
    () => sync.applyPackage({ pluginId: 'dsh-fairy-skin', fromDeviceId: '../..' }),
    /来源设备 id 不合法/,
  )
})

test('IM 与 mmx 固定为不同步，不能被手动改为需同步', () => {
  const { dir: profile } = makeProfile()
  const packageFile = path.join(profile, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
  pkg.dependencies['@xmanrui/dsh-im'] = '5.11.0'
  pkg.dependencies['dsh-subagent-mmx'] = '1.0.1'
  pkg.dsh.profile.bundles.push('@xmanrui/dsh-im', 'dsh-subagent-mmx')
  writeJson(packageFile, pkg)
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  const byId = new Map(sync.snapshot().plugins.map((plugin) => [plugin.id, plugin]))
  for (const id of ['@xmanrui/dsh-im', 'dsh-subagent-mmx']) {
    assert.equal(byId.get(id).category, 'no-sync')
    assert.equal(byId.get(id).confirmed, true)
    assert.equal(byId.get(id).locked, true)
  }
  assert.throws(
    () => sync.update({ pluginId: '@xmanrui/dsh-im', category: 'sync', confirmed: true }),
    /固定为不同步/,
  )
})

test('对端需同步但本机未安装的 npm 插件进入 installable，可确认安装', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const stateDir = tmpDir('lingshu-state-')
  const calls = []
  const sync = createPluginSync({
    stateDir,
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    deviceName: '测试机',
    settings: makeSettings(),
    now: () => 9000,
    getPluginManager: () => ({
      installBundle: async (spec, options) => {
        calls.push({ spec, options })
        return { application: 'applied', packageResult: { output: 'installed' } }
      },
    }),
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      'dsh-better-sidebar': {
        name: 'dsh-better-sidebar',
        version: '0.37.0',
        category: 'sync',
        confirmed: true,
        fields: { autoOpenSubagent: true },
      },
      '@local/dsh-output-spec': {
        name: '@local/dsh-output-spec',
        version: '0.2.0',
        category: 'sync',
        confirmed: true,
        fields: {},
      },
      '@xmanrui/dsh-im': {
        name: '@xmanrui/dsh-im',
        version: '5.11.0',
        category: 'sync',
        confirmed: true,
        fields: {},
      },
    },
  })
  const installable = sync.snapshot().installable
  assert.deepEqual(installable.map((item) => item.pluginId), ['dsh-better-sidebar'])
  assert.equal(installable[0].version, '0.37.0')
  assert.deepEqual(installable[0].fields, ['autoOpenSubagent'])
  assert.equal(sync.snapshot().pending.length, 0)
  const result = await sync.install({ pluginId: 'dsh-better-sidebar', fromDeviceId: 'ps_peer' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].spec, 'dsh-better-sidebar@0.37.0')
  assert.equal(result.ok, true)
  assert.equal(result.version, '0.37.0')
  assert.equal(result.needsRestart, false)
  const state = JSON.parse(fs.readFileSync(path.join(stateDir, 'plugin-sync.json'), 'utf8'))
  assert.equal(state.categories['dsh-better-sidebar'].category, 'sync')
  await assert.rejects(
    () => sync.install({ pluginId: '@xmanrui/dsh-im', fromDeviceId: 'ps_peer' }),
    /固定策略不同步|不同步/, 
  )
})

test('没有插件管理器时安装缺失 npm 插件给出明确错误', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 1 },
    plugins: {
      'dsh-better-sidebar': {
        name: 'dsh-better-sidebar',
        version: '0.37.0',
        category: 'sync',
        confirmed: true,
        fields: {},
      },
    },
  })
  await assert.rejects(
    () => sync.install({ pluginId: 'dsh-better-sidebar', fromDeviceId: 'ps_peer' }),
    /未提供插件管理器/,
  )
})

test('applyPackage 持久化待重启清单，ackRestart 清除', async () => {
  const { dir: profile } = makeProfile()
  const syncRoot = tmpDir('lingshu-sync-root-')
  const stateDir = tmpDir('lingshu-state-')
  const sync = createPluginSync({
    stateDir,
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
        name: 'dsh-fairy-skin',
        version: '9.9.9',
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
  await sync.applyPackage({ pluginId: 'dsh-fairy-skin', fromDeviceId: 'ps_peer' })
  const restart = sync.snapshot().pendingRestart
  assert.equal(restart.length, 1)
  assert.equal(restart[0].pluginId, 'dsh-fairy-skin')
  assert.equal(restart[0].version, '9.9.9')
  assert.equal(restart[0].reason, 'package')
  const reopened = createPluginSync({
    stateDir,
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
  })
  assert.equal(reopened.snapshot().pendingRestart.length, 1)
  const acked = reopened.ackRestart({ pluginId: 'dsh-fairy-skin' })
  assert.equal(acked.pendingRestart.length, 0)
  const state = JSON.parse(fs.readFileSync(path.join(stateDir, 'plugin-sync.json'), 'utf8'))
  assert.equal(state.pendingRestart.length, 0)
})

function makeCredentialService(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    service: {
      resolve: async (ref) => (values.get(ref) ? { value: values.get(ref) } : undefined),
      set: async (ref, value) => { values.set(ref, value) },
      unset: async (ref) => { values.delete(ref) },
    },
  }
}

function addProfilePlugin(dir, name, version = '1.0.0') {
  const file = path.join(dir, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
  pkg.dependencies[name] = version
  if (!pkg.dsh.profile.bundles.includes(name)) pkg.dsh.profile.bundles.push(name)
  writeJson(file, pkg)
}

test('插件自有设置与地图/余额 Key 可同步，客户端快照不泄露密钥', async () => {
  const { dir: profile } = makeProfile()
  const dshHome = tmpDir('lingshu-dsh-home-')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), {
    motion: 'full',
    mapProvider: 'amap',
  })
  const creds = makeCredentialService({ AMAP_API_KEY: 'amap-secret', OPENCODE_GO_API_KEY: 'oc-secret' })
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds.service,
  })
  await sync.refresh()
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const snap = sync.snapshot()
  const fairy = snap.plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  const fields = new Map(fairy.fields.map((field) => [field.path.join('.'), field]))
  assert.equal(fields.get('storage.motion').selected, 'full')
  assert.equal(fields.get('storage.motion').enabled, true)
  assert.equal(fields.get('storage.mapProvider').selected, 'amap')
  assert.equal(fields.get('credential.AMAP_API_KEY').hasValue, true)
  assert.equal(fields.get('credential.AMAP_API_KEY').selected, null)
  assert.equal(fields.get('credential.TENCENT_MAP_KEY').hasValue, false)
  const text = JSON.stringify(snap)
  assert.ok(!text.includes('amap-secret'))
  assert.ok(!text.includes('oc-secret'))
  const doc = JSON.parse(fs.readFileSync(sync.snapshot().publishPath, 'utf8'))
  const published = doc.plugins['dsh-fairy-skin'].fields
  assert.equal(published['storage.motion'], 'full')
  assert.equal(published['storage.mapProvider'], 'amap')
  assert.equal(published['credential.AMAP_API_KEY'], 'amap-secret')
  assert.equal(published['credential.OPENCODE_GO_API_KEY'], 'oc-secret')
  assert.equal(published['credential.TENCENT_MAP_KEY'], undefined)
})

test('Fairy 设置与 Key 可应用到本机，保留其他设置并跳过非法值', async () => {
  const { dir: profile } = makeProfile()
  const dshHome = tmpDir('lingshu-dsh-home-')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), {
    motion: 'full',
    customKeep: 'yes',
  })
  const creds = makeCredentialService({})
  const syncRoot = tmpDir('lingshu-sync-root-')
  writeJson(path.join(syncRoot, '_plugin_sync', 'devices', 'ps_peer.json'), {
    version: 1,
    device: { id: 'ps_peer', name: '对端机', platform: 'linux x64', updatedAt: 2 },
    plugins: {
      'dsh-fairy-skin': {
        name: 'dsh-fairy-skin',
        category: 'sync',
        confirmed: true,
        fields: {
          'storage.motion': 'low',
          'storage.mapProvider': 'tencent',
          'storage.mapTimeoutMs': 999999,
          'storage.bogus': 'ignored',
          'credential.AMAP_API_KEY': 'peer-amap-key',
          'credential.OPENCODE_GO_API_KEY': 'peer-oc-key',
          'credential.TENCENT_MAP_KEY': { nested: 'bad' },
        },
      },
    },
  })
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds.service,
  })
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  const result = await sync.apply({ pluginId: 'dsh-fairy-skin', fromDeviceId: 'ps_peer' })
  assert.ok(result.applied.includes('storage.motion'))
  assert.ok(result.applied.includes('storage.mapProvider'))
  assert.ok(result.applied.includes('credential.AMAP_API_KEY'))
  assert.ok(!result.applied.includes('storage.mapTimeoutMs'))
  assert.ok(!result.applied.includes('credential.TENCENT_MAP_KEY'))
  const settings = JSON.parse(fs.readFileSync(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), 'utf8'))
  assert.equal(settings.motion, 'low')
  assert.equal(settings.mapProvider, 'tencent')
  assert.equal(settings.customKeep, 'yes')
  assert.equal(settings['storage.bogus'], undefined)
  assert.equal(creds.values.get('AMAP_API_KEY'), 'peer-amap-key')
  assert.equal(creds.values.get('OPENCODE_GO_API_KEY'), 'peer-oc-key')
  assert.equal(creds.values.has('TENCENT_MAP_KEY'), false)
  const fairy = sync.snapshot().plugins.find((plugin) => plugin.id === 'dsh-fairy-skin')
  const amap = fairy.fields.find((field) => field.path.join('.') === 'credential.AMAP_API_KEY')
  assert.equal(amap.hasValue, true)
  assert.equal(amap.selected, null)
  assert.ok(!JSON.stringify(sync.snapshot()).includes('peer-amap-key'))
})

test('搜索插件 API Key 按白名单同步，未知凭据不会发布', async () => {
  const { dir: profile } = makeProfile()
  addProfilePlugin(profile, 'dsh-free-search')
  const dshHome = tmpDir('lingshu-dsh-home-')
  const creds = makeCredentialService({ TAVILY_API_KEY: 'tvly-secret', UNRELATED_SECRET: 'nope' })
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds.service,
  })
  await sync.refresh()
  sync.update({ pluginId: 'dsh-free-search', category: 'sync', confirmed: true })
  const snap = sync.snapshot()
  assert.ok(!JSON.stringify(snap).includes('tvly-secret'))
  const search = snap.plugins.find((plugin) => plugin.id === 'dsh-free-search')
  const tavily = search.fields.find((field) => field.path.join('.') === 'credential.TAVILY_API_KEY')
  assert.equal(tavily.hasValue, true)
  assert.equal(tavily.selected, null)
  const doc = JSON.parse(fs.readFileSync(sync.snapshot().publishPath, 'utf8'))
  const published = doc.plugins['dsh-free-search'].fields
  assert.equal(published['credential.TAVILY_API_KEY'], 'tvly-secret')
  assert.ok(!Object.keys(published).some((key) => key.includes('UNRELATED_SECRET')))
})

test('记忆静音状态随插件同步发布，并可跨设备恢复', async () => {
  const { dir: profile } = makeProfile()
  addProfilePlugin(profile, 'lingshu-mute')
  const homeA = tmpDir('lingshu-dsh-home-a-')
  writeJson(path.join(homeA, '.dsh-memory', 'mute.json'), {
    version: 1,
    sessions: { s1: { at: '2027-01-01T00:00:00.000Z', cwd: '/work/a', mode: 'no_read' } },
    workspaces: { '/work/a': { at: '2027-01-01T00:00:00.000Z', cwd: '/work/a' } },
    updatedAt: '2027-01-01T00:00:00.000Z',
  })
  const syncRoot = tmpDir('lingshu-sync-root-')
  const syncA = createPluginSync({
    stateDir: tmpDir('lingshu-state-a-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_a',
    settings: makeSettings(),
    dshHome: homeA,
  })
  syncA.update({ pluginId: 'lingshu-mute', category: 'sync', confirmed: true })
  const snapA = syncA.snapshot()
  const muteA = snapA.plugins.find((plugin) => plugin.id === 'lingshu-mute')
  const fieldA = muteA.fields.find((field) => field.path.join('.') === 'mute.state')
  assert.equal(fieldA.summary, '1 个会话 · 1 个工作区')
  assert.equal(fieldA.selected, null)
  const doc = JSON.parse(fs.readFileSync(syncRoot + '/_plugin_sync/devices/ps_a.json', 'utf8'))
  assert.equal(doc.plugins['lingshu-mute'].fields['mute.state'].sessions.s1.mode, 'no_read')
  assert.equal(doc.plugins['lingshu-mute'].fields['mute.state'].workspaces['/work/a'].cwd, '/work/a')

  const homeB = tmpDir('lingshu-dsh-home-b-')
  const syncB = createPluginSync({
    stateDir: tmpDir('lingshu-state-b-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_b',
    settings: makeSettings(),
    dshHome: homeB,
  })
  syncB.update({ pluginId: 'lingshu-mute', category: 'sync', confirmed: true })
  const pending = syncB.snapshot().pending.find((item) => item.pluginId === 'lingshu-mute')
  assert.ok(pending, '对端静音状态应进入待确认')
  const result = await syncB.apply({ pluginId: 'lingshu-mute', fromDeviceId: 'ps_a' })
  assert.ok(result.applied.includes('mute.state'))
  const stateB = JSON.parse(fs.readFileSync(path.join(homeB, '.dsh-memory', 'mute.json'), 'utf8'))
  assert.equal(stateB.sessions.s1.mode, 'no_read')
  assert.equal(stateB.workspaces['/work/a'].cwd, '/work/a')
})

test('refresh 检测 Fairy 设置与凭据变化并自动重新发布', async () => {
  const { dir: profile } = makeProfile()
  const dshHome = tmpDir('lingshu-dsh-home-')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), { motion: 'full' })
  const creds = makeCredentialService({ AMAP_API_KEY: 'key-1' })
  const syncRoot = tmpDir('lingshu-sync-root-')
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot,
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds.service,
  })
  await sync.refresh()
  sync.update({ pluginId: 'dsh-fairy-skin', category: 'sync', confirmed: true })
  let doc = JSON.parse(fs.readFileSync(sync.snapshot().publishPath, 'utf8'))
  assert.equal(doc.plugins['dsh-fairy-skin'].fields['storage.motion'], 'full')
  assert.equal(doc.plugins['dsh-fairy-skin'].fields['credential.AMAP_API_KEY'], 'key-1')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), { motion: 'low' })
  creds.values.set('AMAP_API_KEY', 'key-2')
  const refreshed = await sync.refresh()
  assert.equal(refreshed.changed, true)
  assert.equal(refreshed.published, true)
  doc = JSON.parse(fs.readFileSync(sync.snapshot().publishPath, 'utf8'))
  assert.equal(doc.plugins['dsh-fairy-skin'].fields['storage.motion'], 'low')
  assert.equal(doc.plugins['dsh-fairy-skin'].fields['credential.AMAP_API_KEY'], 'key-2')
  const stable = await sync.refresh()
  assert.equal(stable.changed, false)
})

test('descriptor 缓存：TTL 内复用 settings 描述，过期后重新读取', () => {
  const { dir: profile } = makeProfile()
  let clock = 1_000
  let describes = 0
  const base = makeSettings()
  const settings = {
    ...base,
    describe: () => {
      describes += 1
      return base.describe()
    },
  }
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings,
    descriptorTtlMs: 5_000,
    now: () => clock,
  })
  sync.snapshot()
  assert.equal(describes, 1)
  clock += 4_000
  sync.snapshot()
  assert.equal(describes, 1)
  clock += 2_000
  sync.snapshot()
  assert.equal(describes, 2)
})

test('refresh 并发合流：同时触发只解析一次凭据', async () => {
  const { dir: profile } = makeProfile()
  const dshHome = tmpDir('lingshu-dsh-home-')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), { motion: 'full' })
  let resolves = 0
  const creds = {
    resolve: async (ref) => {
      resolves += 1
      await new Promise((resolve) => setTimeout(resolve, 10))
      return ref === 'AMAP_API_KEY' ? { value: 'key-1' } : undefined
    },
  }
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds,
  })
  const [first, second] = await Promise.all([sync.refresh(), sync.refresh()])
  assert.deepEqual(first, second)
  assert.ok(resolves > 0)
  const perCall = resolves
  await sync.refresh()
  assert.equal(resolves, perCall * 2, '串行刷新各自执行一次，不与上一轮残留合并')
})

test('refresh 限频：间隔内复用结果，force 立即刷新', async () => {
  const { dir: profile } = makeProfile()
  const dshHome = tmpDir('lingshu-dsh-home-')
  writeJson(path.join(dshHome, 'storages', 'fairy-skin', 'settings.json'), { motion: 'full' })
  let clock = 10_000
  let resolves = 0
  const creds = {
    resolve: async (ref) => {
      resolves += 1
      return ref === 'AMAP_API_KEY' ? { value: 'key-1' } : undefined
    },
  }
  const sync = createPluginSync({
    stateDir: tmpDir('lingshu-state-'),
    syncRoot: tmpDir('lingshu-sync-root-'),
    profileDir: profile,
    deviceId: 'ps_test',
    settings: makeSettings(),
    dshHome,
    getCredentials: () => creds,
    refreshMinIntervalMs: 3_000,
    now: () => clock,
  })
  await sync.refresh()
  const first = resolves
  clock += 1_000
  await sync.refresh()
  assert.equal(resolves, first, '限频窗口内不重复解析凭据')
  await sync.refresh({ force: true })
  assert.equal(resolves, first * 2, 'force 跳过限频')
  clock += 4_000
  await sync.refresh()
  assert.equal(resolves, first * 3, '窗口过后重新解析')
})
