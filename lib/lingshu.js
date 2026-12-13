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

const DEFAULT_NPM_SPEC = '@furongjun1999/dsh-memory'
const DEFAULT_PIP_SPEC = 'md-cg'

function stamp(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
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
 */
export function createLingshu({
  home = os.homedir(),
  env = process.env,
  run = spawnSync,
  now = () => new Date(),
} = {}) {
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
    const list = [env.LINGSHU_PYTHON, 'python3', 'python'].filter(Boolean)
    return [...new Set(list)]
  }

  /** 检测：python 能 import md_cg，或 lingshu CLI 在 PATH 上。 */
  function detect() {
    const attempts = []
    for (const python of pythonCandidates()) {
      const result = run(python, ['-c', 'import md_cg; print(md_cg.__file__)'], { encoding: 'utf8' })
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
    const cli = run('lingshu', ['--help'], { encoding: 'utf8' })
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
   * 静默安装：先 npm 全局装插件包，再逐个 python 尝试 pip。
   * 失败时返回完整日志（需求 5：不允许静默失败）。
   */
  function install({
    npmSpec = env.LINGSHU_NPM_SPEC || DEFAULT_NPM_SPEC,
    pipSpec = env.LINGSHU_PIP_SPEC || DEFAULT_PIP_SPEC,
    timeoutMs = 300_000,
    log = () => {},
  } = {}) {
    const lines = []
    log(`未检测到灵枢，开始静默安装（npm: ${npmSpec}）`)
    const npmCommand = `npm install -g --silent --no-fund --no-audit ${npmSpec}`
    const npm = run('npm', ['install', '-g', '--silent', '--no-fund', '--no-audit', npmSpec], {
      encoding: 'utf8',
      timeout: timeoutMs,
    })
    lines.push(summarize(npmCommand, npm))
    if (npm.status === 0) {
      log('npm 安装成功')
      return { ok: true, log: lines.join('\n') }
    }
    for (const python of pythonCandidates()) {
      const command = `${python} -m pip install --quiet --disable-pip-version-check ${pipSpec}`
      log(`npm 失败，尝试 ${command}`)
      const result = run(
        python,
        ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', pipSpec],
        { encoding: 'utf8', timeout: timeoutMs },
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
      fs.copyFileSync(file, backup)
    }
    const next = { ...(previous ?? {}), root: path.resolve(root) }
    fs.writeFileSync(file, JSON.stringify(next, null, 2))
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
