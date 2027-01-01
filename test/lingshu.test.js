import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createLingshu } from '../lib/lingshu.js'
import { tmpHome } from './helpers.js'

const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' })
const fail = (stderr = 'boom') => ({ status: 1, stdout: '', stderr })

test('检测：python 能 import md_cg 即视为已安装', () => {
  const home = tmpHome()
  const run = (command, args) => {
    if (command === 'python3' && args[0] === '-c') return ok('/opt/md_cg/__init__.py')
    return fail('not found')
  }
  const lingshu = createLingshu({ home, env: {}, run, platform: 'linux' })
  const detected = lingshu.detect()
  assert.equal(detected.installed, true)
  assert.equal(detected.via, 'python:python3')
  assert.equal(detected.detail, '/opt/md_cg/__init__.py')
})

test('检测：全部失败时返回未安装', () => {
  const home = tmpHome()
  const lingshu = createLingshu({ home, env: {}, run: () => fail('nope'), platform: 'linux' })
  const detected = lingshu.detect()
  assert.equal(detected.installed, false)
  assert.equal(detected.via, null)
})

test('检测：md_cg 从全局 npm 包目录导入（cwd）', () => {
  const home = tmpHome()
  const npmRoot = path.join(home, 'npm-root')
  const packageDir = path.join(npmRoot, '@furongjun1999', 'dsh-memory')
  fs.mkdirSync(path.join(packageDir, 'md_cg'), { recursive: true })
  fs.writeFileSync(path.join(packageDir, 'md_cg', '__init__.py'), '')
  const run = (command, args, options) => {
    if (command === 'npm' && args[0] === 'root') return ok(npmRoot)
    if (command === 'python' && args[0] === '-c') {
      assert.equal(options.cwd, packageDir)
      return ok(path.join(packageDir, 'md_cg', '__init__.py'))
    }
    return fail('not found')
  }
  const lingshu = createLingshu({ home, env: {}, run, platform: 'win32' })
  const detected = lingshu.detect()
  assert.equal(detected.installed, true)
  assert.equal(detected.via, 'python:python')
})

test('检测：Windows 上 python 优先于应用商店占位符 python3，且 npm/lingshu 经 shell', () => {
  const home = tmpHome()
  const calls = []
  const run = (command, args, options) => {
    calls.push({ command, args, options })
    return fail('not found')
  }
  const lingshu = createLingshu({ home, env: {}, run, platform: 'win32' })
  lingshu.detect()
  const pythonOrder = calls
    .filter((call) => call.command === 'py' || call.command.startsWith('python'))
    .map((call) => call.command)
  assert.deepEqual(pythonOrder, ['python', 'py', 'python3'])
  assert.equal(calls.find((call) => call.command === 'npm').options.shell, true)
  assert.equal(calls.find((call) => call.command === 'lingshu').options.shell, true)
})

test('静默安装成功（npm，无 profile 的独立运行时）', async () => {
  const home = tmpHome()
  const run = (command) => (command === 'npm' ? ok('installed') : fail())
  const lingshu = createLingshu({ home, env: {}, run, platform: 'linux' })
  const result = await lingshu.install({})
  assert.equal(result.ok, true)
  assert.match(result.log, /npm install -g/)
  assert.match(result.log, /exit=0/)
})

test('静默安装失败：返回完整错误日志，不静默', async () => {
  const home = tmpHome()
  const run = (command) => fail(`${command}: permission denied`)
  const lingshu = createLingshu({ home, env: {}, run, platform: 'linux' })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.equal(result.error, '灵枢安装失败')
  assert.match(result.log, /npm install -g/)
  assert.match(result.log, /permission denied/)
  assert.match(result.log, /跳过 pip 回退/)
  assert.doesNotMatch(result.log, /pip install --quiet/)
})

test('静默安装失败：显式 LINGSHU_PIP_SPEC 时才尝试 pip', async () => {
  const home = tmpHome()
  const run = (command) => fail(`${command}: permission denied`)
  const lingshu = createLingshu({
    home,
    env: { LINGSHU_PIP_SPEC: 'md-cg' },
    run,
    platform: 'linux',
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.match(result.log, /python3 -m pip install/)
  assert.match(result.log, /python -m pip install/)
})

test('配置记忆根：写前备份，保留旧 root', () => {
  const home = tmpHome()
  const lingshu = createLingshu({ home, env: {}, run: () => fail() })
  const dir = lingshu.stateRoot()
  fs.mkdirSync(dir, { recursive: true })
  const file = lingshu.pathsFile()
  fs.writeFileSync(file, JSON.stringify({ root: '/old/memory', data_root: '/old/data' }))

  const newRoot = path.resolve('/new/memory')
  const configured = lingshu.configure({ root: '/new/memory' })
  assert.equal(configured.ok, true)
  assert.equal(configured.previousRoot, '/old/memory')
  assert.ok(fs.existsSync(configured.backup))
  assert.deepEqual(JSON.parse(fs.readFileSync(configured.backup, 'utf8')), {
    root: '/old/memory',
    data_root: '/old/data',
  })
  const next = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(next.root, newRoot)
  assert.equal(next.data_root, '/old/data')
  assert.equal(lingshu.readConfiguredRoot(), newRoot)
})

test('配置记忆根：DSH_HOME 决定状态根', () => {
  const home = tmpHome()
  const dshHome = path.join(home, 'dsh-home')
  const lingshu = createLingshu({ home, env: { DSH_HOME: dshHome }, run: () => fail() })
  assert.equal(lingshu.stateRoot(), path.join(dshHome, '.dsh-memory'))
})

test('检测：优先使用 DSH profile 里的灵枢安装', () => {
  const home = tmpHome()
  const profileDir = path.join(home, 'profiles', 'web')
  const packageDir = path.join(profileDir, 'node_modules', '@furongjun1999', 'dsh-memory')
  fs.mkdirSync(path.join(packageDir, 'md_cg'), { recursive: true })
  fs.writeFileSync(path.join(packageDir, 'md_cg', '__init__.py'), '')
  const calls = []
  const run = (command, args, options) => {
    calls.push({ command, args, cwd: options?.cwd })
    if (command === 'python3' && args[0] === '-c') {
      return ok(path.join(packageDir, 'md_cg', '__init__.py'))
    }
    return fail('not found')
  }
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE: 'web', DSH_PROFILE_DIR: profileDir },
    run,
  })
  const detected = lingshu.detect()
  assert.equal(detected.installed, true)
  assert.equal(calls[0].cwd, packageDir)
})

test('安装：优先通过 DSH 插件管理器写入当前 profile，插件页可见', async () => {
  const home = tmpHome()
  const profileDir = path.join(home, 'profiles', 'desktop')
  const calls = []
  const manager = {
    installBundle: async (spec, options) => {
      calls.push({ spec, options })
      return { application: 'applied' }
    },
  }
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: profileDir },
    run: () => fail('不应调用外部命令'),
    platform: 'linux',
    getPluginManager: () => manager,
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, true)
  assert.equal(result.via, 'profile')
  assert.match(result.log, /pluginManager\.installBundle/)
  assert.deepEqual(calls, [{ spec: '@furongjun1999/dsh-memory', options: {} }])
})

test('安装：有 profile 但没有插件管理服务时明确失败，不退回全局安装', async () => {
  const home = tmpHome()
  const calls = []
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: (command) => {
      calls.push(command)
      return fail('unexpected')
    },
    platform: 'linux',
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.equal(result.error, '灵枢安装失败')
  assert.match(result.log, /插件管理服务/)
  assert.deepEqual(calls, [])
})

test('安装：插件管理器失败时返回完整错误日志', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => fail('unexpected'),
    platform: 'linux',
    getPluginManager: () => ({
      installBundle: async () => {
        throw new Error('network unreachable')
      },
    }),
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.match(result.log, /pluginManager\.installBundle/)
  assert.match(result.log, /network unreachable/)
})

test('安装：插件管理器返回 application=failed 时判定失败并保留诊断', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => fail('unexpected'),
    platform: 'linux',
    getPluginManager: () => ({
      installBundle: async () => ({
        changed: false,
        application: 'failed',
        error: { code: 'incompatible-version', diagnostic: 'needs a newer DSH' },
        packageResult: { output: 'ERR_PNPM_NO_MATCHING_VERSION' },
      }),
    }),
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.equal(result.error, '灵枢安装失败')
  assert.equal(result.application, 'failed')
  assert.match(result.log, /incompatible-version/)
  assert.match(result.log, /needs a newer DSH/)
  assert.match(result.log, /ERR_PNPM_NO_MATCHING_VERSION/)
})

test('安装：插件管理器返回 restart-required 时成功但标记需要重启', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => fail('unexpected'),
    platform: 'linux',
    getPluginManager: () => ({
      installBundle: async () => ({
        changed: true,
        application: 'restart-required',
        restartReason: 'no-hmr',
      }),
    }),
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, true)
  assert.equal(result.application, 'restart-required')
  assert.equal(result.needsRestart, true)
  assert.equal(result.restartReason, 'no-hmr')
  assert.match(result.log, /需要重启 DSH/)
})

test('安装：插件管理器返回 cancelled 时判定失败并保留日志', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => fail('unexpected'),
    platform: 'linux',
    getPluginManager: () => ({
      installBundle: async () => ({ changed: false, application: 'cancelled' }),
    }),
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, false)
  assert.equal(result.application, 'cancelled')
  assert.match(result.error, /取消/)
  assert.match(result.log, /application=cancelled/)
})

test('安装：插件管理器返回 overridden 视为成功', async () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: { DSH_PROFILE_DIR: path.join(home, 'profiles', 'desktop') },
    run: () => fail('unexpected'),
    platform: 'linux',
    getPluginManager: () => ({
      installBundle: async () => ({ changed: true, application: 'overridden' }),
    }),
  })
  const result = await lingshu.install({})
  assert.equal(result.ok, true)
  assert.equal(result.application, 'overridden')
  assert.equal(result.needsRestart, false)
  assert.match(result.log, /application=overridden/)
})

test('同一秒内重复配置记忆根会保留各自的备份', () => {
  const home = tmpHome()
  const lingshu = createLingshu({
    home,
    env: {},
    run: () => fail(),
    now: () => new Date(2026, 0, 1, 0, 0, 0),
  })
  fs.mkdirSync(lingshu.stateRoot(), { recursive: true })
  fs.writeFileSync(lingshu.pathsFile(), JSON.stringify({ root: '/old' }))
  const firstRoot = path.resolve('/new1')
  const secondRoot = path.resolve('/new2')
  const first = lingshu.configure({ root: '/new1' })
  const second = lingshu.configure({ root: '/new2' })
  assert.notEqual(first.backup, second.backup)
  assert.ok(fs.existsSync(first.backup))
  assert.ok(fs.existsSync(second.backup))
  assert.equal(JSON.parse(fs.readFileSync(first.backup, 'utf8')).root, '/old')
  assert.equal(JSON.parse(fs.readFileSync(second.backup, 'utf8')).root, firstRoot)
  assert.equal(lingshu.readConfiguredRoot(), secondRoot)
})
