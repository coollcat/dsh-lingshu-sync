import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { median } from '../lib/protocol.js'
import { startTestServer } from './helpers.js'

function lanAddress() {
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address
    }
  }
  return '127.0.0.1'
}

test('验收：局域网模式下 20 次往返中位延迟 < 100ms', async () => {
  const t = await startTestServer({ host: '0.0.0.0' })
  try {
    const baseUrl = `http://${lanAddress()}:${t.port}`
    const samples = []
    for (let i = 0; i < 20; i += 1) {
      const started = performance.now()
      const response = await fetch(`${baseUrl}/api/ping`)
      await response.json()
      samples.push(performance.now() - started)
    }
    const value = median(samples)
    assert.ok(value != null && value < 100, `局域网中位延迟 ${value?.toFixed(2)}ms 应小于 100ms`)
  } finally {
    await t.close()
  }
})
