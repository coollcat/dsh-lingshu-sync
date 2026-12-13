import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CODE_TTL_MS,
  buildPairingLink,
  detectDeviceType,
  formatMinute,
  formatPairingCode,
  generatePairingCode,
  isDeviceOnline,
  isValidPairingCode,
  normalizePairingCode,
  parsePairingLink,
  validateDeviceName,
} from '../lib/protocol.js'

test('配对码：生成、展示、规范化、校验', () => {
  const bytes = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7])
  const code = generatePairingCode(() => bytes)
  assert.match(code, /^LS[A-HJ-NP-Z2-9]{8}$/)
  assert.equal(formatPairingCode(code), `LS-${code.slice(2, 6)}-${code.slice(6)}`)
  assert.equal(normalizePairingCode(formatPairingCode(code)), code)
  assert.equal(normalizePairingCode(code.slice(2).toLowerCase()), code)
  assert.ok(isValidPairingCode(code))
  assert.ok(!isValidPairingCode('LS-0000-0000'))
  assert.ok(!isValidPairingCode('nope'))
})

test('配对码 24 小时有效期常量', () => {
  assert.equal(CODE_TTL_MS, 24 * 60 * 60 * 1000)
})

test('设备名称校验', () => {
  assert.equal(validateDeviceName('').ok, false)
  assert.equal(validateDeviceName('   ').ok, false)
  assert.equal(validateDeviceName('a'.repeat(41)).ok, false)
  assert.equal(validateDeviceName('bad\u0000name').ok, false)
  assert.deepEqual(validateDeviceName('  我的电脑  '), { ok: true, name: '我的电脑' })
})

test('设备类型自动识别', () => {
  assert.equal(detectDeviceType({ platform: 'win32' }), 'Windows PC')
  assert.equal(detectDeviceType({ platform: 'darwin' }), 'macOS')
  assert.equal(detectDeviceType({ platform: 'linux' }), 'Linux Server')
  assert.equal(detectDeviceType({ platform: 'linux', androidHint: true }), 'Android')
  assert.equal(detectDeviceType({}), '未知设备')
})

test('上线时间格式 YYYY-MM-DD HH:mm', () => {
  const value = Date.UTC(2026, 11, 13, 3, 7, 59)
  assert.equal(formatMinute(value, 'Asia/Singapore'), '2026-12-13 11:07')
  assert.equal(formatMinute(value, 'UTC'), '2026-12-13 03:07')
})

test('在线判定', () => {
  const now = 1_000_000
  assert.equal(isDeviceOnline({ lastSeenAt: now - 5_000 }, now), true)
  assert.equal(isDeviceOnline({ lastSeenAt: now - 31_000 }, now), false)
  assert.equal(isDeviceOnline({}, now), false)
})

test('配对链接：生成、解析、兼容纯配对码', () => {
  const code = 'LSABCD2345'
  const link = buildPairingLink({ code, mode: 'lan', server: 'http://192.168.1.10:3080' })
  assert.equal(
    link,
    'lingshu-sync://pair?code=LSABCD2345&mode=lan&server=http%3A%2F%2F192.168.1.10%3A3080',
  )
  assert.deepEqual(parsePairingLink(link), {
    code,
    mode: 'lan',
    server: 'http://192.168.1.10:3080',
    remotePort: null,
    basePath: '',
  })
  assert.deepEqual(parsePairingLink('LS-ABCD-2345'), {
    code,
    mode: null,
    server: null,
    remotePort: null,
    basePath: '',
  })
  const ssh = parsePairingLink(
    buildPairingLink({ code, mode: 'ssh', server: 'ssh://ubuntu@host:22', remotePort: 3080, basePath: '/lingshu-sync' }),
  )
  assert.equal(ssh.server, 'ssh://ubuntu@host:22')
  assert.equal(ssh.remotePort, 3080)
  assert.equal(ssh.basePath, '/lingshu-sync')
  assert.equal(parsePairingLink('nope'), null)
  assert.equal(parsePairingLink('https://example.com'), null)
})
