import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRegistry } from '../lib/registry.js'
import { CODE_TTL_MS, OFFLINE_AFTER_MS } from '../lib/protocol.js'

function setup(start = Date.UTC(2026, 11, 13, 0, 0, 0)) {
  let clock = start
  const registry = createRegistry({ now: () => clock })
  return {
    registry,
    advance: (ms) => {
      clock += ms
    },
    now: () => clock,
  }
}

test('配对码有效期 24 小时', () => {
  const { registry, advance } = setup()
  const created = registry.createCode('lan')
  assert.ok(created.ok)
  assert.equal(created.record.expiresAt - created.record.createdAt, CODE_TTL_MS)
  advance(CODE_TTL_MS - 1)
  assert.equal(registry.getCode(created.record.code).ok, true)
  advance(2)
  const expired = registry.getCode(created.record.code)
  assert.equal(expired.ok, false)
  assert.equal(expired.status, 410)
  assert.equal(expired.error, '配对码已过期，请重新生成')
})

test('过期配对码不能配对', () => {
  const { registry, advance } = setup()
  const { record } = registry.createCode('ssh', {
    host: 'example.com',
    port: 22,
    user: 'ubuntu',
    remotePort: 3080,
  })
  advance(CODE_TTL_MS + 1)
  const result = registry.pair({ code: record.code, deviceName: '旧设备', os: { platform: 'linux' } })
  assert.equal(result.ok, false)
  assert.equal(result.status, 410)
})

test('配对成功：token 只返回一次，落盘只存哈希', () => {
  const { registry } = setup()
  const { record } = registry.createCode('lan')
  const result = registry.pair({ code: record.code, deviceName: '我的电脑', os: { platform: 'win32' } })
  assert.ok(result.ok)
  assert.equal(result.device.name, '我的电脑')
  assert.equal(result.device.type, 'Windows PC')
  assert.equal(result.mode, 'lan')
  const stored = registry.state.devices[result.device.id]
  assert.notEqual(stored.tokenHash, result.token)
  assert.equal(stored.tokenHash.length, 64)
  assert.equal(JSON.stringify(registry.state.devices).includes(result.token), false)
})

test('设备名称重复被拒绝（大小写不敏感）并回写错误', () => {
  const { registry } = setup()
  const first = registry.createCode('lan')
  const paired = registry.pair({ code: first.record.code, deviceName: 'Studio PC', os: { platform: 'win32' } })
  assert.ok(paired.ok)
  const second = registry.createCode('lan')
  const duplicate = registry.pair({ code: second.record.code, deviceName: '  studio pc ', os: { platform: 'win32' } })
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.error, '名称已存在，请修改')
  assert.equal(registry.getCode(second.record.code).code.lastError, '名称已存在，请修改')
})

test('心跳与在线/离线状态', () => {
  const { registry, advance } = setup()
  const { record } = registry.createCode('public')
  const paired = registry.pair({ code: record.code, deviceName: '服务器', os: { platform: 'linux' } })
  assert.equal(registry.listDevices()[0].status, 'online')

  advance(OFFLINE_AFTER_MS + 1)
  assert.equal(registry.listDevices()[0].status, 'offline')
  assert.equal(registry.listDevices()[0].statusLabel, '离线')

  const beat = registry.heartbeat(paired.device.id, paired.token, { latencyMs: 12.4 })
  assert.ok(beat.ok)
  assert.equal(beat.device.status, 'online')
  assert.equal(beat.device.latencyMs, 12)
  assert.equal(beat.device.connectedAt, registry.now())

  const bad = registry.heartbeat(paired.device.id, 'wrong-token')
  assert.equal(bad.ok, false)
  assert.equal(bad.status, 401)
})

test('连接模式参数校验', () => {
  const { registry } = setup()
  assert.equal(registry.setProfile('lan', { baseUrl: ' http://192.168.1.10:7787 ' }).ok, true)
  assert.equal(registry.getProfiles().lan.baseUrl, 'http://192.168.1.10:7787')
  assert.equal(registry.setProfile('public', { baseUrl: 'ftp://bad.example' }).ok, false)
  assert.equal(registry.setProfile('ssh', { port: 0 }).ok, false)
  assert.equal(registry.setProfile('nope', {}).ok, false)
  assert.equal(registry.createCode('nope').ok, false)
  assert.equal(registry.createCode('ssh').ok, false)
  assert.equal(
    registry.createCode('ssh', { host: 'example.com', user: 'ubuntu', remotePort: 3080 }).ok,
    true,
  )
})

test('配对链接一次性：首次配对成功后失效，并带上参数快照', () => {
  const { registry } = setup()
  const { record } = registry.createCode('lan', { baseUrl: 'http://192.168.1.10:3080' })
  const first = registry.pair({ code: record.code, deviceName: '一号机', os: { platform: 'linux' } })
  assert.ok(first.ok)
  assert.equal(first.profile.baseUrl, 'http://192.168.1.10:3080')
  const second = registry.pair({ code: record.code, deviceName: '二号机', os: { platform: 'linux' } })
  assert.equal(second.ok, false)
  assert.equal(second.status, 410)
  assert.equal(second.error, '配对链接已被使用，请重新生成')
  assert.equal(registry.getCode(record.code).code.used, true)
})

test('所有者可移除设备（不需要设备 token）', () => {
  const { registry } = setup()
  const { record } = registry.createCode('lan')
  const paired = registry.pair({ code: record.code, deviceName: '待删除设备', os: { platform: 'linux' } })
  const removed = registry.removeDevice(paired.device.id)
  assert.equal(removed.ok, true)
  assert.equal(removed.name, '待删除设备')
  assert.equal(registry.listDevices().length, 0)
  assert.equal(registry.removeDevice(paired.device.id).ok, false)
})

test('设置持久化：onboarding 状态可读写', () => {
  const { registry } = setup()
  assert.deepEqual(registry.getSettings(), {})
  const saved = registry.updateSettings({ onboarding: { completed: true, syncLingshu: true } })
  assert.equal(saved.ok, true)
  assert.equal(registry.getSettings().onboarding.completed, true)
  assert.equal(registry.updateSettings(null).ok, false)
})

test('setProfile 校验 lan/public baseUrl，允许清空或合法 http(s) 地址', () => {
  const { registry } = setup()
  assert.equal(registry.setProfile('lan', { baseUrl: 'not-a-url' }).ok, false)
  assert.equal(registry.setProfile('lan', { baseUrl: 'ftp://host' }).ok, false)
  assert.equal(registry.setProfile('public', { baseUrl: 123 }).ok, false)
  assert.equal(registry.setProfile('lan', { baseUrl: '' }).ok, true)
  assert.equal(registry.getProfiles().lan.baseUrl, '')
  assert.equal(registry.setProfile('public', { baseUrl: 'https://sync.example.com' }).ok, true)
  assert.equal(registry.getProfiles().public.baseUrl, 'https://sync.example.com')
})

test('生成新配对码时清理已过期的旧码', () => {
  const { registry, advance } = setup()
  const first = registry.createCode('lan')
  advance(CODE_TTL_MS + 1)
  const second = registry.createCode('lan')
  assert.equal(registry.state.codes[first.record.code], undefined)
  assert.ok(registry.state.codes[second.record.code])
  assert.equal(Object.keys(registry.state.codes).length, 1)
})

test('设备备注名：设置、清除与长度校验', () => {
  const { registry } = setup()
  const { record } = registry.createCode('lan')
  const paired = registry.pair({ code: record.code, deviceName: 'home-本机', os: { platform: 'win32' } })
  assert.equal(paired.device.alias, '')
  const saved = registry.setDeviceAlias(paired.device.id, '  家里的电脑  ')
  assert.equal(saved.ok, true)
  assert.equal(saved.device.alias, '家里的电脑')
  assert.equal(registry.listDevices()[0].alias, '家里的电脑')
  assert.equal(registry.state.devices[paired.device.id].name, 'home-本机')
  const tooLong = registry.setDeviceAlias(paired.device.id, 'x'.repeat(41))
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.status, 400)
  const invalid = registry.setDeviceAlias(paired.device.id, 123)
  assert.equal(invalid.status, 400)
  const missing = registry.setDeviceAlias('missing', '任意')
  assert.equal(missing.status, 404)
  const cleared = registry.setDeviceAlias(paired.device.id, '')
  assert.equal(cleared.ok, true)
  assert.equal(cleared.device.alias, '')
})

test('两个实例共用 registry 文件时，备注名不会被旧快照的心跳覆盖', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lingshu-registry-shared-'))
  const file = path.join(dir, 'registry.json')
  const a = createRegistry({ file })
  const b = createRegistry({ file })
  const created = a.createCode('lan')
  const paired = a.pair({ code: created.record.code, deviceName: '家里的电脑', os: { platform: 'win32' } })
  assert.equal(paired.ok, true)
  const alias = b.setDeviceAlias(paired.device.id, '客厅主机')
  assert.equal(alias.ok, true)
  // a 的内存状态还停留在配对时；心跳前的重读不能把它写回去。
  const beat = a.heartbeat(paired.device.id, paired.token, { latencyMs: 12 })
  assert.equal(beat.ok, true)
  assert.equal(a.listDevices()[0].alias, '客厅主机')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(raw.devices[paired.device.id].alias, '客厅主机')
})
