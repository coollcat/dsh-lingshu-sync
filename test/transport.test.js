import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { buildSshArgs, findFreePort, waitForPort } from '../lib/transport.js'

test('SSH 隧道参数：本地端口 → 远端同步端口', () => {
  const args = buildSshArgs({
    localPort: 5000,
    remotePort: 7787,
    host: 'example.com',
    port: 2222,
    user: 'ubuntu',
  })
  assert.equal(args[args.indexOf('-L') + 1], '127.0.0.1:5000:127.0.0.1:7787')
  assert.equal(args[args.indexOf('-p') + 1], '2222')
  assert.equal(args.at(-1), 'ubuntu@example.com')
  assert.ok(args.includes('ExitOnForwardFailure=yes'))
})

test('空闲端口探测与端口等待', async () => {
  const port = await findFreePort()
  assert.ok(port > 0)
  const server = net.createServer()
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  try {
    await waitForPort(port, { timeoutMs: 3000 })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
