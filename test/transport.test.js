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

test('SSH 隧道 start 成功后进程退出会通知 onExit 并清空通道地址', async () => {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => {
    child.killed = true
    return true
  }
  let server = null
  const optionExits = []
  const transport = await createTransport({
    mode: 'ssh',
    profile: { host: 'example.com', user: 'ubuntu' },
    remotePort: 3080,
    onExit: (info) => optionExits.push(info),
    spawnImpl: (_cmd, args) => {
      // args 里有 -L 127.0.0.1:<localPort>:127.0.0.1:3080；在本地端口上监听让 start() 成功。
      const spec = args[args.indexOf('-L') + 1]
      const localPort = Number(spec.split(':')[1])
      server = net.createServer()
      server.listen(localPort, '127.0.0.1')
      return child
    },
  })
  const methodExits = []
  transport.onExit((info) => methodExits.push(info))
  try {
    await transport.start()
    assert.equal(transport.alive, true)
    assert.match(transport.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/)

    // 模拟隧道进程在连接成功后意外退出
    child.emit('exit', 255, null)
    assert.equal(transport.alive, false)
    assert.equal(transport.baseUrl, '')
    assert.equal(optionExits.length, 1)
    assert.equal(methodExits.length, 1)
    assert.equal(methodExits[0].code, 255)
    assert.match(methodExits[0].error.message, /SSH 隧道进程退出[\s\S]*255/)

    // 退出后再注册也能收到一次通知，不会错过事件
    const lateExits = []
    transport.onExit((info) => lateExits.push(info))
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(lateExits.length, 1)
    assert.match(lateExits[0].message, /255/)
  } finally {
    await transport.stop()
    if (server) await new Promise((resolve) => server.close(resolve))
  }
})

test('SSH 隧道主动 stop 不触发 onExit，且 alive 变为 false', async () => {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => {
    child.killed = true
    return true
  }
  let server = null
  const exits = []
  const transport = await createTransport({
    mode: 'ssh',
    profile: { host: 'example.com', user: 'ubuntu' },
    remotePort: 3080,
    onExit: (info) => exits.push(info),
    spawnImpl: (_cmd, args) => {
      const spec = args[args.indexOf('-L') + 1]
      server = net.createServer()
      server.listen(Number(spec.split(':')[1]), '127.0.0.1')
      return child
    },
  })
  try {
    await transport.start()
    assert.equal(transport.alive, true)
    await transport.stop()
    assert.equal(transport.alive, false)
    assert.equal(child.killed, true)
    // 即使子进程随后发出 exit（被主动终止），也不应再通知观察者
    child.emit('exit', 0, 'SIGTERM')
    assert.equal(exits.length, 0)
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
  }
})
