/**
 * 灵枢同步 · 桌面端灵枢管理
 *
 * 检测本机是否已安装灵枢；缺失时执行静默安装；把记忆根写入
 * <状态根>/paths.json（写前备份，绝不静默覆盖）。
 * 外部命令通过注入的 `run` 执行，测试可完全替换。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const NPM_PACKAGE = '@furongjun1999/dsh-memory'
const DEFAULT_NPM_SPEC = NPM_PACKAGE
/**
 * md_cg 随 npm 包分发，PyPI 上没有 md-cg 包；默认不做 pip 回退。
 * 只有显式设置 LINGSHU_PIP_SPEC 时才尝试（例如内部镜像上的同源包）。
 */
const DEFAULT_PIP_SPEC = ''

function stamp(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
}

function describeBundleError(error) {
  if (!error) return ''
  if (typeof error === 'string') return error
  const parts = []
  if (error.code !== undefined) parts.push(String(error.code))
  if (error.diagnostic !== undefined) {
    parts.push(
      typeof error.diagnostic === 'string' ? error.diagnostic : JSON.stringify(error.diagnostic),
    )
  }
  if (!parts.length && error.message) parts.push(String(error.message))
  return parts.join(' — ')
}

function summarize(command, result) {
  const lines = [
    `$ ${command}`,
    `  exit=${result.status ?? 'null'}${result.error ? ` error=${result.error.code ?? result.error.message}` : ''}`,
  ]
  const stdout = String(result.stdout ?? '').trim()
  const stderr = String(result.stderr ?? '').trim()
  if (stdout) lines.push(`  stdout: ${stdout.split('\n').slice(-20).join('\n          ')}`)
  if (stderr) lines.push(`  stderr: ${stderr.split('\n').slice(-20).join('\n          ')}`)
  return lines.join('\n')
}

/**
 * @param {object} [options]
 * @param {string} [options.home] 家目录（测试可注入）
 * @param {Record<string,string|undefined>} [options.env]
 * @param {typeof spawnSync} [options.run]
 * @param {() => Date} [options.now]
 * @param {NodeJS.Platform} [options.platform]
 */
export function createLingshu({
  home = os.homedir(),
  env = process.env,
  run = spawnSync,
  now = () => new Date(),
  platform = process.platform,
  getPluginManager = null,
  profileDir = env.DSH_PROFILE_DIR || null,
} = {}) {
  const isWindows = platform === 'win32'
  let packageDirCache = null

  /**
   * Windows 上 npm / lingshu 是 .cmd 包装，Node 必须经 shell 才能启动；
   * 直接 spawn 会得到 ENOENT（npm）或 EINVAL（npm.cmd）。
   */
  function spawnOptions(extra = {}) {
    return isWindows ? { ...extra, shell: true } : extra
  }

  function stateRoot() {
    if (env.MDCG_STATE_ROOT) return path.resolve(env.MDCG_STATE_ROOT)
    if (env.DSH_HOME) return path.join(path.resolve(env.DSH_HOME), '.dsh-memory')
    return path.join(home, '.dsh', '.dsh-memory')
  }

  function pathsFile() {
    return path.join(stateRoot(), 'paths.json')
  }

  function readConfiguredRoot() {
    try {
      const data = JSON.parse(fs.readFileSync(pathsFile(), 'utf8'))
      return typeof data.root === 'string' ? data.root : null
    } catch {
      return null
    }
  }

  function pythonCandidates() {
    const list = [env.LINGSHU_PYTHON]
    // Windows 上 python3 往往只是应用商店占位符（退出码 9009），优先真实解释器。
    if (isWindows) list.push('python', 'py', 'python3')
    else list.push('python3', 'python')
    return [...new Set(list.filter(Boolean))]
  }

  function hasBrain(dir) {
    return Boolean(dir) && fs.existsSync(path.join(dir, 'md_cg', '__init__.py'))
  }

  /**
   * md_cg（灵枢大脑）随 @furongjun1999/dsh-memory 分发，可能装在：
   * 当前 DSH profile、DSH_HOME 下其他 profile、家目录 profile、PYTHONPATH、全局 npm。
   * 先查本地目录（快且确定），最后才问 npm。
   */
  function packageCandidates() {
    const profile = env.DSH_PROFILE || (profileDir ? path.basename(profileDir) : 'web')
    const dirs = []
    const push = (value) => {
      if (!value) return
      const resolved = path.resolve(String(value))
      if (!dirs.includes(resolved)) dirs.push(resolved)
    }
    push(env.LINGSHU_PACKAGE_DIR)
    // profileDir 可能来自插件配置而不是环境变量；两者都要查。
    if (profileDir) push(path.join(path.resolve(profileDir), 'node_modules', ...NPM_PACKAGE.split('/')))
    if (env.DSH_HOME) {
      push(path.join(path.resolve(env.DSH_HOME), 'profiles', profile, 'node_modules', ...NPM_PACKAGE.split('/')))
    }
    push(path.join(home, '.dsh', 'profiles', profile, 'node_modules', ...NPM_PACKAGE.split('/')))
    for (const entry of String(env.PYTHONPATH ?? '').split(path.delimiter).filter(Boolean)) push(entry)
    if (packageDirCache) push(packageDirCache)
    return dirs
  }

  function packageDir() {
    if (hasBrain(packageDirCache)) return packageDirCache
    for (const dir of packageCandidates()) {
      if (hasBrain(dir)) {
        packageDirCache = dir
        return dir
      }
    }
    const result = run('npm', ['root', '-g'], spawnOptions({ encoding: 'utf8' }))
    const root = String(result.stdout ?? '')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .pop()
    if (result.status !== 0 || !root) return null
    const dir = path.join(root, ...NPM_PACKAGE.split('/'))
    if (!hasBrain(dir)) return null
    packageDirCache = dir
    return dir
  }

  /** 检测：python 能 import md_cg，或 lingshu CLI 在 PATH 上。 */
  function detect() {
    const attempts = []
    const brainDir = packageDir()
    for (const python of pythonCandidates()) {
      const options = { encoding: 'utf8' }
      // md_cg 不装进 site-packages，只在 npm 包目录里可导入。
      if (brainDir) options.cwd = brainDir
      const result = run(python, ['-c', 'import md_cg; print(md_cg.__file__)'], options)
      attempts.push({ command: `${python} -c "import md_cg"`, status: result.status })
      if (result.status === 0) {
        return {
          installed: true,
          via: `python:${python}`,
          detail: String(result.stdout ?? '').trim(),
          stateRoot: stateRoot(),
          pathsFile: pathsFile(),
          configuredRoot: readConfiguredRoot(),
          attempts,
        }
      }
    }
    const cli = run('lingshu', ['--help'], spawnOptions({ encoding: 'utf8' }))
    attempts.push({ command: 'lingshu --help', status: cli.status })
    if (cli.status === 0) {
      return {
        installed: true,
        via: 'lingshu-cli',
        detail: 'lingshu CLI',
        stateRoot: stateRoot(),
        pathsFile: pathsFile(),
        configuredRoot: readConfiguredRoot(),
        attempts,
      }
    }
    return {
      installed: false,
      via: null,
      detail: null,
      stateRoot: stateRoot(),
      pathsFile: pathsFile(),
      configuredRoot: readConfiguredRoot(),
      attempts,
    }
  }

  /**
   * 静默安装。在 DSH 里优先交给插件管理器：它把包装进当前 profile 的依赖
   * 并启用 bundle，插件页才能看到灵枢。没有 profile 的独立运行时才退回
   * npm 全局安装；有 profile 却装不进 profile 时明确报错，绝不假装成功。
   * 失败时返回完整日志（不允许静默失败）。
   */
  async function install({
    npmSpec = env.LINGSHU_NPM_SPEC || DEFAULT_NPM_SPEC,
    pipSpec = env.LINGSHU_PIP_SPEC || DEFAULT_PIP_SPEC,
    timeoutMs = 300_000,
    log = () => {},
  } = {}) {
    const lines = []
    const manager = typeof getPluginManager === 'function' ? getPluginManager() : null
    if (manager?.installBundle) {
      const command = `pluginManager.installBundle(${JSON.stringify(npmSpec)})`
      log(`未检测到灵枢，通过 DSH 插件管理器安装 ${npmSpec}（写入当前 profile）`)
      try {
        const result = await manager.installBundle(npmSpec, {})
        const application =
          result?.application ?? (result?.error || result?.ok === false ? 'failed' : 'applied')
        const errorDetail = describeBundleError(result?.error)
        lines.push(`$ ${command}`, `  application=${application}${result?.changed === false ? ' changed=false' : ''}`)
        if (errorDetail) lines.push(`  error: ${errorDetail}`)
        if (result?.restartReason) lines.push(`  restartReason: ${result.restartReason}`)
        const output = String(result?.packageResult?.output ?? '').trim()
        if (output) {
          lines.push(`  output: ${output.split('\n').slice(-40).join('\n          ')}`)
        }
        if (application === 'failed' || application === 'cancelled') {
          const message = application === 'cancelled' ? '灵枢安装已取消' : '灵枢安装失败'
          log(`${message}${errorDetail ? `（${errorDetail}）` : ''}`)
          return {
            ok: false,
            error: message,
            log: lines.join('\n'),
            via: 'profile',
            application,
            needsRestart: false,
            restartReason: result?.restartReason ?? null,
          }
        }
        const needsRestart = application === 'restart-required'
        if (needsRestart) {
          lines.push(`  安装完成，但需要重启 DSH 后生效（原因：${result?.restartReason ?? 'unknown'}）`)
          log('插件管理器安装完成，需要重启 DSH 后生效')
        } else {
          log('插件管理器安装成功')
        }
        return {
          ok: true,
          log: lines.join('\n'),
          via: 'profile',
          application,
          needsRestart,
          restartReason: result?.restartReason ?? null,
        }
      } catch (error) {
        lines.push(`$ ${command}`, `  error: ${error.message}`)
        log('插件管理器安装失败，见错误日志')
        return { ok: false, error: '灵枢安装失败', log: lines.join('\n'), via: 'profile', needsRestart: false }
      }
    }
    if (profileDir) {
      // 全局安装不会出现在 DSH 插件页；宁可报错也不要制造「装好了却看不见」。
      lines.push(
        `  当前 DSH 未提供插件管理服务；请在 DSH 插件页安装 ${NPM_PACKAGE}`,
        `  （profile：${profileDir}）`,
      )
      log('灵枢安装失败：没有插件管理服务，不能写入 profile')
      return { ok: false, error: '灵枢安装失败', log: lines.join('\n') }
    }
    log(`未检测到灵枢，开始静默安装（npm: ${npmSpec}）`)
    const npmCommand = `npm install -g --silent --no-fund --no-audit ${npmSpec}`
    const npm = run(
      'npm',
      ['install', '-g', '--silent', '--no-fund', '--no-audit', npmSpec],
      spawnOptions({ encoding: 'utf8', timeout: timeoutMs }),
    )
    lines.push(summarize(npmCommand, npm))
    if (npm.status === 0) {
      log('npm 安装成功')
      return { ok: true, log: lines.join('\n') }
    }
    if (!pipSpec) {
      lines.push(
        `  （md_cg 随 ${NPM_PACKAGE} 分发，PyPI 上没有 md-cg；未设置 LINGSHU_PIP_SPEC，跳过 pip 回退）`,
      )
      log('灵枢安装失败，见错误日志')
      return { ok: false, error: '灵枢安装失败', log: lines.join('\n') }
    }
    for (const python of pythonCandidates()) {
      const command = `${python} -m pip install --quiet --disable-pip-version-check ${pipSpec}`
      log(`npm 失败，尝试 ${command}`)
      const result = run(
        python,
        ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', pipSpec],
        spawnOptions({ encoding: 'utf8', timeout: timeoutMs }),
      )
      lines.push(summarize(command, result))
      if (result.status === 0) {
        log('pip 安装成功')
        return { ok: true, log: lines.join('\n') }
      }
    }
    log('灵枢安装失败，见错误日志')
    return { ok: false, error: '灵枢安装失败', log: lines.join('\n') }
  }

  /**
   * 配置记忆根：备份原 paths.json 后写入新 root。
   * 返回 previousRoot，供界面提示“原记忆根已备份”。
   */
  function configure({ root } = {}) {
    if (!root) return { ok: false, error: '缺少记忆根路径' }
    const dir = stateRoot()
    fs.mkdirSync(dir, { recursive: true })
    const file = pathsFile()
    let previous = null
    let backup = null
    if (fs.existsSync(file)) {
      try {
        previous = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        previous = null
      }
      backup = `${file}.bak-${stamp(now())}`
      // 同一秒内多次配置不能互相覆盖唯一备份。
      let counter = 1
      while (fs.existsSync(backup)) backup = `${file}.bak-${stamp(now())}-${counter++}`
      fs.copyFileSync(file, backup)
    }
    const next = { ...(previous ?? {}), root: path.resolve(root) }
    // 先写临时文件再换名：崩溃时不会留下半个 paths.json。
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2))
    fs.renameSync(tmp, file)
    return {
      ok: true,
      pathsFile: file,
      backup,
      previousRoot: typeof previous?.root === 'string' ? previous.root : null,
      root: next.root,
    }
  }

  return { stateRoot, pathsFile, readConfiguredRoot, detect, install, configure }
}
