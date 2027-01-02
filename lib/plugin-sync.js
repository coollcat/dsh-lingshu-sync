/**
 * 灵枢同步 · 插件同步
 *
 * 目标：把各设备上的 DSH 插件配置按「是否同步」分类，并让确认过的配置在设备间
 * 互通。插件分类必须逐个确认，不确定的一律标为 pending，绝不猜测。
 *
 * 数据流：
 *   - 本机策略与选择保存在 <stateDir>/plugin-sync.json。
 *   - 每台设备把自己的分类与选定配置发布到
 *     <同步根>/_plugin_sync/devices/<deviceId>.json；该目录随记忆同步复制到
 *     其他设备，因此每个文件只有一个写者，不会产生并发写冲突。
 *   - 「同步根」不止一个：桌面端接入时同步的是 syncRoot，而 Web 核心端对外
 *     提供的是 memoryRoot。发布时两个根都写，读端按设备 id 合并，这样无论
 *     设备扮演核心还是接入端，发布都能被对端拉到。
 *   - 其他设备的发布文档只读展示；用户确认后可经 DSH settings 服务应用到本机。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isConflictCopyPath, isSyncableMemoryPath } from './memory-files.js'

export const CATEGORIES = ['builtin', 'no-sync', 'sync', 'pending']
export const CATEGORY_LABELS = {
  builtin: 'DSH 自带',
  'no-sync': '不同步',
  sync: '需同步',
  pending: '待确认',
}

const PUBLISH_DIR = '_plugin_sync'
const DEVICES_DIR = 'devices'
const PACKAGES_DIR = 'packages'
const MAX_PACKAGE_BYTES = 32 * 1024 * 1024
const MAX_PACKAGE_FILES = 4000
const PACKAGE_EXCLUDES = new Set([
  'node_modules',
  '.git',
  '.lingshu-sync',
  '.cache',
  'coverage',
])

/**
 * 插件元数据：说明、字段标签，以及明确的安全策略（例如同步插件自身 no-sync）。
 * sync / pending 不在这里自动生效，必须由用户在界面上确认；实验性插件另有固定策略。
 */
const KNOWN_PLUGINS = {
  '@furongjun1999/dsh-memory': {
    category: 'sync',
    reason: '灵枢记忆插件：自动记忆、工具面与互维开关会直接影响记忆读写',
    fields: [
      { path: ['serverName'], label: '工具命名空间', type: 'string' },
      {
        path: ['tools'],
        label: '工具集合',
        type: 'select',
        options: ['core', 'brain', 'all'],
      },
      { path: ['memory', 'userMessage'], label: '自动记忆用户消息', type: 'boolean' },
      { path: ['memory', 'assistantMessage'], label: '自动记忆助手回复', type: 'boolean' },
      { path: ['memory', 'toolResult'], label: '自动记忆工具结果', type: 'boolean' },
      { path: ['memory', 'importance'], label: '记忆重要性', type: 'number', min: 0, max: 1 },
      { path: ['mutual', 'enabled'], label: '互维维护', type: 'boolean' },
      { path: ['failOnStartupError'], label: '启动失败即报错', type: 'boolean' },
    ],
  },
  'dsh-fairy-skin': {
    category: 'pending',
    reason: '插件设置保存在自有存储；逐项确认后可跨设备同步外观、地图设置、地图 Key 与模型余额 Key',
    fields: [
      { path: ['storage', 'enabled'], label: '启用 Fairy 皮肤', type: 'boolean', storage: true },
      { path: ['storage', 'motion'], label: '动效强度', type: 'select', options: ['auto', 'full', 'low'], storage: true },
      { path: ['storage', 'eye'], label: '眼睛动画', type: 'boolean', storage: true },
      { path: ['storage', 'wave'], label: '波形动画', type: 'boolean', storage: true },
      { path: ['storage', 'grain'], label: '颗粒效果', type: 'boolean', storage: true },
      { path: ['storage', 'grid'], label: '网格背景', type: 'boolean', storage: true },
      { path: ['storage', 'passiveSessionOpen'], label: '打开会话时不自动激活', type: 'boolean', storage: true },
      { path: ['storage', 'restoreManySessions'], label: '多个会话时恢复上次会话', type: 'boolean', storage: true },
      { path: ['storage', 'optimizeProvider'], label: '提示词优化提供方', type: 'string', storage: true },
      { path: ['storage', 'optimizeModel'], label: '提示词优化模型', type: 'string', storage: true },
      { path: ['storage', 'mapProvider'], label: '地图服务', type: 'select', options: ['amap', 'tencent', 'osm'], storage: true },
      { path: ['storage', 'mapTimeoutMs'], label: '地图超时（毫秒）', type: 'number', min: 1000, max: 60000, storage: true },
      { path: ['storage', 'mapMaxQps'], label: '地图最大 QPS', type: 'number', min: 1, max: 20, storage: true },
      { path: ['storage', 'chatWidth'], label: '会话宽度', type: 'select', options: ['standard', 'wide', 'full', 'custom'], storage: true },
      { path: ['storage', 'chatWidthPx'], label: '会话宽度（像素）', type: 'number', min: 320, max: 2400, storage: true },
      { path: ['storage', 'composerWidth'], label: '输入框宽度', type: 'select', options: ['match', 'full'], storage: true },
      { path: ['credential', 'AMAP_API_KEY'], label: '高德地图 API Key', type: 'string', credential: true },
      { path: ['credential', 'TENCENT_MAP_KEY'], label: '腾讯地图 API Key', type: 'string', credential: true },
      { path: ['credential', 'OPENCODE_GO_API_KEY'], label: 'OpenCode Go API Key（余额）', type: 'string', credential: true },
      { path: ['credential', 'DEEPSEEK_API_KEY'], label: 'DeepSeek 官方 API Key（余额）', type: 'string', credential: true },
    ],
  },
  'dsh-free-search': {
    category: 'pending',
    reason: '搜索设置经 DSH settings 同步；各引擎 API Key 从本机凭据中心按白名单逐项同步',
    fields: [
      ['ANYSEARCH_API_KEY', 'AnySearch API Key'],
      ['EXA_API_KEY', 'Exa API Key'],
      ['TAVILY_API_KEY', 'Tavily API Key'],
      ['KEENABLE_API_KEY', 'Keenable API Key'],
      ['FIRECRAWL_API_KEY', 'Firecrawl API Key'],
      ['PARALLEL_API_KEY', 'Parallel API Key'],
      ['ZHIPU_API_KEY', '智谱 API Key'],
      ['PERPLEXITY_API_KEY', 'Perplexity API Key'],
      ['SERPBASE_API_KEY', 'SerpBase API Key'],
      ['SERPER_API_KEY', 'Serper API Key'],
      ['SERPLY_API_KEY', 'Serply API Key'],
      ['GOOGLE_CSE_API_KEY', 'Google CSE API Key'],
      ['METASO_API_KEY', '秘塔 API Key'],
      ['YANDEX_API_KEY', 'Yandex API Key'],
      ['TENCENTCLOUD_WSA_APIKEY', '腾讯元宝 API Key'],
      ['SEARCHAPI_API_KEY', 'SearchApi API Key'],
      ['SERPAPI_API_KEY', 'SerpApi API Key'],
      ['OPENALEX_API_KEY', 'OpenAlex API Key'],
      ['SEMANTIC_SCHOLAR_API_KEY', 'Semantic Scholar API Key'],
      ['CONTEXT7_API_KEY', 'Context7 API Key'],
      ['DEEPSEEK_API_KEY', 'DeepSeek 官方 API Key'],
      ['DEEPSEEK_TOOLS_API_KEY', 'DeepSeek Deep Research API Key'],
      ['SAUCENAO_API_KEY', 'SauceNAO API Key'],
      ['GOOGLE_VISION_API_KEY', 'Google Vision API Key'],
      ['DEEPSEEK_FETCH_API_KEY', 'DeepSeek Fetch API Key'],
      ['YOUCOM_API_KEY', 'You.com API Key'],
      ['DOUBAO_SEARCH_API_KEY', '豆包搜索 API Key'],
      ['ZHIHU_API_KEY', '知乎 API Key'],
    ].map(([ref, label]) => ({ path: ['credential', ref], label, type: 'string', credential: true })),
  },
  'lingshu-mute': {
    category: 'pending',
    reason: '灵枢记忆静音状态：勾选同步后，会话/工作区静音设置随插件发布并同步到服务器',
    fields: [
      { path: ['mute', 'state'], label: '记忆静音状态', type: 'string', state: 'mute' },
    ],
  },
  'dsh-lingshu-sync': {
    category: 'no-sync',
    reason: '同步机制本身；同步它的配置会造成递归与断线风险',
    fields: [],
  },
  '@xmanrui/dsh-im': {
    category: 'no-sync',
    reason: 'IM 插件：消息通道、登录身份与在线状态属于每台设备自身，不跨设备同步',
    fields: [],
  },
  'dsh-subagent-mmx': {
    category: 'no-sync',
    reason: 'mmx 子代理插件：按本机需要启用，不跨设备同步',
    fields: [],
  },
}

/** npm 包名（含 scope）：与 applyPackage 的校验保持同一口径，安装规格会拼进包名。 */
const PACKAGE_NAME_RE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i
const PACKAGE_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]*$/

/** 代码包默认排除的敏感文件名（与 skill-sync 的规则保持一致）。 */
const SECRET_PACKAGE_FILE = /(^|\/)(\.env(\..*)?|credentials?(\..*)?|id_rsa.*|id_ed25519.*|[^/]+\.(pem|key|p12|pfx))$/i

/** 疑似密钥文本的模式；命中时拒绝发布该代码包。 */
const SECRET_PACKAGE_TEXT = [
  ['私钥文本', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
  ['疑似 API 密钥', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['疑似 GitHub token', /\bghp_[A-Za-z0-9]{30,}/],
  ['疑似 AWS Access Key', /\bAKIA[0-9A-Z]{16}\b/],
]

function isValidPackageName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 214 && PACKAGE_NAME_RE.test(name)
}

function isValidPackageVersion(version) {
  return typeof version === 'string' && version.length > 0 && version.length <= 128 && PACKAGE_VERSION_RE.test(version)
}

/** 路径是否属于默认排除的敏感文件（目录同名也跳过，避免整目录打包）。 */
function isSecretPackagePath(relative) {
  return SECRET_PACKAGE_FILE.test(String(relative ?? '').replaceAll('\\', '/'))
}

/** 返回命中的密钥类型；二进制文件与未命中返回 null。 */
function detectSecretText(content) {
  if (!content || content.includes(0)) return null
  const text = content.toString('utf8')
  for (const [label, pattern] of SECRET_PACKAGE_TEXT) {
    if (pattern.test(text)) return label
  }
  return null
}

/** 插件管理器返回的 error 可能是字符串、{code, diagnostic} 或普通 Error。 */
function describeInstallError(error) {
  if (!error) return ''
  if (typeof error === 'string') return error
  const parts = []
  if (error.code !== undefined) parts.push(String(error.code))
  if (error.diagnostic !== undefined) {
    parts.push(typeof error.diagnostic === 'string' ? error.diagnostic : JSON.stringify(error.diagnostic))
  }
  if (!parts.length && error.message) parts.push(String(error.message))
  return parts.join(' — ')
}

function tailText(value, limit = 4000) {
  const text = String(value ?? '').trim()
  return text.length <= limit ? text : text.slice(-limit)
}

/** 持久化的待重启条目：兼容旧状态缺失该字段，也丢弃畸形条目。 */
function normalizePendingRestart(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || typeof entry.pluginId !== 'string' || !entry.pluginId) continue
    out.push({
      pluginId: entry.pluginId,
      version: typeof entry.version === 'string' ? entry.version : String(entry.version ?? ''),
      at: Number(entry.at) || 0,
      reason: typeof entry.reason === 'string' && entry.reason ? entry.reason : 'package',
    })
  }
  return out
}

/** 按清单逐个文件校验对端包目录；任何缺失/大小/哈希不符都抛出明确错误。 */
function verifyPackageDir(source, manifest) {
  let bytes = 0
  const verified = []
  for (const entry of manifest) {
    const segments = String(entry.path ?? '').split('/')
    if (!segments.length || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
      throw new Error(`包内路径不合法：${entry.path}`)
    }
    const abs = path.join(source, ...segments)
    if (!abs.startsWith(source + path.sep)) throw new Error('包内路径越界')
    if (!fs.existsSync(abs)) throw new Error(`缺少文件：${entry.path}`)
    const stat = fs.statSync(abs)
    if (!stat.isFile()) throw new Error(`不是普通文件：${entry.path}`)
    if (stat.size !== entry.size) throw new Error(`大小不一致：${entry.path}`)
    const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')
    if (hash !== entry.sha256) throw new Error(`校验失败：${entry.path}`)
    verified.push({ ...entry, abs })
    bytes += stat.size
  }
  return { verified, bytes }
}

const SECRET_KEY = /(^|[._-])(token|secret|password|passwd|credential|api[_-]?key|apikey|private[_-]?key)($|[._-])/i
const SECRET_WORDS = new Set(['token', 'secret', 'password', 'passwd', 'credential', 'credentials'])

/**
 * 键名是否像密钥。按 camelCase / 分隔符拆词，覆盖 apiToken、accessKey 这类
 * 字段名正则漏掉的写法；单独的 key 不算，必须与 api/access/private 等组合。
 */
function looksSecretKey(key) {
  const words = String(key ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase())
  if (!words.length) return false
  if (words.some((word) => SECRET_WORDS.has(word))) return true
  const joined = words.join('')
  if (joined.includes('apikey') || joined.includes('privatekey')) return true
  return words.includes('key') && words.some((word) => ['api', 'access', 'private', 'secret'].includes(word))
}

/** 设备 id 会拼进发布/包目录：只接受单段安全字符，防止对端文档越界写。 */
function isValidDeviceId(id) {
  return typeof id === 'string' && id.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
}

/**
 * 实验性插件：默认不同步，也不进入插件选择列表（只能出现在「不同步」分组里）。
 * 约定按包名识别（dsh-experimental-* / *-experimental-*），不靠用户手动标记。
 */
export function isExperimentalPlugin(name) {
  const segments = String(name ?? '').split('/')
  const base = segments[segments.length - 1] ?? ''
  return /(^|-)experimental(-|$)/i.test(base)
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}

function getPath(object, segments) {
  let current = object
  for (const segment of segments) {
    if (current == null || typeof current !== 'object') return undefined
    current = current[segment]
  }
  return current
}

function setPath(object, segments, value) {
  let current = object
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i]
    if (current[segment] == null || typeof current[segment] !== 'object') current[segment] = {}
    current = current[segment]
  }
  current[segments[segments.length - 1]] = value
}

function normalizeNs(ns) {
  return String(ns ?? '').replace(/^include:/, '')
}

function packageSlug(name) {
  return String(name ?? '')
    .replace(/^@/, '')
    .replaceAll('/', '-')
}

/** 值里是否藏着密钥形状的键（数组/对象递归，深度有上限）。 */
function hasSecretKey(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some((item) => hasSecretKey(item, depth + 1))
  return Object.entries(value).some(
    ([key, child]) => looksSecretKey(key) || hasSecretKey(child, depth + 1),
  )
}

function hashJson(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
}

/**
 * 对端发布内容的两个独立指纹：同步项与代码包清单。用于判断「收到的新更新」，
 * 用户确认或应用后记录到 seen，避免同一更新重复弹窗。
 */
function fingerprintsOf(published) {
  return {
    fields: hashJson(published?.fields ?? {}),
    package: hashJson(
      (published?.package?.manifest ?? []).map((entry) => `${entry.path}:${entry.sha256}`),
    ),
  }
}

/** 插件来源：本地 link/file 插件没有 GitHub 之类的远端，可走点对点代码同步。 */
function sourceOf(name, spec, profileDir) {
  const text = String(spec ?? '')
  if (name.startsWith('@deepseek-ai/')) return { kind: 'builtin', spec: text, path: null }
  const local = /^(link|file|portal|workspace):(.+)$/.exec(text)
  if (local) {
    return {
      kind: 'local',
      spec: text,
      path: path.resolve(profileDir, local[2]),
    }
  }
  if (/github|git\+|\.git(#|$)/i.test(text)) return { kind: 'github', spec: text, path: null }
  if (/^https?:/i.test(text)) return { kind: 'remote', spec: text, path: null }
  if (text) return { kind: 'npm', spec: text, path: null }
  const installed = path.join(profileDir, 'node_modules', ...name.split('/'))
  try {
    const real = fs.realpathSync(installed)
    return { kind: 'local', spec: '', path: real }
  } catch {
    return { kind: 'unknown', spec: '', path: null }
  }
}

function packageRoot(plugin, profileDir) {
  if (plugin.source?.path) return plugin.source.path
  const installed = path.join(profileDir, 'node_modules', ...plugin.name.split('/'))
  try {
    return fs.realpathSync(installed)
  } catch {
    return null
  }
}

/**
 * 列出插件目录下要同步的文件。默认排除 node_modules/.git/缓存与冲突副本，
 * include 为空表示全部；exclude 优先于 include。
 */
function walkPackage(root, { include = [], exclude = [] } = {}) {
  const files = []
  let bytes = 0
  const matches = (list, relative) =>
    list.some((prefix) => {
      const clean = String(prefix).replace(/^\/+|\/+$/g, '')
      return clean && (relative === clean || relative.startsWith(`${clean}/`))
    })

  function walk(dir, prefix) {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (PACKAGE_EXCLUDES.has(entry.name)) continue
      if (isConflictCopyPath(entry.name) || entry.name.includes('.tmp-') || entry.name.endsWith('.lock')) {
        continue
      }
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name
      // 敏感文件名默认不进包：.env、私钥、凭据等（与 skill-sync 同一口径）。
      if (isSecretPackagePath(relative)) continue
      if (matches(exclude, relative)) continue
      // 记忆同步会跳过锁文件、.git 元数据与冲突副本；包里也不能有它们，
      // 否则对端按清单校验哈希时必然缺文件。
      if (!isSyncableMemoryPath(relative)) continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(abs, relative)
        continue
      }
      if (!entry.isFile()) continue
      if (include.length && !matches(include, relative)) continue
      const stat = fs.statSync(abs)
      files.push({ path: relative, size: stat.size })
      bytes += stat.size
    }
  }

  walk(root, '')
  files.sort((a, b) => a.path.localeCompare(b.path))
  return { files, bytes }
}

/**
 * DSH settings.describe() 的 schema 是 schemastery `toJSON()` 的信封：
 * `{ uid, refs: { "<id>": { type, meta, dict: { key: <refId> }, list: [...], inner } } }`。
 * 递归展开其中的 object.dict；同时兼容旧版/测试里的 JSON Schema `properties` 结构。
 * 返回 leaf 描述 `{path, label, type, options?, min?, max?, secret?}`。
 */
function flattenSchema(schema, prefix = []) {
  if (!schema || typeof schema !== 'object') return []
  if (schema.properties && typeof schema.properties === 'object') {
    return flattenJsonSchema(schema, prefix)
  }
  return flattenSchemastery(schema)
}

function flattenJsonSchema(schema, prefix = []) {
  const out = []
  for (const [key, property] of Object.entries(schema.properties ?? {})) {
    const segments = [...prefix, key]
    if (property && property.type === 'object' && property.properties) {
      out.push(...flattenJsonSchema(property, segments))
      continue
    }
    const meta = property?.meta && typeof property.meta === 'object' ? property.meta : {}
    const options = Array.isArray(property?.enum)
      ? property.enum
      : property?.const !== undefined
        ? [property.const]
        : undefined
    const field = {
      path: segments,
      label: property?.description || property?.title || meta.description || key,
      type: options ? 'select' : fieldType(property ?? {}),
      source: 'schema',
    }
    if (options) field.options = options
    const min = typeof property?.minimum === 'number' ? property.minimum : meta.min
    const max = typeof property?.maximum === 'number' ? property.maximum : meta.max
    if (Number.isFinite(min)) field.min = min
    if (Number.isFinite(max)) field.max = max
    if (meta.role === 'secret') field.secret = true
    out.push(field)
  }
  return out
}

function flattenSchemastery(envelope) {
  const refs = envelope.refs && typeof envelope.refs === 'object' ? envelope.refs : null
  const out = []
  const hasRef = (key) => Boolean(refs && Object.prototype.hasOwnProperty.call(refs, key))
  const nodeOf = (value) => {
    if (typeof value === 'number') return refs?.[String(value)] ?? {}
    if (typeof value === 'string') return hasRef(value) ? refs[value] : {}
    if (value && typeof value === 'object') {
      const isEnvelopeOnly =
        value.type === undefined &&
        value.dict === undefined &&
        value.properties === undefined &&
        value.list === undefined &&
        value.inner === undefined
      if (isEnvelopeOnly && value.refs && value.uid !== undefined) {
        return value.refs[String(value.uid)] ?? {}
      }
      if (isEnvelopeOnly && value.$ref !== undefined) {
        return hasRef(String(value.$ref)) ? refs[String(value.$ref)] : {}
      }
      if (isEnvelopeOnly && value.ref !== undefined) {
        return hasRef(String(value.ref)) ? refs[String(value.ref)] : {}
      }
      return value
    }
    return {}
  }
  const unwrap = (value) => {
    let node = nodeOf(value)
    const seen = new Set()
    while (node?.type === 'transform' && node.inner !== undefined && !seen.has(node)) {
      seen.add(node)
      node = nodeOf(node.inner)
    }
    return node
  }
  const constValueOf = (node) => {
    if (!node || typeof node !== 'object' || node.type !== 'const') return undefined
    return node.value !== undefined ? node.value : node.meta?.default
  }
  const literalOptions = (node) => {
    const branches =
      node?.type === 'union' || node?.type === 'intersect'
        ? (node.list ?? []).map((item) => unwrap(item))
        : node?.type === 'const'
          ? [node]
          : null
    if (!branches || !branches.length) return null
    if (!branches.every((branch) => branch?.type === 'const')) return null
    const values = branches.map((branch) => constValueOf(branch))
    if (values.some((value) => value === undefined)) return null
    return values
  }
  const typeOf = (node, options) => {
    if (options) return 'select'
    switch (node?.type) {
      case 'boolean':
        return 'boolean'
      case 'number':
      case 'integer':
        return 'number'
      case 'array':
      case 'tuple':
        return 'array'
      case 'object':
      case 'dict':
      case 'any':
        return 'object'
      case 'union':
      case 'intersect': {
        const kinds = new Set(
          (node.list ?? [])
            .map((item) => nodeOf(item))
            .map((branch) => (branch?.type === 'const' ? typeOf(branch) : typeOf(branch, literalOptions(branch)))),
        )
        if (kinds.size === 1) return [...kinds][0]
        // 布尔/数字等混合联合：按 JSON 文本编辑，保存时再还原类型。
        return 'object'
      }
      case 'const':
        if (typeof node.value === 'boolean') return 'boolean'
        if (typeof node.value === 'number') return 'number'
        return 'string'
      default:
        return 'string'
    }
  }
  const pushLeaf = (rawNode, path, key) => {
    const node = unwrap(rawNode)
    const options = literalOptions(node)
    const meta = node.meta && typeof node.meta === 'object' ? node.meta : {}
    const field = {
      path,
      label: typeof meta.description === 'string' && meta.description ? meta.description : key,
      type: typeOf(node, options),
      source: 'schema',
    }
    if (options) field.options = options
    if (Number.isFinite(meta.min)) field.min = meta.min
    if (Number.isFinite(meta.max)) field.max = meta.max
    if (meta.default !== undefined) field.default = meta.default
    if (meta.role === 'secret') field.secret = true
    out.push(field)
  }
  const walkObject = (obj, path, stack = new Set()) => {
    const dict = obj?.dict
    if (!dict || typeof dict !== 'object' || stack.has(obj)) return
    stack.add(obj)
    try {
      for (const [key, raw] of Object.entries(dict)) {
        let child = unwrap(raw)
        if (child?.type === 'object' && child.dict) {
          if (stack.has(child)) {
            pushLeaf(child, [...path, key], key)
            continue
          }
          walkObject(child, [...path, key], stack)
          continue
        }
        if (child?.type === 'intersect' && Array.isArray(child.list)) {
          const objectBranches = child.list
            .map((item) => unwrap(item))
            .filter((branch) => branch?.type === 'object' && branch.dict)
          if (objectBranches.length) {
            for (const branch of objectBranches) walkObject(branch, [...path, key], stack)
            continue
          }
        }
        pushLeaf(child, [...path, key], key)
      }
    } finally {
      stack.delete(obj)
    }
  }
  let root = unwrap(envelope.uid !== undefined ? envelope.uid : envelope)
  if ((!root || (!root.type && !root.dict)) && envelope && (envelope.type || envelope.dict)) {
    root = envelope
  }
  if (root?.type === 'object' && root.dict) walkObject(root, [])
  return out
}

function fieldType(schema) {
  if (Array.isArray(schema.enum)) return 'select'
  if (schema.type === 'boolean') return 'boolean'
  if (schema.type === 'number' || schema.type === 'integer') return 'number'
  if (schema.type === 'array' || schema.type === 'tuple') return 'array'
  if (schema.type === 'object' || schema.type === 'dict') return 'object'
  return 'string'
}

/** 读取 profile 的 cordis.patch.yml 中显式声明的插件条目。 */
export function readPatchEntries(profileDir) {
  const file = path.join(profileDir, 'cordis.patch.yml')
  let lines
  try {
    lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  } catch {
    return []
  }
  const entries = []
  let current = null
  for (const line of lines) {
    const idMatch = /^-\s+id:\s*(.+)$/.exec(line)
    if (idMatch) {
      if (current) entries.push(current)
      current = { id: idMatch[1].trim().replace(/^['"]|['"]$/g, ''), name: null }
      continue
    }
    // 只认条目顶层（两个空格）的 name；模型列表等更深层的 name 不是插件。
    const nameMatch = /^ {2}name:\s*(.+)$/.exec(line)
    if (nameMatch && current) {
      current.name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '')
    }
  }
  if (current) entries.push(current)
  return entries
}

function bundlePatchIds(profileDir, name) {
  const file = path.join(profileDir, 'node_modules', ...name.split('/'), 'cordis.patch.yml')
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return []
  }
  return [...text.matchAll(/^\s*-\s+id:\s*(.+)$/gm)].map((match) =>
    match[1].trim().replace(/^['"]|['"]$/g, ''),
  )
}

function packageVersion(profileDir, name, spec) {
  const pkg = readJson(path.join(profileDir, 'node_modules', ...name.split('/'), 'package.json'))
  return pkg?.version ?? String(spec ?? '').replace(/^[\^~]/, '') ?? ''
}

/**
 * @param {object} options
 * @param {string} options.stateDir 插件状态目录
 * @param {string} options.syncRoot 记忆同步根（发布文档写这里）
 * @param {string} [options.memoryRoot] 核心端记忆根（只读合并）
 * @param {string} options.profileDir DSH profile 目录
 * @param {string} [options.deviceName]
 * @param {string} [options.deviceId] 已有设备 id（测试可注入）
 * @param {object} [options.settings] DSH settings 服务（describe / mutate）
 * @param {() => number} [options.now]
 */
export function createPluginSync({
  stateDir,
  syncRoot,
  memoryRoot,
  profileDir,
  deviceName = '',
  getDeviceName,
  deviceId,
  settings = null,
  getSettings,
  getPluginManager,
  getCredentials,
  credentials = null,
  dshHome = null,
  now = () => Date.now(),
  // 0 = 每次读取都重新向 settings 服务取描述；宿主传入正值让高频状态轮询复用结果。
  descriptorTtlMs = 0,
  // 0 = 每次都刷新；宿主传入正值让状态轮询与后台定时器共用一次刷新结果。
  refreshMinIntervalMs = 0,
} = {}) {
  // 参与记忆同步的所有根目录。桌面端是 syncRoot（= 灵枢记忆根），
  // Web 核心端是 memoryRoot（记忆接口对外提供的目录）。去重并保持顺序。
  // memoryRoot 允许是函数：灵枢记忆根在连接后会被改写，发布目录要跟着解析。
  const publishRoots = () => [
    ...new Set(
      [syncRoot, typeof memoryRoot === 'function' ? memoryRoot() : memoryRoot]
        .filter(Boolean)
        .map((root) => path.resolve(root)),
    ),
  ]
  const stateFile = path.join(stateDir, 'plugin-sync.json')
  const state = loadState()
  const descriptorCache = { at: -Infinity, value: null }
  let refreshPromise = null
  let refreshAt = -Infinity
  let refreshResult = { changed: false, published: false }
  if (deviceId) state.deviceId = deviceId
  if (!state.deviceId) {
    state.deviceId = `ps_${crypto.randomUUID()}`
    saveState()
  }

  /**
   * v1 的 selected 是 {键: 值}（保存即启用）。v2 改成 {键: {enabled, value}}，
   * 旧数据全部按「已启用」迁移，保持升级前已经发布出去的内容不变。
   */
  function normalizeSelected(raw, legacy) {
    if (!raw || typeof raw !== 'object') return {}
    const out = {}
    for (const [pluginId, fields] of Object.entries(raw)) {
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue
      const next = {}
      for (const [key, entry] of Object.entries(fields)) {
        if (legacy) {
          next[key] = { enabled: true, value: entry }
          continue
        }
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
        const normalized = { enabled: entry.enabled !== false }
        if (entry.value !== undefined) normalized.value = entry.value
        next[key] = normalized
      }
      out[pluginId] = next
    }
    return out
  }

  function loadState() {
    const data = readJson(stateFile, {})
    const legacy = (Number(data.version) || 1) < 2
    return {
      version: 2,
      deviceId: typeof data.deviceId === 'string' ? data.deviceId : null,
      categories: data.categories && typeof data.categories === 'object' ? data.categories : {},
      selected: normalizeSelected(data.selected, legacy),
      packageSync:
        data.packageSync && typeof data.packageSync === 'object' ? data.packageSync : {},
      seen: data.seen && typeof data.seen === 'object' ? data.seen : {},
      pendingRestart: normalizePendingRestart(data.pendingRestart),
    }
  }

  function saveState() {
    writeJsonAtomic(stateFile, { ...state, updatedAt: now() })
  }

  function currentSettings() {
    if (typeof getSettings === 'function') return getSettings()
    return settings
  }

  function currentPluginManager() {
    if (typeof getPluginManager === 'function') return getPluginManager()
    return null
  }

  function currentCredentials() {
    if (typeof getCredentials === 'function') return getCredentials()
    return credentials
  }

  /** 只有显式给出 DSH 主目录时，才读取/写入插件自有存储与凭据；测试默认不接触真实用户目录。 */
  const extrasEnabled = typeof dshHome === 'string' && dshHome.trim().length > 0
  const extraHome = extrasEnabled ? path.resolve(dshHome) : null
  const credentialCache = new Map()
  const credentialRefs = [
    ...new Set(
      Object.values(KNOWN_PLUGINS).flatMap((known) =>
        (known.fields ?? []).filter((field) => field.credential).map((field) => field.path[1]),
      ),
    ),
  ]

  async function refreshCredentials() {
    if (!extrasEnabled) return false
    const service = currentCredentials()
    if (!service || typeof service.resolve !== 'function') {
      credentialCache.clear()
      return false
    }
    const next = new Map()
    await Promise.all(
      credentialRefs.map(async (ref) => {
        try {
          const resolved = await service.resolve(ref)
          next.set(ref, typeof resolved?.value === 'string' ? resolved.value : '')
        } catch {
          next.set(ref, '')
        }
      }),
    )
    credentialCache.clear()
    for (const [ref, value] of next) credentialCache.set(ref, value)
    return true
  }

  function credentialValue(ref) {
    return credentialCache.get(ref) ?? ''
  }

  function fairySettingsFile() {
    return path.join(extraHome, 'storages', 'fairy-skin', 'settings.json')
  }

  function readFairySettings() {
    const raw = readJson(fairySettingsFile(), {})
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  }

  function fairySettingValue(key) {
    const value = readFairySettings()[key]
    return value === undefined ? null : value
  }

  function writeFairySettings(patch) {
    const current = readFairySettings()
    writeJsonAtomic(fairySettingsFile(), { ...current, ...patch })
  }

  function muteStateFile() {
    return path.join(extraHome, '.dsh-memory', 'mute.json')
  }

  function readMuteState() {
    const raw = readJson(muteStateFile(), null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const state = sanitizeMuteState(raw)
    return Object.keys(state.sessions).length || Object.keys(state.workspaces).length ? state : null
  }

  function sanitizeMuteState(raw) {
    const state = { version: 1, sessions: {}, workspaces: {}, updatedAt: new Date().toISOString() }
    if (typeof raw.updatedAt === 'string' && raw.updatedAt) state.updatedAt = raw.updatedAt
    for (const bucket of ['sessions', 'workspaces']) {
      const source = raw[bucket]
      if (!source || typeof source !== 'object' || Array.isArray(source)) continue
      for (const [key, value] of Object.entries(source)) {
        if (!key || key.length > 4096 || !value || typeof value !== 'object' || Array.isArray(value)) continue
        const entry = { at: typeof value.at === 'string' ? value.at : new Date().toISOString() }
        if (typeof value.cwd === 'string' && value.cwd) entry.cwd = value.cwd.slice(0, 4096)
        if (value.mode === 'no_read') entry.mode = 'no_read'
        state[bucket][key] = entry
      }
    }
    return state
  }

  function muteSummary(state) {
    if (!state) return ''
    const sessions = Object.keys(state.sessions ?? {}).length
    const workspaces = Object.keys(state.workspaces ?? {}).length
    return `${sessions} 个会话 · ${workspaces} 个工作区`
  }

  function isExtraField(field) {
    return Boolean(field.credential || field.storage || field.state === 'mute')
  }

  /** 对端发布的同步项是否已与本机一致；一致就不必提示。 */
  function sameAsLocal(plugin, publishedFields) {
    const fields = new Map(
      (plugin.fields ?? []).filter((field) => field.enabled).map((field) => [field.path.join('.'), field]),
    )
    for (const [key, value] of Object.entries(publishedFields ?? {})) {
      const field = fields.get(key)
      if (!field) return false
      if (isExtraField(field)) {
        if (JSON.stringify(extraLiveValue(field)) !== JSON.stringify(value)) return false
        continue
      }
      if (field.secret) return false
      if (JSON.stringify(field.selected) !== JSON.stringify(value)) return false
    }
    return true
  }

  /** 自有存储/凭据/静音状态的当前真实值（不读 state.selected 缓存）。 */
  function extraLiveValue(field) {
    if (!isExtraField(field)) return undefined
    if (field.credential) return credentialValue(field.path[1])
    if (field.storage) return fairySettingValue(field.path[1])
    if (field.state === 'mute') return readMuteState()
    return undefined
  }

  function isApplicableField(field) {
    if (!field) return false
    if (isExtraField(field)) return extrasEnabled
    return field.syncable && !field.secret
  }

  function validExtraValue(field, value) {
    if (field.type === 'boolean') return typeof value === 'boolean'
    if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false
      if (field.min !== undefined && value < field.min) return false
      if (field.max !== undefined && value > field.max) return false
      return true
    }
    if (field.type === 'select') return typeof value === 'string' && (field.options ?? []).includes(value)
    if (field.type === 'string') return typeof value === 'string' && value.length <= 4096
    return false
  }

  let liveSignature = null
  function extrasSignature() {
    if (!extrasEnabled) return '{}'
    const out = {}
    for (const [pluginId, category] of Object.entries(state.categories)) {
      if (category?.category !== 'sync') continue
      const known = KNOWN_PLUGINS[pluginId]?.fields ?? []
      const parts = {}
      for (const field of known) {
        if (!isExtraField(field)) continue
        const key = field.path.join('.')
        const saved = state.selected[pluginId]?.[key]
        if (!(saved ? saved.enabled === true : true)) continue
        parts[key] = extraLiveValue(field)
      }
      if (Object.keys(parts).length) out[pluginId] = parts
    }
    return JSON.stringify(out)
  }

  /** 周期性刷新凭据并检测设置/静音变化；变化时自动重新发布。 */
  async function refresh({ publishChanges = true, force = false } = {}) {
    if (!extrasEnabled) return { changed: false, published: false }
    // 状态轮询、后台定时器和写操作可能同时触发刷新：合流成一次，避免重复解析凭据。
    if (refreshPromise) return refreshPromise
    // 短时间内的重复调用直接复用最近一次结果；写操作可传 force 跳过限频。
    if (!force && refreshMinIntervalMs > 0 && now() - refreshAt < refreshMinIntervalMs) {
      return refreshResult
    }
    refreshPromise = (async () => {
      await refreshCredentials()
      const next = extrasSignature()
      const changed = liveSignature !== null && next !== liveSignature
      liveSignature = next
      let published = false
      if (changed && publishChanges) {
        try { publish(); published = true } catch { /* 发布失败由下次 update/apply 返回 */ }
      }
      refreshResult = { changed, published }
      refreshAt = now()
      return refreshResult
    })().finally(() => {
      refreshPromise = null
    })
    return refreshPromise
  }

  function currentDeviceName() {
    if (typeof getDeviceName === 'function') return getDeviceName() || ''
    return deviceName
  }

  // 安装/覆盖前的统一拦截：同步策略、实验性、DSH 自带、@local 代码包来源都不能走 npm 安装，
  // 本机明确设为「不同步」的插件也不能被远端安装偷偷覆盖。
  function installBlockedReason(pluginId) {
    if (pluginId === 'dsh-lingshu-sync') return '同步插件本身不能安装'
    if (pluginId.startsWith('@deepseek-ai/')) return 'DSH 自带插件不能安装'
    if (pluginId.startsWith('@local/')) return '@local 本地插件请使用代码包同步安装'
    if (isExperimentalPlugin(pluginId)) return '实验性插件固定不同步，不能安装'
    if (KNOWN_PLUGINS[pluginId]?.category === 'no-sync') return '该插件按固定策略不同步，不能安装'
    if (state.categories[pluginId]?.category === 'no-sync') return '该插件在本机设为不同步，需先改回「需同步」'
    return null
  }

  function recordPendingRestart(pluginId, version, reason) {
    state.pendingRestart = [
      ...state.pendingRestart.filter((entry) => entry.pluginId !== pluginId),
      { pluginId, version: String(version ?? ''), at: now(), reason },
    ]
  }

  const packageCache = new Map()

  function packageConfig(pluginId) {
    return state.packageSync[pluginId] ?? {}
  }

  function packageEstimate(plugin) {
    const root = packageRoot(plugin, profileDir)
    if (!root) return { files: 0, bytes: 0, root: null, error: '找不到插件目录' }
    const config = packageConfig(plugin.id)
    const key = `${root}|${(config.include ?? []).join(',')}|${(config.exclude ?? []).join(',')}`
    const cached = packageCache.get(key)
    if (cached && now() - cached.at < 10_000) return cached.value
    const walked = walkPackage(root, config)
    const value = { files: walked.files.length, bytes: walked.bytes, root }
    packageCache.set(key, { at: now(), value })
    return value
  }

  function descriptors() {
    if (descriptorTtlMs > 0 && descriptorCache.value && now() - descriptorCache.at < descriptorTtlMs) {
      return descriptorCache.value
    }
    const service = currentSettings()
    if (!service?.describe) return { list: [], available: false, error: null }
    try {
      const result = { list: service.describe({ redactSecrets: true }) ?? [], available: true, error: null }
      descriptorCache.at = now()
      descriptorCache.value = result
      return result
    } catch (error) {
      return { list: [], available: false, error: error.message }
    }
  }

  /** 本机设置或插件清单变更后，下一次读取必须重新 describe。 */
  function invalidateDescriptors() {
    descriptorCache.at = -Infinity
    descriptorCache.value = null
  }

  function descriptorMap(list) {
    const map = new Map()
    for (const descriptor of list) {
      map.set(normalizeNs(descriptor.ns), descriptor)
    }
    return map
  }

  function profilePlugins() {
    const pkg = readJson(path.join(profileDir, 'package.json'), {})
    const specs = { ...(pkg.dependencies ?? {}) }
    const names = new Set([...(pkg.dsh?.profile?.bundles ?? []), ...Object.keys(specs)])
    for (const entry of readPatchEntries(profileDir)) {
      if (entry.name) names.add(entry.name)
    }
    return [...names]
      .filter((name) => typeof name === 'string' && name && !name.startsWith('link:'))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ name, spec: specs[name] ?? '', source: sourceOf(name, specs[name], profileDir) }))
  }

  function patchIdsFor(name, patchEntries) {
    const ids = new Set()
    for (const entry of patchEntries) {
      if (entry.name === name && entry.id) ids.add(entry.id)
    }
    for (const id of bundlePatchIds(profileDir, name)) ids.add(id)
    ids.add(packageSlug(name))
    return ids
  }

  function descriptorFor(name, patchEntries, map) {
    for (const id of patchIdsFor(name, patchEntries)) {
      const descriptor = map.get(id)
      if (descriptor) return { descriptor, patchId: id }
    }
    return { descriptor: null, patchId: null }
  }

  function knownFields(pluginName, descriptor) {
    const known = KNOWN_PLUGINS[pluginName]?.fields ?? []
    const schemaFields = descriptor ? flattenSchema(descriptor.schema) : []
    const merged = new Map()
    for (const field of schemaFields) {
      const entry = {
        path: field.path,
        label: field.label ?? field.path.join('.'),
        type: field.type ?? 'string',
        source: 'schema',
      }
      if (field.options) entry.options = field.options
      if (field.min !== undefined) entry.min = field.min
      if (field.max !== undefined) entry.max = field.max
      if (field.default !== undefined) entry.default = field.default
      if (field.secret) entry.secret = true
      merged.set(field.path.join('.'), entry)
    }
    for (const field of known) {
      const key = field.path.join('.')
      merged.set(key, { ...(merged.get(key) ?? {}), ...field, source: 'known' })
    }
    return [...merged.values()]
  }

  function secretPaths(descriptor) {
    const paths = new Set()
    for (const secret of descriptor?.secrets ?? []) {
      if (Array.isArray(secret.path)) paths.add(secret.path.join('.'))
    }
    return paths
  }

  function inventory() {
    const { list, available, error } = descriptors()
    const map = descriptorMap(list)
    const patchEntries = readPatchEntries(profileDir)
    const plugins = profilePlugins().map(({ name, spec, source }) => {
      const known = KNOWN_PLUGINS[name]
      const builtin = name.startsWith('@deepseek-ai/')
      const experimental = isExperimentalPlugin(name)
      // 实验性插件与固定 no-sync 插件（同步插件自身、IM、mmx）只能落在「不同步」，
      // 忽略手动覆盖，也不出现在选择列表里。
      const fixedNoSync = experimental || known?.category === 'no-sync'
      const override = fixedNoSync ? null : state.categories[name]
      const fallback = builtin ? 'builtin' : fixedNoSync ? 'no-sync' : 'pending'
      const category = fixedNoSync ? 'no-sync' : override?.category ?? fallback
      const categorySource = fixedNoSync
        ? 'default'
        : override?.source ?? (builtin ? 'default' : fallback === 'pending' ? 'pending' : 'default')
      // 已知插件只提供说明与默认建议，不再替用户确认；自带/实验性插件是明确策略。
      const confirmed =
        fixedNoSync ||
        builtin ||
        Boolean(override?.confirmed) ||
        (!override && known?.category === 'no-sync')
      const { descriptor, patchId } = descriptorFor(name, patchEntries, map)
      const fields = knownFields(name, descriptor).map((field) => {
        const key = field.path.join('.')
        const extra = isExtraField(field) && extrasEnabled
        let value = getPath(descriptor?.value, field.path)
        if (field.credential) value = null
        else if (field.storage) value = extra ? fairySettingValue(field.path[1]) : null
        else if (field.state === 'mute') value = extra ? readMuteState() : null
        const secret =
          secretPaths(descriptor).has(key) ||
          field.secret === true ||
          field.path.some((segment) => looksSecretKey(segment)) ||
          looksSecretKey(key) ||
          SECRET_KEY.test(key) ||
          hasSecretKey(value)
        const saved = state.selected[name]?.[key]
        const selected = field.credential || field.state === 'mute'
          ? null
          : field.storage
            ? (value === undefined ? null : value)
            : saved && saved.value !== undefined
              ? saved.value
              : value ?? null
        const entry = {
          ...field,
          secret,
          syncable: extra ? true : !secret,
          // 没有运行时描述符时字段只能展示，不能读写。
          editable: extra || Boolean(descriptor),
          value: value === undefined ? null : value,
          // 新字段默认不参与同步，必须由用户显式勾选；旧保存值迁移后仍是启用。
          enabled: extra ? Boolean(saved ? saved.enabled : true) : Boolean(saved?.enabled),
          saved: Boolean(saved),
          selected,
        }
        if (field.credential) entry.hasValue = credentialValue(field.path[1]) !== ''
        if (field.state === 'mute') entry.summary = muteSummary(value)
        return entry
      })
      const packageOptions = packageConfig(name)
      const wantsEstimate =
        source?.kind === 'local' ||
        Boolean(packageOptions.code) ||
        (packageOptions.include?.length ?? 0) > 0 ||
        (packageOptions.exclude?.length ?? 0) > 0
      return {
        id: name,
        name,
        version: packageVersion(profileDir, name, spec),
        builtin,
        experimental,
        source,
        packageSync: {
          code: Boolean(packageOptions.code),
          include: packageOptions.include ?? [],
          exclude: packageOptions.exclude ?? [],
          estimate: wantsEstimate
            ? packageEstimate({ id: name, name, source })
            : { files: 0, bytes: 0, root: null },
        },
        category,
        categoryLabel: CATEGORY_LABELS[category] ?? category,
        categorySource,
        confirmed,
        locked: fixedNoSync,
        showSettings: category === 'sync',
        showPending: category === 'pending',
        reason: known?.reason ?? (override?.reason ?? null),
        patchId,
        entryId: descriptor?.ns ?? (patchId ? `include:${patchId}` : null),
        revision: descriptor?.revision ?? null,
        settingsAvailable:
          Boolean(descriptor) ||
          Boolean(extrasEnabled && known?.fields?.some((field) => isExtraField(field))),
        fields,
      }
    })
    return {
      plugins,
      settingsAvailable: available,
      settingsError: error,
      summary: {
        total: plugins.length,
        builtin: plugins.filter((p) => p.category === 'builtin').length,
        noSync: plugins.filter((p) => p.category === 'no-sync').length,
        sync: plugins.filter((p) => p.category === 'sync').length,
        pending: plugins.filter((p) => p.category === 'pending').length,
      },
    }
  }

  function publishPaths(deviceIdValue = state.deviceId) {
    return publishRoots().map((root) =>
      path.join(root, PUBLISH_DIR, DEVICES_DIR, `${deviceIdValue}.json`),
    )
  }

  function packageDirs(deviceIdValue, pluginId) {
    if (!isValidDeviceId(deviceIdValue)) return []
    return publishRoots().map((root) =>
      path.join(root, PUBLISH_DIR, PACKAGES_DIR, deviceIdValue, ...pluginId.split('/')),
    )
  }

  /** 把插件的代码文件复制进记忆根，供其他设备点对点安装。 */
  function publishPackage(plugin) {
    const targets = packageDirs(state.deviceId, plugin.id)
    const root = packageRoot(plugin, profileDir)
    if (!root) return { error: '找不到插件目录', files: 0, bytes: 0 }
    const walked = walkPackage(root, packageConfig(plugin.id))
    if (walked.files.length > MAX_PACKAGE_FILES) {
      return {
        error: `文件过多（${walked.files.length} > ${MAX_PACKAGE_FILES}）`,
        files: walked.files.length,
        bytes: walked.bytes,
      }
    }
    if (walked.bytes > MAX_PACKAGE_BYTES) {
      return {
        error: `插件包过大（${(walked.bytes / 1024 / 1024).toFixed(1)} MB > ${MAX_PACKAGE_BYTES / 1024 / 1024} MB）`,
        files: walked.files.length,
        bytes: walked.bytes,
      }
    }
    // 发布前逐文件扫一遍明显密钥文本；命中即整包拒绝，不能把凭据同步到其他设备。
    for (const entry of walked.files) {
      const from = path.join(root, ...entry.path.split('/'))
      const hit = detectSecretText(fs.readFileSync(from))
      if (hit) {
        return { error: `包含${hit}：${entry.path}`, files: 0, bytes: 0 }
      }
    }
    const manifest = []
    // 先写临时目录再整体换名：记忆同步随时可能在读这个目录，不能让它看到半个包。
    const stamp = `${process.pid}-${now()}`
    // 用 .tmp- 命名：记忆同步会跳过它，不会把半成品当正式包拉走。
    const staging = targets.map((target) => `${target}.tmp-${stamp}`)
    try {
      for (const dir of staging) fs.rmSync(dir, { recursive: true, force: true })
      for (const entry of walked.files) {
        const from = path.join(root, ...entry.path.split('/'))
        const content = fs.readFileSync(from)
        for (const dir of staging) {
          const to = path.join(dir, ...entry.path.split('/'))
          fs.mkdirSync(path.dirname(to), { recursive: true })
          fs.writeFileSync(to, content)
        }
        manifest.push({
          path: entry.path,
          size: entry.size,
          sha256: crypto.createHash('sha256').update(content).digest('hex'),
        })
      }
      targets.forEach((target, index) => {
        fs.rmSync(target, { recursive: true, force: true })
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(staging[index], target)
      })
    } catch (error) {
      for (const dir of staging) fs.rmSync(dir, { recursive: true, force: true })
      return { error: error.message, files: 0, bytes: 0 }
    }
    return { files: manifest.length, bytes: walked.bytes, manifest, publishedAt: now() }
  }

  function publish() {
    const { plugins } = inventory()
    const warnings = []
    const doc = {
      version: 1,
      device: {
        id: state.deviceId,
        name: currentDeviceName(),
        platform: `${os.platform()} ${os.arch()}`,
        updatedAt: now(),
      },
      plugins: {},
    }
    for (const plugin of plugins) {
      // 未确认同步的内置插件没有内容，写进发布文档只会让配置变得冗长。
      if (plugin.builtin && plugin.category === 'builtin') continue
      doc.plugins[plugin.id] = {
        name: plugin.name,
        version: plugin.version,
        category: plugin.category,
        categorySource: plugin.categorySource,
        confirmed: plugin.confirmed,
        fields: Object.fromEntries(
          plugin.fields
            .filter(
              (field) =>
                plugin.category === 'sync' &&
                field.enabled &&
                ((isExtraField(field) &&
                  (field.credential
                    ? credentialValue(field.path[1]) !== ''
                    : extraLiveValue(field) !== null && extraLiveValue(field) !== undefined)) ||
                  (field.syncable && !field.secret && field.selected !== null && field.selected !== undefined)),
            )
            .map((field) => [
              field.path.join('.'),
              isExtraField(field) ? extraLiveValue(field) : field.selected,
            ]),
        ),
      }
      if (plugin.category === 'sync' && plugin.packageSync?.code) {
        const packageResult = publishPackage(plugin)
        doc.plugins[plugin.id].package = packageResult
        // 包超限/目录缺失时 publishPackage 只返回 error；文档照写，但把失败原因
        // 抛给调用方，让保存操作能给出 warning，而不是让用户以为对端已拿到包。
        if (packageResult?.error) {
          warnings.push(`插件包「${plugin.id}」未能发布：${packageResult.error}`)
        }
      } else {
        for (const dir of packageDirs(state.deviceId, plugin.id)) {
          fs.rmSync(dir, { recursive: true, force: true })
        }
      }
    }
    for (const file of publishPaths()) writeJsonAtomic(file, doc)
    liveSignature = extrasSignature()
    if (warnings.length) throw new Error(warnings.join('；'))
    return doc
  }

  function peerDocs() {
    const docs = new Map()
    for (const root of publishRoots()) {
      const dir = path.join(root, PUBLISH_DIR, DEVICES_DIR)
      let names = []
      try {
        names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'))
      } catch {
        continue
      }
      for (const name of names) {
        if (name === `${state.deviceId}.json`) continue
        const doc = readJson(path.join(dir, name))
        if (!doc?.device?.id || !isValidDeviceId(doc.device.id) || !doc.plugins) continue
        const previous = docs.get(doc.device.id)
        // 发布文档会写到多个同步根：根顺序不代表新旧，必须按 updatedAt 取最新，
        // 否则某个根上的旧副本会永久遮住较新的发布。
        if (!previous || Number(doc.device.updatedAt ?? 0) >= Number(previous.device.updatedAt ?? 0)) {
          docs.set(doc.device.id, doc)
        }
      }
    }
    return [...docs.values()].sort((a, b) => (a.device.name ?? '').localeCompare(b.device.name ?? ''))
  }

  function markSeen(deviceIdValue, pluginId, published, parts = ['fields', 'package'], fieldPrints = null) {
    if (!deviceIdValue || !pluginId || !published) return
    const prints = fingerprintsOf(published)
    const current = state.seen[deviceIdValue]?.[pluginId]
    const previous = current && typeof current === 'object' ? current : {}
    const next = { ...previous }
    for (const part of parts) next[part] = prints[part]
    if (fieldPrints && typeof fieldPrints === 'object') {
      const old = previous.fieldPrints && typeof previous.fieldPrints === 'object' ? previous.fieldPrints : {}
      next.fieldPrints = { ...old, ...fieldPrints }
    }
    state.seen[deviceIdValue] = { ...(state.seen[deviceIdValue] ?? {}), [pluginId]: next }
    saveState()
  }

  /**
   * 对端推送来、但本机还没确认过的更新：包括已安装插件的新配置和新插件代码包。
   * 不可应用的条目（本机未安装且没有代码包、或本机分类不是需同步）不提示。
   */
  function pendingUpdates(plugins, peers) {
    const local = new Map(plugins.map((plugin) => [plugin.id, plugin]))
    const items = []
    for (const peer of peers) {
      for (const [pluginId, published] of Object.entries(peer.plugins ?? {})) {
        if (published.category !== 'sync') continue
        const fieldKeys = Object.keys(published.fields ?? {})
        const hasPackage = Boolean(published.package?.manifest?.length)
        if (!fieldKeys.length && !hasPackage) continue
        const current = local.get(pluginId)
        if (current && current.category !== 'sync') continue

        const seen = state.seen[peer.device.id]?.[pluginId]
        const seenPrints = seen && typeof seen === 'object' ? seen : {}
        const prints = fingerprintsOf(published)

        // 同步项：本机必须能应用，且对端内容确有变化、与本机当前值不同。
        const fieldsApplicable =
          Boolean(current) &&
          current.category === 'sync' &&
          fieldKeys.some((key) => {
            const field = current.fields.find((item) => item.path.join('.') === key)
            if (!field || !isApplicableField(field)) return false
            if (isExtraField(field)) return true
            return (
              Boolean(current.entryId) &&
              current.revision !== null &&
              current.settingsAvailable
            )
          })
        const fieldsPending =
          fieldsApplicable &&
          seenPrints.fields !== prints.fields &&
          !sameAsLocal(current, published.fields)

        // 代码包：同步插件自身与 DSH 自带插件不能被安装。
        const packageApplicable =
          hasPackage && pluginId !== 'dsh-lingshu-sync' && !pluginId.startsWith('@deepseek-ai/')
        const packagePending = packageApplicable && seenPrints.package !== prints.package

        if (!fieldsPending && !packagePending) continue
        items.push({
          deviceId: peer.device.id,
          deviceName: peer.device.name || peer.device.id,
          pluginId,
          pluginName: published.name || pluginId,
          version: published.version ?? '',
          fields: fieldKeys,
          hasPackage,
          fieldsPending,
          packagePending,
          installed: Boolean(current),
          fingerprint: `${prints.fields}:${prints.package}`,
        })
      }
    }
    return items.sort(
      (a, b) => a.pluginId.localeCompare(b.pluginId) || a.deviceName.localeCompare(b.deviceName),
    )
  }

  /**
   * 对端已设为需同步、本机尚未安装、且没有可安装代码包的 npm 插件。
   * 只读展示，真正的安装必须由用户显式调用 install() 确认。
   */
  function installablePlugins(plugins, peers) {
    const local = new Set(plugins.map((plugin) => plugin.id))
    const items = []
    for (const peer of peers) {
      for (const [pluginId, published] of Object.entries(peer.plugins ?? {})) {
        if (!published || published.category !== 'sync') continue
        if (local.has(pluginId)) continue
        if (published.package?.manifest?.length) continue
        if (!isValidPackageName(pluginId)) continue
        const pluginName =
          typeof published.name === 'string' && published.name.trim() ? published.name.trim() : pluginId
        if (!isValidPackageName(pluginName)) continue
        const version = String(published.version ?? '').trim()
        if (!isValidPackageVersion(version)) continue
        if (installBlockedReason(pluginId)) continue
        items.push({
          deviceId: peer.device.id,
          deviceName: peer.device.name || peer.device.id,
          pluginId,
          pluginName,
          version,
          fields: Object.keys(published.fields ?? {}),
        })
      }
    }
    return items.sort(
      (a, b) => a.pluginId.localeCompare(b.pluginId) || a.deviceName.localeCompare(b.deviceName),
    )
  }

  function snapshot() {
    const inventoryState = inventory()
    const peers = peerDocs()
    return {
      ok: true,
      deviceId: state.deviceId,
      deviceName: currentDeviceName(),
      publishPath: publishPaths()[0],
      publishPaths: publishPaths(),
      settingsAvailable: inventoryState.settingsAvailable,
      settingsError: inventoryState.settingsError,
      summary: inventoryState.summary,
      plugins: inventoryState.plugins,
      peers: peers.map((peer) => ({
        ...peer,
        plugins: Object.fromEntries(
          Object.entries(peer.plugins ?? {}).map(([pluginId, published]) => [
            pluginId,
            {
              ...published,
              fields: Object.fromEntries(
                Object.entries(published?.fields ?? {}).map(([key, value]) => [
                  key,
                  key.startsWith('credential.') || key === 'mute.state' ? '[hidden]' : value,
                ]),
              ),
            },
          ]),
        ),
      })),
      pending: pendingUpdates(inventoryState.plugins, peers),
      installable: installablePlugins(inventoryState.plugins, peers),
      pendingRestart: state.pendingRestart.map((entry) => ({ ...entry })),
      categories: CATEGORIES.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
    }
  }

  function update({ pluginId, category, confirmed, values, fields, packageSync } = {}) {
    if (!pluginId) throw new Error('缺少插件 id')
    if (isExperimentalPlugin(pluginId)) throw new Error('实验性插件固定为不同步，不能修改')
    if (KNOWN_PLUGINS[pluginId]?.category === 'no-sync' && category !== undefined && category !== 'no-sync') {
      throw new Error('该插件固定为不同步，不能改为需同步')
    }
    if (category !== undefined && !CATEGORIES.includes(category)) {
      throw new Error(`未知分类：${category}`)
    }
    if (packageSync && typeof packageSync === 'object' && packageSync.code && pluginId.startsWith('@deepseek-ai/')) {
      throw new Error('DSH 自带插件不能同步代码，只能同步设置')
    }
    if (category !== undefined) {
      state.categories[pluginId] = {
        category,
        source: 'manual',
        confirmed: confirmed ?? true,
        updatedAt: now(),
      }
    } else if (confirmed !== undefined) {
      const current = state.categories[pluginId] ?? { category: 'pending', source: 'manual' }
      state.categories[pluginId] = { ...current, confirmed: Boolean(confirmed), source: 'manual', updatedAt: now() }
    }
    if (values && typeof values === 'object') {
      // 兼容旧调用：直接给值等于「启用这一项」。
      const current = state.selected[pluginId] ?? {}
      for (const [key, value] of Object.entries(values)) {
        current[key] = { enabled: true, value }
      }
      state.selected[pluginId] = current
    }
    if (fields && typeof fields === 'object') {
      const current = state.selected[pluginId] ?? {}
      const next = { ...current }
      for (const [key, entry] of Object.entries(fields)) {
        if (entry && typeof entry === 'object' && entry.clear) {
          delete next[key]
          continue
        }
        const previous = current[key] ?? {}
        if (entry && typeof entry === 'object' && !Array.isArray(entry) && ('enabled' in entry || 'value' in entry)) {
          const merged = { enabled: entry.enabled === undefined ? Boolean(previous.enabled) : Boolean(entry.enabled) }
          if (!key.startsWith('credential.') && key !== 'mute.state') {
            const value = entry.value === undefined ? previous.value : entry.value
            if (value !== undefined) merged.value = value
          }
          next[key] = merged
        } else {
          next[key] = { enabled: true, value: entry }
        }
      }
      state.selected[pluginId] = next
    }
    if (packageSync && typeof packageSync === 'object') {
      const current = state.packageSync[pluginId] ?? {}
      state.packageSync[pluginId] = {
        ...current,
        ...(packageSync.code !== undefined ? { code: Boolean(packageSync.code) } : {}),
        ...(Array.isArray(packageSync.include) ? { include: packageSync.include } : {}),
        ...(Array.isArray(packageSync.exclude) ? { exclude: packageSync.exclude } : {}),
      }
      packageCache.clear()
    }
    saveState()
    // 发布失败不该让界面以为设置没保存：状态已经落盘，只把失败原因带回去。
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    return { ...snapshot(), warning }
  }

  async function apply({ pluginId, fromDeviceId, paths } = {}) {
    const service = currentSettings()
    const peer = peerDocs().find((doc) => doc.device.id === fromDeviceId)
    if (!peer) throw new Error('找不到该设备的发布文档')
    const published = peer.plugins?.[pluginId]
    if (!published) throw new Error('该设备没有发布这个插件的配置')
    if (published.category !== 'sync') throw new Error('该设备没有发布这个插件的同步内容')
    const local = inventory().plugins.find((plugin) => plugin.id === pluginId)
    if (!local) throw new Error('本机没有安装这个插件')
    if (local.category !== 'sync') throw new Error('该插件在本机不是「需同步」分类')

    const wanted = paths?.length ? paths : Object.keys(published.fields ?? {})
    const ops = []
    for (const key of wanted) {
      const field = local.fields.find((item) => item.path.join('.') === key)
      if (!field || !isApplicableField(field)) continue
      if (!(key in (published.fields ?? {}))) continue
      const raw = published.fields[key]
      if (field.credential) {
        if (typeof raw !== 'string' || !raw || raw.length > 8192 || /[\u0000-\u001f]/.test(raw)) continue
        ops.push({ op: 'credential', path: field.path, ref: field.path[1], value: raw })
      } else if (field.storage) {
        if (!validExtraValue(field, raw)) continue
        ops.push({ op: 'storage', path: field.path, key: field.path[1], value: raw })
      } else if (field.state === 'mute') {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
        ops.push({ op: 'mute', path: field.path, value: sanitizeMuteState(raw) })
      } else {
        if (field.secret || !field.syncable) continue
        if (hasSecretKey(raw)) continue
        ops.push({ op: 'set', path: field.path, value: raw })
      }
    }
    if (!ops.length) throw new Error('没有可应用的同步项')

    const normalOps = ops.filter((op) => op.op === 'set')
    if (normalOps.length) {
      if (!local.entryId || local.revision === null) throw new Error('本机插件没有可编辑的运行时配置')
      if (!service?.mutate) throw new Error('本机 DSH 未提供 settings 服务，无法应用')
      await service.mutate(local.entryId, normalOps, local.revision)
    }
    for (const op of ops) {
      if (op.op === 'credential') {
        const credentials = currentCredentials()
        if (!credentials || typeof credentials.set !== 'function') {
          throw new Error('本机 DSH 未提供凭据服务，无法应用密钥')
        }
        await credentials.set(op.ref, op.value)
        credentialCache.set(op.ref, op.value)
      } else if (op.op === 'storage') {
        writeFairySettings({ [op.key]: op.value })
      } else if (op.op === 'mute') {
        writeJsonAtomic(muteStateFile(), op.value)
      }
    }
    invalidateDescriptors()

    // 应用即接受对端这项设置：记录值并启用，后续才会继续参与同步。
    const selected = state.selected[pluginId] ?? {}
    for (const op of ops) {
      const key = op.path.join('.')
      const field = local.fields.find((item) => item.path.join('.') === key)
      selected[key] = isExtraField(field) ? { enabled: true } : { enabled: true, value: op.value }
    }
    state.selected[pluginId] = selected
    // 只应用了部分字段时不能整份标记为已见，否则其余字段的 pending 提示
    // 会一起消失；按字段记录已应用的值，全部覆盖后才更新整份指纹。
    const appliedPrints = {}
    for (const op of ops) {
      const key = op.path.join('.')
      appliedPrints[key] = hashJson(published.fields?.[key])
    }
    const previousPrints = state.seen[fromDeviceId]?.[pluginId]?.fieldPrints
    const mergedPrints = {
      ...(previousPrints && typeof previousPrints === 'object' ? previousPrints : {}),
      ...appliedPrints,
    }
    const applicableKeys = Object.keys(published.fields ?? {}).filter((key) => {
      const field = local.fields.find((item) => item.path.join('.') === key)
      return field && isApplicableField(field) && !(field.secret && !field.credential)
    })
    const allApplied = applicableKeys.every(
      (key) => mergedPrints[key] === hashJson(published.fields[key]),
    )
    // 整份应用后补齐所有字段的指纹（老状态没有 fieldPrints），
    // 下次对端只新增一个字段时也能在应用后正确收敛。
    if (allApplied) {
      for (const key of applicableKeys) mergedPrints[key] = hashJson(published.fields[key])
    }
    markSeen(fromDeviceId, pluginId, published, allApplied ? ['fields'] : [], mergedPrints)
    // 凭据写入后刷新缓存；本机接受后也发布出去，让其他设备看到收敛后的值。
    await refreshCredentials()
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    return {
      ok: true,
      applied: ops.map((op) => op.path.join('.')),
      pluginId,
      ...(warning ? { warning } : {}),
    }
  }

  /**
   * 安装对端发布的插件包（点对点同步）。校验清单哈希后写入 profile 的
   * node_modules，并把依赖改成 file: 指向该目录；需要重启 DSH 才能加载。
   */
  async function applyPackage({ pluginId, fromDeviceId } = {}) {
    if (!pluginId || !/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(pluginId)) {
      throw new Error('插件 id 不合法')
    }
    if (pluginId.startsWith('@deepseek-ai/') || pluginId === 'dsh-lingshu-sync') {
      throw new Error('DSH 自带插件或同步插件本身不能安装')
    }
    if (state.categories[pluginId]?.category === 'no-sync') {
      throw new Error('该插件在本机设为不同步，需先改回「需同步」')
    }
    if (!isValidDeviceId(fromDeviceId)) throw new Error('来源设备 id 不合法')
    const peer = peerDocs().find((doc) => doc.device.id === fromDeviceId)
    if (!peer) throw new Error('找不到该设备的发布文档')
    const pkg = peer.plugins?.[pluginId]?.package
    if (!pkg?.manifest?.length) throw new Error('该设备没有发布可安装的插件包')

    // 发布可能写入多个同步根（syncRoot 与 memoryRoot 不同时）。按最新文档的清单
    // 逐个根校验，取第一个完整通过的目录，避免先命中的旧副本遮住新包。
    const sources = packageDirs(fromDeviceId, pluginId).filter((dir) => fs.existsSync(dir))
    if (!sources.length) throw new Error('对端插件包尚未同步到本机')
    let verified = []
    let bytes = 0
    let lastVerifyError = null
    for (const source of sources) {
      try {
        const checked = verifyPackageDir(source, pkg.manifest)
        verified = checked.verified
        bytes = checked.bytes
        lastVerifyError = null
        break
      } catch (error) {
        lastVerifyError = error
      }
    }
    if (lastVerifyError) throw new Error(`对端插件包校验失败：${lastVerifyError.message}`)

    const target = path.join(profileDir, 'node_modules', ...pluginId.split('/'))
    if (!target.startsWith(path.join(profileDir, 'node_modules') + path.sep)) {
      throw new Error('目标路径越界')
    }
    const stamp = new Date(now()).toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    const backup = path.join(
      stateDir,
      'plugin-backup',
      `${pluginId.replace(/[\\/]/g, '-')}-${stamp}`,
    )
    let targetStat = null
    try {
      targetStat = fs.lstatSync(target)
    } catch {
      targetStat = null
    }
    if (targetStat) {
      fs.mkdirSync(path.dirname(backup), { recursive: true })
      if (targetStat.isSymbolicLink()) {
        fs.writeFileSync(`${backup}.link.txt`, fs.readlinkSync(target))
        try {
          fs.unlinkSync(target)
        } catch {
          fs.rmdirSync(target)
        }
      } else {
        fs.renameSync(target, backup)
      }
    }

    const staging = `${target}.staging-${process.pid}-${Date.now()}`
    try {
      fs.mkdirSync(staging, { recursive: true })
      for (const entry of verified) {
        const to = path.join(staging, ...entry.path.split('/'))
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.copyFileSync(entry.abs, to)
      }
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.renameSync(staging, target)
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true })
      if (targetStat && fs.existsSync(backup)) {
        fs.rmSync(target, { recursive: true, force: true })
        fs.renameSync(backup, target)
      }
      throw error
    }

    const packageFile = path.join(profileDir, 'package.json')
    const packageJsonBackup = `${packageFile}.bak-${stamp}`
    fs.copyFileSync(packageFile, packageJsonBackup)
    const profile = readJson(packageFile, {})
    profile.dependencies = profile.dependencies ?? {}
    profile.dependencies[pluginId] = `file:${target.replace(/\\/g, '/')}`
    profile.dsh = profile.dsh ?? {}
    profile.dsh.profile = profile.dsh.profile ?? {}
    const bundles = new Set(profile.dsh.profile.bundles ?? [])
    bundles.add(pluginId)
    profile.dsh.profile.bundles = [...bundles]
    writeJsonAtomic(packageFile, profile)

    markSeen(fromDeviceId, pluginId, peer.plugins?.[pluginId], ['package'])
    // 用户已经明确执行了『安装到本机』：把该插件加入需同步并立即发布，后续其字段
    // 更新才会继续出现在待确认列表里；同时记录需要重启 DSH 的安装回执。
    state.categories[pluginId] = {
      category: 'sync',
      source: 'manual',
      confirmed: true,
      updatedAt: now(),
    }
    recordPendingRestart(pluginId, peer.plugins?.[pluginId]?.version || '', 'package')
    saveState()
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    return {
      ok: true,
      pluginId,
      fromDeviceId,
      files: verified.length,
      bytes,
      target,
      backup: targetStat ? backup : null,
      packageJsonBackup,
      needsRestart: true,
      ...(warning ? { warning } : {}),
    }
  }

  /** 安装对端发布、但本机尚未安装的网络插件（npm 包的 name@version）。 */
  async function install({ pluginId, fromDeviceId } = {}) {
    if (!isValidPackageName(pluginId)) throw new Error('插件 id 不合法')
    const blocked = installBlockedReason(pluginId)
    if (blocked) throw new Error(blocked)
    if (!isValidDeviceId(fromDeviceId)) throw new Error('来源设备 id 不合法')
    const peer = peerDocs().find((doc) => doc.device.id === fromDeviceId)
    if (!peer) throw new Error('找不到该设备的发布文档')
    const published = peer.plugins?.[pluginId]
    if (!published || published.category !== 'sync') {
      throw new Error('该设备没有发布这个插件的同步内容')
    }
    if (published.package?.manifest?.length) {
      throw new Error('该插件以代码包发布，请使用代码包安装')
    }
    if (inventory().plugins.some((plugin) => plugin.id === pluginId)) {
      throw new Error('本机已安装该插件，无需重复安装')
    }
    const version = String(published.version ?? '').trim()
    if (!isValidPackageVersion(version)) throw new Error('对端没有发布可安装的版本号')
    const manager = currentPluginManager()
    if (!manager || typeof manager.installBundle !== 'function') {
      throw new Error('DSH 未提供插件管理器，无法安装网络插件')
    }
    const spec = `${pluginId}@${version}`
    const result = await manager.installBundle(spec, {})
    const application =
      result?.application ?? (result?.error || result?.ok === false ? 'failed' : 'applied')
    if (application === 'failed' || application === 'cancelled') {
      const detail = describeInstallError(result?.error)
      throw new Error(`安装失败${detail ? `：${detail}` : ''}`)
    }
    invalidateDescriptors()
    state.categories[pluginId] = {
      category: 'sync',
      source: 'manual',
      confirmed: true,
      updatedAt: now(),
    }
    saveState()
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    const output = tailText(result?.packageResult?.output)
    return {
      ok: true,
      pluginId,
      version,
      spec,
      application,
      needsRestart: application === 'restart-required',
      ...(result?.restartReason ? { restartReason: result.restartReason } : {}),
      ...(output ? { outputTail: output } : {}),
      ...(warning ? { warning } : {}),
    }
  }

  /** 确认某个（或全部）已安装代码包的待重启提示。 */
  function ackRestart({ pluginId } = {}) {
    state.pendingRestart = pluginId
      ? state.pendingRestart.filter((entry) => entry.pluginId !== pluginId)
      : []
    saveState()
    return snapshot()
  }

  /** 清除某个插件（或全部）的同步决定与已见记录，回到待确认。 */
  function reset({ pluginId } = {}) {
    if (pluginId) {
      delete state.categories[pluginId]
      delete state.selected[pluginId]
      delete state.packageSync[pluginId]
      for (const deviceId of Object.keys(state.seen)) {
        if (state.seen[deviceId]) delete state.seen[deviceId][pluginId]
      }
    } else {
      state.categories = {}
      state.selected = {}
      state.packageSync = {}
      state.seen = {}
    }
    saveState()
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    return { ...snapshot(), warning }
  }

  return {
    snapshot,
    update,
    apply,
    applyPackage,
    install,
    ackRestart,
    reset,
    publish,
    refresh,
    refreshCredentials,
    inventory,
    peers: peerDocs,
    deviceId: () => state.deviceId,
  }
}
