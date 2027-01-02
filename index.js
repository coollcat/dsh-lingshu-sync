/**
 * 灵枢同步 · DSH 插件（Host 半）
 *
 * 同一份插件在 Web 端与桌面端复用，角色决定行为：
 *   web     Web 端：配对码/设备注册、SSE、记忆目录同步接口
 *   desktop 桌面端：配对、检测/安装/配置灵枢、心跳与同步
 *
 * 所有接口挂在 DSH Web 的前缀路由 /lingshu-sync/api 下，客户端同源调用。
 */
import os from 'node:os'
import path from 'node:path'
import { createAgent } from './lib/agent.js'
import { createLingshu } from './lib/lingshu.js'
import { createMemoryService } from './lib/memory.js'
import { createPluginSync } from './lib/plugin-sync.js'
import { createRegistry } from './lib/registry.js'
import { createSkillSync } from './lib/skill-sync.js'
import { HttpError, createApiRouter, readJson, sendJson } from './server/server.js'

/** 前缀路由固定挂载点；配对链接里的 path 参数与它一致。 */
const MOUNT_PATH = '/lingshu-sync'

/**
 * 路由鉴权：桌面端没有浏览器会话，只能凭配对码/设备 token 访问；
 * 其余（Web 界面、插件状态）要求 DSH 所有者会话。
 */
function authPolicy(request) {
  const pathname = request.url?.pathname ?? ''
  const relative = pathname.startsWith(MOUNT_PATH) ? pathname.slice(MOUNT_PATH.length) : pathname
  if (
    relative === '/api/pair' ||
    relative === '/api/ping' ||
    relative === '/api/health' ||
    relative.startsWith('/api/memory/') ||
    /^\/api\/pairings\/[^/]+\/restore$/.test(relative) ||
    /^\/api\/devices\/[^/]+(\/heartbeat)?$/.test(relative)
  ) {
    return 'anonymous'
  }
  return 'required'
}

export const inject = ['webServer']

const CONFIG_KEYS = new Set([
  'role',
  'site',
  'dataDir',
  'memoryRoot',
  'syncRoot',
  'skillRoot',
  'serverUrl',
  'profileDir',
])

/**
 * Cordis 用 Standard Schema 校验配置（`Config['~standard'].validate`）。
 * 这里内联一个最小实现，避免为几个字段引入外部 schema 库。
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'lingshu-sync',
    validate(value) {
      const input = value ?? {}
      if (typeof input !== 'object' || Array.isArray(input)) {
        return { issues: [{ message: 'config 必须是对象' }] }
      }
      for (const key of Object.keys(input)) {
        if (!CONFIG_KEYS.has(key)) return { issues: [{ message: `未知配置项：${key}` }] }
      }
      const role = input.role ?? 'auto'
      if (!['auto', 'web', 'desktop'].includes(role)) {
        return { issues: [{ message: 'role 必须是 auto、web 或 desktop' }] }
      }
      const site = input.site ?? 'auto'
      if (!['auto', 'server', 'local'].includes(site)) {
        return { issues: [{ message: 'site 必须是 auto、server 或 local' }] }
      }
      for (const key of ['dataDir', 'memoryRoot', 'syncRoot', 'skillRoot', 'serverUrl', 'profileDir']) {
        if (input[key] !== undefined && typeof input[key] !== 'string') {
          return { issues: [{ message: `${key} 必须是字符串` }] }
        }
      }
      return { value: { ...input, role, site } }
    },
  },
}

function readProfileContext(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return null
  try {
    const value = ctx.get('profileContext')
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

function nonEmptyText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

/** 从任意平台的路径文本取 basename，避免在测试/跨平台字符串上依赖 path 的平台规则。 */
function profileBase(value) {
  const text = nonEmptyText(value)
  if (!text) return ''
  return text.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
}

function classifyProfile(value) {
  const name = String(value ?? '').trim().toLowerCase()
  if (name === 'desktop') return 'desktop'
  if (name === 'web' || name === 'headless') return 'web'
  return ''
}

/** 从进程参数里找 --profile 或 .dsh/profiles/<name> 这类运行时线索。 */
function readArgvProfile(argv) {
  const args = Array.isArray(argv) ? argv.map((value) => String(value ?? '')) : []
  let name = ''
  let dir = ''
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!arg) continue
    if (arg === '--profile' && args[index + 1]) {
      if (!name) name = args[index + 1]
      continue
    }
    const inline = /^--profile=(.+)$/.exec(arg)
    if (inline) {
      if (!name) name = inline[1]
      continue
    }
    if (dir) continue
    const normalized = arg.replace(/\\/g, '/')
    const match = /(?:^|\/)profiles\/([^/]+)\/?$/.exec(normalized)
    if (match) {
      dir = arg
      if (!name) name = match[1]
    }
  }
  return { name, dir }
}

function startedDesktopHost(runtime) {
  return Boolean(
    runtime &&
      Array.isArray(runtime.startedBundles) &&
      runtime.startedBundles.some((bundle) => String(bundle) === '@deepseek-ai/dsh-desktop-host'),
  )
}

function looksLikeDesktopElectron(argv, versions) {
  if (versions && versions.electron) return true
  return Array.isArray(argv) && argv.some((arg) => /dsh-desktop-host/i.test(String(arg)))
}

/**
 * 本机属于「服务器」还是「本地」：skill 同步按它决定哪些 skill 落地。
 * 显式配置优先；其次由解析后的 role 决定（desktop=本地，web/headless=服务器）。
 */
export function resolveSite(configured, { role, profileName, profileDir } = {}) {
  if (configured === 'server' || configured === 'local') return configured
  if (role === 'desktop') return 'local'
  if (role === 'web') return 'server'
  const name = classifyProfile(profileName) || classifyProfile(profileBase(profileDir))
  if (name) return name === 'desktop' ? 'local' : 'server'
  return 'server'
}

/**
 * 解析当前进程的 DSH profile/role/site。
 *
 * DSH 0.4.1 的启动器把 profileContext 提供给 Host 插件；它比进程环境可靠：
 * DSH_PROFILE / DSH_PROFILE_DIR 只在模型 shell 工具执行时注入，Desktop Host
 * 进程本身通常没有这两个变量。profileDir 依次取显式配置、显式环境变量、
 * profileContext.dir、其他 runtime 线索（argv），最后才落到默认目录。
 */
export function resolveRuntimeInfo({
  config = {},
  ctx = null,
  env = process.env,
  argv = process.argv,
  versions = process.versions,
  home = os.homedir(),
  cwd = process.cwd(),
} = {}) {
  const runtime = readProfileContext(ctx)
  const runtimeName = nonEmptyText(runtime?.name)
  const runtimeDir = nonEmptyText(runtime?.dir)
  const runtimeBase = profileBase(runtimeDir)
  const envName = nonEmptyText(env?.DSH_PROFILE)
  const envDir = nonEmptyText(env?.DSH_PROFILE_DIR)
  const configuredDir = nonEmptyText(config?.profileDir)
  const argvInfo = readArgvProfile(argv)
  const argvBase = profileBase(argvInfo.dir)

  const configuredRole = config?.role === 'desktop' || config?.role === 'web' ? config.role : ''
  let role = configuredRole
  let roleSource = configuredRole ? 'config' : ''
  const runtimeRole = classifyProfile(runtimeName) || classifyProfile(runtimeBase)
  if (!role && runtimeRole) {
    role = runtimeRole
    roleSource = 'profileContext'
  }
  if (!role && startedDesktopHost(runtime)) {
    role = 'desktop'
    roleSource = 'profileContext'
  }
  if (!role) {
    const envRole = classifyProfile(envName)
    if (envRole) {
      role = envRole
      roleSource = 'DSH_PROFILE'
    }
  }
  if (!role) {
    const argvRole = classifyProfile(argvInfo.name) || classifyProfile(argvBase)
    if (argvRole) {
      role = argvRole
      roleSource = 'argv'
    }
  }
  if (!role) {
    const dirRole = classifyProfile(profileBase(envDir)) || classifyProfile(profileBase(configuredDir))
    if (dirRole) {
      role = dirRole
      roleSource = 'profileDir'
    }
  }
  if (!role && looksLikeDesktopElectron(argv, versions)) {
    role = 'desktop'
    roleSource = 'electron'
  }
  if (!role) {
    role = 'web'
    roleSource = 'default'
  }

  const profileName =
    runtimeName ||
    runtimeBase ||
    envName ||
    argvInfo.name ||
    argvBase ||
    profileBase(envDir) ||
    profileBase(configuredDir) ||
    role

  let profileDirValue = ''
  let profileDirSource = ''
  const dshHomeValue = nonEmptyText(runtime?.home) || nonEmptyText(env?.DSH_HOME) || path.join(home, '.dsh')
  if (configuredDir) {
    profileDirValue = configuredDir
    profileDirSource = 'config'
  } else if (envDir) {
    profileDirValue = envDir
    profileDirSource = 'DSH_PROFILE_DIR'
  } else if (runtimeDir) {
    profileDirValue = runtimeDir
    profileDirSource = 'profileContext'
  } else if (argvInfo.dir) {
    profileDirValue = argvInfo.dir
    profileDirSource = 'argv'
  } else {
    profileDirValue = path.join(dshHomeValue, 'profiles', profileName)
    profileDirSource = 'default'
  }
  const profileDir = path.resolve(cwd, profileDirValue)
  return {
    role,
    roleSource,
    profileName,
    profileDir,
    profileDirSource,
    dshHome: dshHomeValue,
    site: resolveSite(config?.site, { role, profileName, profileDir }),
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{role?:string,dataDir?:string,memoryRoot?:string,syncRoot?:string,serverUrl?:string,profileDir?:string}} config
 */
export function apply(ctx, config = {}) {
  const home = os.homedir()
  const runtime = resolveRuntimeInfo({ config, ctx, home })
  const { role, profileDir, site, dshHome } = runtime
  const dataDir = config.dataDir || path.join(home, '.lingshu-sync', role)
  const syncRoot = config.syncRoot || path.join(home, '.lingshu-sync', 'memory')
  const lingshu = createLingshu({
    getPluginManager: () => ctx.get('pluginManager'),
    // 显式传入 profile：没有 DSH_PROFILE_DIR 的环境里也能检测/安装到当前 profile，
    // 而不是退回「npm 全局安装」（全局安装不会出现在插件页）。
    profileDir,
  })
  // 记忆根：显式配置 > 环境变量 > 灵枢实际写入的 paths.json > 默认位置。
  // 用函数而不是常量：接入设备时 ensureLingshu 可能改写灵枢记忆根，接口要跟着走。
  const explicitMemoryRoot = config.memoryRoot || process.env.MDCG_ROOT || null
  const defaultMemoryRoot = path.join(home, '.dsh', '.dsh-memory', 'data', 'mdcg')
  const resolveMemoryRoot = () =>
    explicitMemoryRoot || lingshu.readConfiguredRoot() || defaultMemoryRoot

  const registry = createRegistry({ file: path.join(dataDir, 'registry.json') })
  const memory = createMemoryService({
    root: resolveMemoryRoot,
    originFile: path.join(dataDir, 'memory-origins.json'),
  })
  const router = createApiRouter({ registry, memory, mountPath: MOUNT_PATH })
  router.startTicker()

  // 双向：任何实例都同时具备「核心」（生成链接/提供记忆接口）与「接入」（使用链接）能力。
  // 安装灵枢时若运行时提供插件管理服务，就装进当前 profile，插件页才可见。
  const agent = createAgent({
    stateDir: path.join(dataDir, 'agent'),
    syncRoot,
    lingshu,
  })
  const pluginSync = createPluginSync({
    stateDir: path.join(dataDir, 'agent'),
    syncRoot,
    memoryRoot: resolveMemoryRoot,
    profileDir,
    getDeviceName: () => agent.getConfig()?.deviceName,
    getSettings: () => ctx.get('settings'),
    getPluginManager: () => ctx.get('pluginManager'),
    getCredentials: () => ctx.get('credentials'),
    dshHome,
    // 状态轮询频繁，settings 描述与凭据巡检在短时间内可复用；本机设置变更由写操作主动失效。
    descriptorTtlMs: 6000,
    refreshMinIntervalMs: 3000,
  })
  const skillSync = createSkillSync({
    stateDir: path.join(dataDir, 'agent'),
    syncRoot,
    memoryRoot: resolveMemoryRoot,
    skillRoot: config.skillRoot || path.join(home, '.dsh', 'skills'),
    deviceId: pluginSync.deviceId(),
    deviceName: () => agent.getConfig()?.deviceName ?? '',
    site,
  })
  agent.log(
    `插件已加载：role=${role}，profile=${profileDir}，state=${path.join(dataDir, 'agent')}，已保存对端 ${agent.snapshot().peerCount} 个`,
  )
  const pluginSyncState = pluginSync.snapshot()
  agent.log(
    `插件同步：settings=${pluginSyncState.settingsAvailable}，插件 ${pluginSyncState.summary.total}，需同步 ${pluginSyncState.summary.sync}，待确认 ${pluginSyncState.summary.pending}`,
  )
  // 启动时发布一次：分类可能早就保存过，但换了设备/根目录后发布文档还不存在，
  // 不发布的话对端永远看不到本机的插件同步决定。
  ;(async () => {
    try {
      // 先解析凭据，再发布：设置/地图 Key/静音状态由 refresh 统一读取。
      await pluginSync.refresh()
      pluginSync.publish()
    } catch (error) {
      agent.log(`插件同步发布失败：${error.message}`)
    }
  })()
  // 设置/地图 Key/静音状态可能在插件自己的界面或文件里变化，主机侧定时检测并发布；
  // 不能只依赖页面轮询，窗口最小化时页面可能暂停轮询。
  ctx.effect(() => {
    const timer = setInterval(() => {
      void pluginSync.refresh().catch((error) => agent.log(`插件同步刷新失败：${error.message}`))
    }, 5000)
    timer.unref?.()
    return () => clearInterval(timer)
  })
  try {
    skillSync.publish()
  } catch (error) {
    agent.log(`Skill 同步发布失败：${error.message}`)
  }
  // 插件重载/DSH 重启后自动恢复已保存的对端；失败只标记错误，不删除配置。
  void agent.resumeAll()

  ctx.logger?.info?.(`[lingshu-sync] role=${role} profile=${profileDir} data=${dataDir} memory=${resolveMemoryRoot()}`)

  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({
      kind: 'prefix',
      path: `${MOUNT_PATH}/api`,
      auth: authPolicy,
      handler: async (req, res) => {
        try {
        const url = new URL(req.url, 'http://localhost')
        const pathname = url.pathname.replace(new RegExp(`^${MOUNT_PATH}`), '') || '/'

        if (pathname === '/api/plugin/status' && (req.method ?? 'GET') === 'GET') {
          // 状态轮询频繁：刷新在后台合流执行，不阻塞本次响应，结果由下一次轮询带回。
          void pluginSync
            .refresh()
            .catch((error) => agent.log(`插件同步刷新失败：${error.message}`))
          sendJson(res, 200, {
            ok: true,
            role,
            mountPath: MOUNT_PATH,
            devices: registry.listDevices(),
            profiles: registry.getProfiles(),
            memoryRoot: resolveMemoryRoot(),
            syncRoot,
            agent: agent.snapshot(),
            pluginSync: pluginSync.snapshot(),
            skillSync: skillSync.snapshot(),
            onboarding: registry.getSettings().onboarding ?? null,
          })
          return
        }

        if (pathname === '/api/plugin/onboarding' && (req.method ?? 'GET') === 'GET') {
          sendJson(res, 200, { ok: true, onboarding: registry.getSettings().onboarding ?? null })
          return
        }

        if (pathname === '/api/plugin/onboarding' && req.method === 'PUT') {
          const body = await readJson(req)
          const result = registry.updateSettings({ onboarding: body })
          if (!result.ok) {
            sendJson(res, 400, { ok: false, error: result.error })
            return
          }
          // 引导里的『同步灵枢记忆』同时落成插件同步分类，避免完成引导后仍需逐项确认。
          if (typeof body?.syncLingshu === 'boolean') {
            try {
              pluginSync.update({
                pluginId: '@furongjun1999/dsh-memory',
                category: body.syncLingshu ? 'sync' : 'no-sync',
                confirmed: true,
              })
            } catch (error) {
              agent.log(`引导更新灵枢同步分类失败：${error.message}`)
            }
          }
          sendJson(res, 200, { ok: true, onboarding: result.settings.onboarding ?? null })
          return
        }

        if (pathname === '/api/plugin/lingshu' && (req.method ?? 'GET') === 'GET') {
          sendJson(res, 200, { ok: true, lingshu: agent.detect() })
          return
        }

        if (pathname === '/api/plugin/lingshu' && req.method === 'POST') {
          const body = await readJson(req)
          if (body.action !== 'install') {
            sendJson(res, 400, { ok: false, error: '未知动作' })
            return
          }
          try {
            const result = await agent.installLingshu()
            sendJson(res, result.ok ? 200 : 500, {
              ok: result.ok,
              ...(result.error ? { error: result.error } : {}),
              result,
            })
          } catch (error) {
            sendJson(res, 500, { ok: false, error: error.message })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync' && (req.method ?? 'GET') === 'GET') {
          sendJson(res, 200, { ok: true, pluginSync: pluginSync.snapshot() })
          return
        }

        if (pathname === '/api/plugin/plugin-sync' && req.method === 'PUT') {
          const body = await readJson(req)
          try {
            await pluginSync.refresh({ publishChanges: false, force: true })
            sendJson(res, 200, { ok: true, pluginSync: pluginSync.update(body) })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync/apply' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const result = await pluginSync.apply(body)
            sendJson(res, 200, { ok: true, result, pluginSync: pluginSync.snapshot() })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, pluginSync: pluginSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync/reset' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            sendJson(res, 200, { ok: true, pluginSync: pluginSync.reset(body) })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, pluginSync: pluginSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync/apply-package' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const result = await pluginSync.applyPackage(body)
            sendJson(res, 200, { ok: true, result, pluginSync: pluginSync.snapshot() })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, pluginSync: pluginSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync/install' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const result = await pluginSync.install(body)
            sendJson(res, 200, { ok: true, result, pluginSync: pluginSync.snapshot() })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, pluginSync: pluginSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/plugin-sync/restart-ack' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            sendJson(res, 200, { ok: true, pluginSync: pluginSync.ackRestart(body) })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, pluginSync: pluginSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/skill-sync' && (req.method ?? 'GET') === 'GET') {
          sendJson(res, 200, { ok: true, skillSync: skillSync.snapshot() })
          return
        }

        if (pathname === '/api/plugin/skill-sync' && req.method === 'PUT') {
          const body = await readJson(req)
          try {
            sendJson(res, 200, { ok: true, skillSync: skillSync.update(body) })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message })
          }
          return
        }

        if (pathname === '/api/plugin/skill-sync/apply' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const result = await skillSync.apply(body)
            sendJson(res, 200, { ok: true, result: result.results, skillSync: result.snapshot })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, skillSync: skillSync.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/skill-sync/remove' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const result = skillSync.remove(body)
            sendJson(res, 200, {
              ok: true,
              result: {
                ok: result.ok,
                error: result.error ?? null,
                removed: result.removed ?? false,
                backup: result.backup ?? null,
              },
              skillSync: result.snapshot,
            })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message })
          }
          return
        }

        if (pathname === '/api/plugin/skill-sync/reset' && req.method === 'POST') {
          sendJson(res, 200, { ok: true, skillSync: skillSync.reset() })
          return
        }

        if (pathname === '/api/plugin/skill-sync/scan' && req.method === 'POST') {
          sendJson(res, 200, { ok: true, skillSync: skillSync.scan() })
          return
        }

        if (pathname === '/api/plugin/connect' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            const snapshot = await agent.connect(body)
            sendJson(res, 200, { ok: true, agent: snapshot })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, agent: agent.snapshot() })
          }
          return
        }

        if (pathname === '/api/plugin/disconnect' && req.method === 'POST') {
          const body = await readJson(req)
          sendJson(res, 200, { ok: true, agent: await agent.disconnect(body.peerId) })
          return
        }

        if (pathname === '/api/plugin/resume' && req.method === 'POST') {
          const body = await readJson(req)
          try {
            sendJson(res, 200, { ok: true, agent: await agent.resume(body.peerId) })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: error.message, agent: agent.snapshot() })
          }
          return
        }

        const ownerDeviceMatch = /^\/api\/plugin\/devices\/([^/]+)$/.exec(pathname)
        if (ownerDeviceMatch && req.method === 'DELETE') {
          const result = registry.removeDevice(decodeURIComponent(ownerDeviceMatch[1]))
          if (!result.ok) {
            sendJson(res, result.status ?? 404, { ok: false, error: result.error })
            return
          }
          router.broadcastDevices()
          sendJson(res, 200, { ok: true, removed: result.name })
          return
        }

        const ownerDeviceAliasMatch = /^\/api\/plugin\/devices\/([^/]+)\/alias$/.exec(pathname)
        if (ownerDeviceAliasMatch && req.method === 'PUT') {
          const body = await readJson(req)
          const result = registry.setDeviceAlias(decodeURIComponent(ownerDeviceAliasMatch[1]), body.alias)
          if (!result.ok) {
            sendJson(res, result.status ?? 404, { ok: false, error: result.error })
            return
          }
          router.broadcastDevices()
          sendJson(res, 200, { ok: true, device: result.device })
          return
        }

        url.pathname = pathname
        const handled = await router.handle(req, res, url)
        if (!handled) sendJson(res, 404, { ok: false, error: '接口不存在' })
        } catch (error) {
          const status =
            error instanceof HttpError
              ? error.status
              : Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
                ? error.status
                : 500
          if (status >= 500) {
            const message = `[lingshu-sync] 请求处理失败：${error?.stack ?? error?.message ?? error}`
            if (typeof ctx.logger?.error === 'function') ctx.logger.error(message)
            else if (typeof ctx.logger?.warn === 'function') ctx.logger.warn(message)
            else console.error(message)
          }
          if (!res.headersSent) {
            sendJson(res, status, {
              ok: false,
              error: error?.message || (status === 500 ? '服务内部错误' : '请求失败'),
            })
          } else if (!res.writableEnded) {
            res.end()
          }
        }
      },
    })
    return () => {
      disposeRoute()
      router.close()
      void agent.shutdown()
    }
  }, 'lingshu-sync: routes')
}
