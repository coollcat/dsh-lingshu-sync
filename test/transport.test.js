import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import { buildSshArgs, createTransport, findFreePort, waitForPort } from '../lib/transport.js'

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

test('SSH 进程启动失败时快速报错且不产生未捕获异常', async () => {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => {
    child.killed = true
    return true
  }
  const transport = await createTransport({
    mode: 'ssh',
    profile: { host: 'example.com', user: 'ubuntu' },
    remotePort: 3080,
    spawnImpl: () => {
      setImmediate(() => {
        child.emit('error', Object.assign(new Error('spawn ssh ENOENT'), { code: 'ENOENT' }))
      })
      return child
    },
  })
  await assert.rejects(
    () => transport.start(),
    /SSH 隧道建立失败[\s\S]*(OpenSSH|ENOENT)/,
  )
  assert.equal(child.killed, true)
  assert.equal(transport.baseUrl, '')
  await transport.stop()
  await transport.stop()
})

test('SSH 进程提前退出时立即报错而不空等端口', async () => {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => {
    child.killed = true
    return true
  }
  const transport = await createTransport({
    mode: 'ssh',
    profile: { host: 'example.com', user: 'ubuntu' },
    remotePort: 3080,
    spawnImpl: () => {
      setImmediate(() => {
        child.stderr.emit('data', Buffer.from('Permission denied'))
        child.emit('exit', 255, null)
      })
      return child
    },
  })
  const started = Date.now()
  await assert.rejects(
    () => transport.start(),
    /SSH 隧道建立失败[\s\S]*255[\s\S]*Permission denied/,
  )
  assert.ok(Date.now() - started < 1000)
  await transport.stop()
  await transport.stop()
})

test('SSH spawn 同步抛错时也快速失败并清理', async () => {
  const transport = await createTransport({
    mode: 'ssh',
    profile: { host: 'example.com', user: 'ubuntu' },
    remotePort: 3080,
    spawnImpl: () => {
      throw Object.assign(new Error('spawn failed'), { code: 'EINVAL' })
    },
  })
  await assert.rejects(() => transport.start(), /SSH 隧道建立失败[\s\S]*EINVAL/)
  assert.equal(transport.baseUrl, '')
  await transport.stop()
  await transport.stop()
})
