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
  const lingshu = createLingshu({ home, env: {}, run })
  const detected = lingshu.detect()
  assert.equal(detected.installed, true)
  assert.equal(detected.via, 'python:python3')
  assert.equal(detected.detail, '/opt/md_cg/__init__.py')
})

test('检测：全部失败时返回未安装', () => {
  const home = tmpHome()
  const lingshu = createLingshu({ home, env: {}, run: () => fail('nope') })
  const detected = lingshu.detect()
  assert.equal(detected.installed, false)
  assert.equal(detected.via, null)
})

test('静默安装成功（npm）', () => {
  const home = tmpHome()
  const run = (command) => (command === 'npm' ? ok('installed') : fail())
  const lingshu = createLingshu({ home, env: {}, run })
  const result = lingshu.install({})
  assert.equal(result.ok, true)
  assert.match(result.log, /npm install -g/)
  assert.match(result.log, /exit=0/)
})

test('静默安装失败：返回完整错误日志，不静默', () => {
  const home = tmpHome()
  const run = (command) => fail(`${command}: permission denied`)
  const lingshu = createLingshu({ home, env: {}, run })
  const result = lingshu.install({})
  assert.equal(result.ok, false)
  assert.equal(result.error, '灵枢安装失败')
  assert.match(result.log, /npm install -g/)
  assert.match(result.log, /permission denied/)
  assert.match(result.log, /pip install/)
})

test('配置记忆根：写前备份，保留旧 root', () => {
  const home = tmpHome()
  const lingshu = createLingshu({ home, env: {}, run: () => fail() })
  const dir = lingshu.stateRoot()
  fs.mkdirSync(dir, { recursive: true })
  const file = lingshu.pathsFile()
  fs.writeFileSync(file, JSON.stringify({ root: '/old/memory', data_root: '/old/data' }))

  const configured = lingshu.configure({ root: '/new/memory' })
  assert.equal(configured.ok, true)
  assert.equal(configured.previousRoot, '/old/memory')
  assert.ok(fs.existsSync(configured.backup))
  assert.deepEqual(JSON.parse(fs.readFileSync(configured.backup, 'utf8')), {
    root: '/old/memory',
    data_root: '/old/data',
  })
  const next = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(next.root, '/new/memory')
  assert.equal(next.data_root, '/old/data')
  assert.equal(lingshu.readConfiguredRoot(), '/new/memory')
})

test('配置记忆根：DSH_HOME 决定状态根', () => {
  const home = tmpHome()
  const dshHome = path.join(home, 'dsh-home')
  const lingshu = createLingshu({ home, env: { DSH_HOME: dshHome }, run: () => fail() })
  assert.equal(lingshu.stateRoot(), path.join(dshHome, '.dsh-memory'))
})
