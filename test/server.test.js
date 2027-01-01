import test from 'node:test'
import assert from 'node:assert/strict'
import { CODE_TTL_MS } from '../lib/protocol.js'
import { jsonFetch, startTestServer } from './helpers.js'

async function pairDevice(t, { mode = 'lan', name = '测试设备', os = { platform: 'linux' } } = {}) {
  const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
    method: 'POST',
    body: JSON.stringify({ mode }),
  })
  assert.equal(created.status, 201)
  const paired = await jsonFetch(`${t.baseUrl}/api/pair`, {
    method: 'POST',
    body: JSON.stringify({ code: created.payload.pairing.code, deviceName: name, os }),
  })
  return { code: created.payload.pairing.code, ...paired }
}

test('配对码生成、设备列表字段与心跳鉴权', async () => {
  const t = await startTestServer()
  try {
    const paired = await pairDevice(t, { name: '工作站', os: { platform: 'win32', release: '10.0' } })
    assert.equal(paired.status, 200)
    assert.equal(paired.payload.device.type, 'Windows PC')
    assert.match(paired.payload.device.connectedAtText, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)

    const list = await jsonFetch(`${t.baseUrl}/api/devices`)
    const device = list.payload.devices[0]
    for (const field of ['name', 'type', 'connectedAtText', 'mode', 'modeLabel', 'status', 'statusLabel']) {
      assert.ok(field in device, `设备条目缺少字段 ${field}`)
    }
    assert.equal(device.modeLabel, '局域网 (LAN)')
    assert.equal(device.statusLabel, '在线')

    const unauthorized = await jsonFetch(`${t.baseUrl}/api/devices/${device.id}/heartbeat`, {
      method: 'POST',
      body: '{}',
    })
    assert.equal(unauthorized.status, 401)

    const beat = await jsonFetch(`${t.baseUrl}/api/devices/${device.id}/heartbeat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${paired.payload.token}` },
      body: JSON.stringify({ latencyMs: 7.6 }),
    })
    assert.equal(beat.status, 200)
    assert.equal(beat.payload.device.latencyMs, 8)
  } finally {
    await t.close()
  }
})

test('重名设备被拒绝并返回指定提示', async () => {
  const t = await startTestServer()
  try {
    const first = await pairDevice(t, { name: '同名设备' })
    assert.equal(first.status, 200)
    const second = await pairDevice(t, { name: '同名设备' })
    assert.equal(second.status, 409)
    assert.equal(second.payload.error, '名称已存在，请修改')
  } finally {
    await t.close()
  }
})

test('配对码 24 小时后过期（HTTP）', async () => {
  let clock = Date.now()
  const t = await startTestServer({ now: () => clock })
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'public' }),
    })
    const code = created.payload.pairing.code
    clock += CODE_TTL_MS + 1000
    const status = await jsonFetch(`${t.baseUrl}/api/pairing/${code}`)
    assert.equal(status.payload.pairing.expired, true)
    const pair = await jsonFetch(`${t.baseUrl}/api/pair`, {
      method: 'POST',
      body: JSON.stringify({ code, deviceName: '迟到设备', os: { platform: 'darwin' } }),
    })
    assert.equal(pair.status, 410)
    assert.equal(pair.payload.error, '配对码已过期，请重新生成')
  } finally {
    await t.close()
  }
})

test('SSE 实时推送设备事件', async () => {
  const t = await startTestServer()
  const controller = new AbortController()
  try {
    const response = await fetch(`${t.baseUrl}/api/events`, { signal: controller.signal })
    assert.match(response.headers.get('content-type'), /text\/event-stream/)
    const reader = response.body.getReader()
    const { value } = await reader.read()
    const text = new TextDecoder().decode(value)
    assert.match(text, /event: devices/)
    assert.match(text, /"devices"/)
    await reader.cancel()
  } finally {
    controller.abort()
    await t.close()
  }
})

test('配对链接一次性（HTTP）', async () => {
  const t = await startTestServer()
  try {
    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'public', profile: { baseUrl: 'https://sync.example.com' } }),
    })
    const pairing = created.payload.pairing
    assert.match(pairing.link, /^lingshu-sync:\/\/pair\?/)
    assert.match(pairing.link, /server=https%3A%2F%2Fsync\.example\.com/)
    const first = await jsonFetch(`${t.baseUrl}/api/pair`, {
      method: 'POST',
      body: JSON.stringify({ code: pairing.code, deviceName: '一次性设备', os: { platform: 'darwin' } }),
    })
    assert.equal(first.status, 200)
    const second = await jsonFetch(`${t.baseUrl}/api/pair`, {
      method: 'POST',
      body: JSON.stringify({ code: pairing.code, deviceName: '另一个设备', os: { platform: 'darwin' } }),
    })
    assert.equal(second.status, 410)
    assert.equal(second.payload.error, '配对链接已被使用，请重新生成')
  } finally {
    await t.close()
  }
})

test('记忆同步：租约、读写与路径越界防护', async () => {
  const t = await startTestServer()
  try {
    const first = await pairDevice(t, { name: '写入端' })
    const second = await pairDevice(t, { name: '另一端' })
    const auth = (paired) => ({
      authorization: `Bearer ${paired.payload.token}`,
      'x-device-id': paired.payload.device.id,
    })

    const unauthenticated = await jsonFetch(`${t.baseUrl}/api/memory/manifest`)
    assert.equal(unauthenticated.status, 401)

    const manifest = await jsonFetch(`${t.baseUrl}/api/memory/manifest`, { headers: auth(first) })
    assert.equal(manifest.status, 200)
    assert.deepEqual(manifest.payload.files, [])

    const noLease = await fetch(`${t.baseUrl}/api/memory/file?path=notes/a.md`, {
      method: 'PUT',
      headers: auth(first),
      body: 'hello',
    })
    assert.equal(noLease.status, 409)

    const lease = await jsonFetch(`${t.baseUrl}/api/memory/lease`, {
      method: 'POST',
      headers: { ...auth(first), 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'acquire' }),
    })
    assert.equal(lease.status, 200)

    const put = await fetch(`${t.baseUrl}/api/memory/file?path=notes/a.md&mtime=${Date.now()}`, {
      method: 'PUT',
      headers: auth(first),
      body: 'hello 灵枢',
    })
    assert.equal(put.status, 200)

    const read = await fetch(`${t.baseUrl}/api/memory/file?path=notes/a.md`, { headers: auth(first) })
    assert.equal(await read.text(), 'hello 灵枢')

    const conflict = await jsonFetch(`${t.baseUrl}/api/memory/lease`, {
      method: 'POST',
      headers: { ...auth(second), 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'acquire' }),
    })
    assert.equal(conflict.status, 409)

    const traversal = await fetch(`${t.baseUrl}/api/memory/file?path=../escape.txt`, { headers: auth(first) })
    assert.equal(traversal.status, 400)
  } finally {
    await t.close()
  }
})

test('非法 JSON 或非对象 JSON 请求体返回 400 JSON', async () => {
  const t = await startTestServer()
  try {
    const malformed = await jsonFetch(`${t.baseUrl}/api/pair`, {
      method: 'POST',
      body: '{bad',
    })
    assert.equal(malformed.status, 400)
    assert.equal(malformed.payload.ok, false)
    assert.match(malformed.payload.error, /合法 JSON/)
    const arrayBody = await jsonFetch(`${t.baseUrl}/api/pair`, {
      method: 'POST',
      body: '[]',
    })
    assert.equal(arrayBody.status, 400)
    assert.equal(arrayBody.payload.ok, false)
    assert.match(arrayBody.payload.error, /JSON 对象/)
  } finally {
    await t.close()
  }
})

test('SSE 客户端断开后广播不影响其他连接', async () => {
  const t = await startTestServer()
  const first = new AbortController()
  const second = new AbortController()
  let timer = null
  try {
    const r1 = await fetch(`${t.baseUrl}/api/events`, { signal: first.signal })
    const rd1 = r1.body.getReader()
    await rd1.read()
    first.abort()
    await rd1.cancel().catch(() => {})

    const r2 = await fetch(`${t.baseUrl}/api/events`, { signal: second.signal })
    const rd2 = r2.body.getReader()
    const initial = await rd2.read()
    assert.match(new TextDecoder().decode(initial.value), /event: devices/)

    const created = await jsonFetch(`${t.baseUrl}/api/pairing`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'lan' }),
    })
    assert.equal(created.status, 201)
    const next = await Promise.race([
      rd2.read(),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timeout: true }), 1500)
        timer.unref?.()
      }),
    ])
    assert.equal(next.timeout, undefined)
    assert.match(new TextDecoder().decode(next.value), /event: devices/)
    await rd2.cancel().catch(() => {})
  } finally {
    if (timer) clearTimeout(timer)
    first.abort()
    second.abort()
    await t.close()
  }
})

test('反代之后按 X-Forwarded-For 分桶限流', async () => {
  const t = await startTestServer()
  try {
    const pair = (ip) =>
      jsonFetch(`${t.baseUrl}/api/pair`, {
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
        body: JSON.stringify({ code: 'LS-AAAA-AAAA', deviceName: '批次测试机' }),
      })
    for (let i = 0; i < 30; i += 1) {
      const allowed = await pair('203.0.113.9')
      assert.notEqual(allowed.status, 429)
    }
    const blocked = await pair('203.0.113.9')
    assert.equal(blocked.status, 429)
    const other = await pair('203.0.113.10')
    assert.notEqual(other.status, 429)
  } finally {
    await t.close()
  }
})
