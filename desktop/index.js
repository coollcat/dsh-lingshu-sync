#!/usr/bin/env node
/**
 * 灵枢同步 · 桌面端入口
 *
 *   node desktop/index.js ui [--port 7788]
 *   node desktop/index.js connect --code LS-XXXX-XXXX --name "我的电脑" [--server http://host:7787]
 *   node desktop/index.js status
 */
import { createAgent } from '../lib/agent.js'
import { startDesktopUi } from './ui/server.js'

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      args[key] = next
      i += 1
    } else {
      args[key] = true
    }
  }
  return args
}

const [command = 'ui', ...rest] = process.argv.slice(2)
const args = parseArgs(rest)

if (command === 'ui') {
  const agent = createAgent({})
  try {
    const { address } = await startDesktopUi({ agent, port: Number(args.port ?? 7788) })
    console.log(`灵枢同步 · 桌面端设置界面：http://127.0.0.1:${address.port}`)
    console.log('按 Ctrl+C 退出。')
  } catch (error) {
    await agent.shutdown().catch(() => {})
    console.error(`设置界面启动失败：${error.message}`)
    process.exitCode = 1
  }
} else if (command === 'connect') {
  const agent = createAgent({})
  try {
    const status = await agent.connect({
      deviceName: args.name,
      code: args.code,
      serverUrl: args.server,
      link: args.link,
    })
    console.log(`状态：${status.statusLabel}（${status.modeLabel ?? '未选择模式'}，延迟 ${status.latencyMs ?? '—'} ms）`)
    console.log(`记忆根：${status.lingshu.configuredRoot ?? '未配置'}`)
  } catch (error) {
    console.error(`连接失败：${error.message}`)
    process.exitCode = 1
    process.exit(1)
  }
  const shutdown = async () => {
    await agent.disconnect()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  await new Promise(() => {})
} else if (command === 'status') {
  const agent = createAgent({})
  console.log(JSON.stringify(agent.snapshot(), null, 2))
} else {
  console.log('用法：node desktop/index.js <ui|connect|status> [--port] [--code] [--name] [--server]')
  process.exitCode = 1
}
