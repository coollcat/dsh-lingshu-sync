/**
 * 灵枢同步 · Skill 同步
 *
 * 每台设备把自己的 skill 清单与选择发布到记忆根的 _skill_sync 下：
 *   _skill_sync/devices/<deviceId>.json     设备声明（本机位置、每个 skill 的生效端、内容清单）
 *   _skill_sync/packages/<deviceId>/<id>/    skill 文件包（逐文件 sha256）
 *
 * 声明按 at 时间戳收敛（LWW）；每台设备根据自己的 site（server/local）
 * 判断某个 skill 是否应该落地。应用时逐文件校验哈希，旧副本先备份再替换，
 * 不由本插件管理的同名内容必须显式确认才会覆盖。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PUBLISH_DIR = '_skill_sync'
const DEVICES_DIR = 'devices'
const PACKAGES_DIR = 'packages'
const MAX_SKILL_BYTES = 16 * 1024 * 1024
const MAX_SKILL_FILES = 2000
const MAX_FILE_BYTES = 8 * 1024 * 1024
const MODES = ['server', 'local', 'both', 'off']

/** 两端对等同步：旧的 server/local 角色一律按「同步」处理。 */
function normalizeMode(mode) {
  return mode === 'off' ? 'off' : 'both'
}
const SKIP_NAMES = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.cache', '.DS_Store'])
const SECRET_FILE = /(^|\/)(\.env(\..*)?|credentials?(\..*)?|id_rsa.*|id_ed25519.*|[^/]+\.(pem|key|p12|pfx))$/i
const SECRET_TEXT = [
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bghp_[A-Za-z0-9]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
]

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex')
}

function hashManifest(manifest) {
  const text = [...manifest]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((entry) => entry.path + '\0' + entry.size + '\0' + entry.sha256 + '\n')
    .join('')
  return sha256(Buffer.from(text))
}

function isWithin(root, target) {
  const a = path.resolve(root)
  const b = path.resolve(target)
  const normalize = (value) => (process.platform === 'win32' ? value.toLowerCase() : value)
  return normalize(b) === normalize(a) || normalize(b).startsWith(normalize(a) + path.sep)
}

function safeJoin(root, relative) {
  const rel = String(relative ?? '').replaceAll('\\', '/')
  const segments = rel.split('/')
  if (!rel || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    const error = new Error('路径越界：' + relative)
    error.status = 400
    throw error
  }
  const abs = path.resolve(root, rel)
  if (!isWithin(root, abs)) {
    const error = new Error('路径越界：' + relative)
    error.status = 400
    throw error
  }
  return abs
}

function readdirSafe(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

function stamp(date) {
  return date.toISOString().replace(/[-:TZ.]/g, '').slice(0, 17)
}

function readFrontmatter(file) {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return {}
  }
  const normalized = text.replace(/^\uFEFF/, '')
  if (!normalized.startsWith('---')) return {}
  const end = normalized.indexOf('\n---', 3)
  if (end < 0) return {}
  const meta = {}
  for (const line of normalized.slice(3, end).split(/\r?\n/)) {
    const match = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    meta[match[1]] = value
  }
  return meta
}

function normalizeSkillId(raw, fallback) {
  const candidate = String(raw ?? '').trim().toLowerCase()
  if (/^[a-z0-9][a-z0-9._-]*$/.test(candidate)) return candidate
  const fb = String(fallback ?? '')
    .replace(/\.md$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return fb || 'skill'
}

/** skill 标识与设备标识都会拼进路径：只接受单段安全字符。 */
export function isValidSkillId(id) {
  return typeof id === 'string' && id.length <= 128 && /^[a-z0-9][a-z0-9._-]*$/.test(id)
}

function isValidDeviceId(id) {
  return typeof id === 'string' && id.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
}

function shouldSkipName(name) {
  return (
    SKIP_NAMES.has(name) ||
    name.endsWith('.lock') ||
    name.endsWith('.tmp') ||
    name.includes('.tmp-') ||
    name.includes('.conflict-')
  )
}

/** 递归列出一个 skill 目录的文件，只接受普通文件；符号链接等直接跳过。 */
function walkSkillDir(root) {
  const files = []
  const manifest = []
  const skipped = []
  let bytes = 0
  function walk(dir, prefix) {
    for (const entry of readdirSafe(dir)) {
      if (shouldSkipName(entry.name)) continue
      const abs = path.join(dir, entry.name)
      const rel = prefix ? prefix + '/' + entry.name : entry.name
      if (entry.isSymbolicLink()) {
        skipped.push(rel)
        continue
      }
      if (entry.isDirectory()) {
        walk(abs, rel)
        continue
      }
      if (!entry.isFile()) continue
      const stat = fs.statSync(abs)
      if (stat.size > MAX_FILE_BYTES) throw new Error('文件过大：' + rel)
      const content = fs.readFileSync(abs)
      files.push({ path: rel, abs, size: stat.size })
      manifest.push({ path: rel, size: stat.size, sha256: sha256(content) })
      bytes += stat.size
      if (files.length > MAX_SKILL_FILES) throw new Error('文件过多：超过 ' + MAX_SKILL_FILES)
      if (bytes > MAX_SKILL_BYTES) throw new Error('总大小超限：超过 ' + MAX_SKILL_BYTES + ' 字节')
    }
  }
  walk(root, '')
  manifest.sort((a, b) => a.path.localeCompare(b.path))
  return { files, manifest, bytes, hash: hashManifest(manifest), skipped }
}

/** 扫描 skill 根目录：bundle（目录 + SKILL.md）与 flat（单个 .md）。 */
export function scanSkillRoot(root) {
  const out = []
  for (const entry of readdirSafe(root)) {
    if (entry.name.startsWith('.') || shouldSkipName(entry.name) || entry.isSymbolicLink()) continue
    const abs = path.join(root, entry.name)
    if (entry.isDirectory()) {
      const skillFile = path.join(abs, 'SKILL.md')
      if (!fs.existsSync(skillFile)) continue
      const meta = readFrontmatter(skillFile)
      const id = normalizeSkillId(meta.name, entry.name)
      try {
        const walked = walkSkillDir(abs)
        out.push({
          id,
          kind: 'bundle',
          sourceName: entry.name,
          description: meta.description ?? '',
          ...walked,
        })
      } catch (error) {
        out.push({ id, kind: 'bundle', sourceName: entry.name, description: meta.description ?? '', error: error.message })
      }
      continue
    }
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
    const meta = readFrontmatter(abs)
    const id = normalizeSkillId(meta.name, entry.name)
    try {
      const stat = fs.statSync(abs)
      // 平铺 skill 与 bundle 用同一套大小阈值，避免超大文件绕过发布限制。
      if (stat.size > MAX_FILE_BYTES) throw new Error('文件过大：' + entry.name)
      if (stat.size > MAX_SKILL_BYTES) {
        throw new Error('总大小超限：超过 ' + MAX_SKILL_BYTES + ' 字节')
      }
      const content = fs.readFileSync(abs)
      // 平铺 skill 统一用 SKILL.md 作为相对路径：落地时文件名会改成 <id>.md，
      // 哈希不能因此变化。
      const manifest = [{ path: 'SKILL.md', size: stat.size, sha256: sha256(content) }]
      out.push({
        id,
        kind: 'flat',
        sourceName: entry.name,
        description: meta.description ?? '',
        files: [{ path: 'SKILL.md', abs, size: stat.size }],
        manifest,
        bytes: stat.size,
        hash: hashManifest(manifest),
        skipped: [],
      })
    } catch (error) {
      out.push({ id, kind: 'flat', sourceName: entry.name, description: meta.description ?? '', error: error.message })
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

function findSecret(skill) {
  for (const file of skill.files ?? []) {
    if (SECRET_FILE.test(file.path)) return '敏感文件名：' + file.path
    // 不因文件较大跳过内容扫描：2–8 MB 的文件同样可能夹带密钥。
    const content = fs.readFileSync(file.abs)
    if (content.includes(0)) continue
    const text = content.toString('utf8')
    for (const pattern of SECRET_TEXT) {
      if (pattern.test(text)) return '疑似密钥内容：' + file.path
    }
  }
  return null
}

function hashTarget(target, kind) {
  if (kind === 'flat') {
    const content = fs.readFileSync(target)
    return hashManifest([{ path: 'SKILL.md', size: content.length, sha256: sha256(content) }])
  }
  return walkSkillDir(target).hash
}

function effectiveFor(mode, site) {
  return normalizeMode(mode) !== 'off'
}

/**
 * @param {object} options
 * @param {string} options.stateDir
 * @param {string} options.syncRoot 桌面端同步目录（= 灵枢记忆根）
 * @param {string|(()=>string)} options.memoryRoot Web 端记忆根（可为函数）
 * @param {string} options.skillRoot DSH skill 根目录
 * @param {string} options.deviceId
 * @param {string} [options.deviceName]
 * @param {'server'|'local'} [options.site]
 * @param {() => number} [options.now]
 */
export function createSkillSync({
  stateDir,
  syncRoot,
  memoryRoot,
  skillRoot,
  deviceId,
  deviceName = '',
  site = 'local',
  now = () => Date.now(),
} = {}) {
  const publishRoots = () => [
    ...new Set(
      [syncRoot, typeof memoryRoot === 'function' ? memoryRoot() : memoryRoot]
        .filter(Boolean)
        .map((root) => path.resolve(root)),
    ),
  ]
  const stateFile = path.join(stateDir, 'skill-sync.json')
  const state = loadState()
  if (deviceId) state.deviceId = deviceId
  if (!state.deviceId) {
    state.deviceId = 'ps_' + crypto.randomUUID()
    saveState()
  }
  // 配置里的 site 只是默认值：用户已经在界面上选过就尊重已保存的值。
  if ((site === 'server' || site === 'local') && !state.site) {
    state.site = site
    saveState()
  }

  function loadState() {
    const data = readJson(stateFile, {})
    const decls = {}
    for (const [skillId, decl] of Object.entries(data.decls ?? {})) {
      if (!decl || !MODES.includes(decl.mode)) continue
      decls[skillId] = {
        mode: normalizeMode(decl.mode),
        at: Number(decl.at) || 0,
        ...(decl.sourceDeviceId ? { sourceDeviceId: String(decl.sourceDeviceId) } : {}),
      }
    }
    return {
      version: 1,
      deviceId: typeof data.deviceId === 'string' ? data.deviceId : null,
      site: data.site === 'server' || data.site === 'local' ? data.site : null,
      decls,
      managed: data.managed && typeof data.managed === 'object' ? data.managed : {},
      updatedAt: Number(data.updatedAt) || 0,
    }
  }

  function saveState() {
    writeJsonAtomic(stateFile, { ...state, updatedAt: now() })
  }

  function resolvedSite() {
    return state.site === 'server' || state.site === 'local' ? state.site : site
  }

  function currentDeviceName() {
    const value = typeof deviceName === 'function' ? deviceName() : deviceName
    return value || os.hostname()
  }

  function publishPaths() {
    return publishRoots().map((root) => path.join(root, PUBLISH_DIR, DEVICES_DIR, state.deviceId + '.json'))
  }

  function packageDirs(deviceIdValue, skillId) {
    if (!isValidDeviceId(deviceIdValue) || !isValidSkillId(skillId)) return []
    return publishRoots().map((root) => path.join(root, PUBLISH_DIR, PACKAGES_DIR, deviceIdValue, skillId))
  }

  function publishPackage(skill) {
    const targets = packageDirs(state.deviceId, skill.id)
    const staging = targets.map((target) => target + '.tmp-' + process.pid + '-' + now())
    try {
      for (const dir of staging) fs.rmSync(dir, { recursive: true, force: true })
      for (const entry of skill.files) {
        const content = fs.readFileSync(entry.abs)
        for (const dir of staging) {
          const to = safeJoin(dir, entry.path)
          fs.mkdirSync(path.dirname(to), { recursive: true })
          fs.writeFileSync(to, content)
        }
      }
      targets.forEach((target, index) => {
        fs.rmSync(target, { recursive: true, force: true })
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(staging[index], target)
      })
      return { files: skill.files.length, bytes: skill.bytes, publishedAt: now() }
    } catch (error) {
      for (const dir of staging) fs.rmSync(dir, { recursive: true, force: true })
      throw error
    }
  }

  function publish() {
    const inventory = scanSkillRoot(skillRoot)
    const doc = {
      version: 1,
      device: {
        id: state.deviceId,
        name: currentDeviceName(),
        platform: os.platform() + ' ' + os.arch(),
        site: resolvedSite(),
        updatedAt: now(),
      },
      decls: state.decls,
      inventory: {},
    }
    const keep = new Set()
    for (const skill of inventory) {
      keep.add(skill.id)
      if (skill.error) {
        doc.inventory[skill.id] = { error: skill.error, kind: skill.kind, sourceName: skill.sourceName }
        continue
      }
      const secret = findSecret(skill)
      if (secret) {
        doc.inventory[skill.id] = {
          blocked: secret,
          kind: skill.kind,
          sourceName: skill.sourceName,
          files: skill.files.length,
          bytes: skill.bytes,
        }
        continue
      }
      const published = publishPackage(skill)
      doc.inventory[skill.id] = {
        kind: skill.kind,
        sourceName: skill.sourceName,
        description: skill.description,
        hash: skill.hash,
        files: skill.files.length,
        bytes: skill.bytes,
        manifest: skill.manifest,
        published,
        skipped: skill.skipped ?? [],
      }
    }
    // 清理本机已删除/改名的 skill 包，避免对端一直看到旧内容。
    for (const root of publishRoots()) {
      const deviceDir = path.join(root, PUBLISH_DIR, PACKAGES_DIR, state.deviceId)
      for (const entry of readdirSafe(deviceDir)) {
        if (!keep.has(entry.name)) fs.rmSync(path.join(deviceDir, entry.name), { recursive: true, force: true })
      }
    }
    for (const file of publishPaths()) writeJsonAtomic(file, doc)
    return doc
  }

  function peerDocs() {
    const docs = new Map()
    for (const root of publishRoots()) {
      const dir = path.join(root, PUBLISH_DIR, DEVICES_DIR)
      for (const entry of readdirSafe(dir)) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue
        if (entry.name === state.deviceId + '.json') continue
        const doc = readJson(path.join(dir, entry.name))
        // 设备 id 来自对端文件：非法值直接忽略，防止拼接进包目录时越界。
        if (!doc?.device?.id || !isValidDeviceId(doc.device.id)) continue
        const previous = docs.get(doc.device.id)
        if (!previous || Number(doc.device.updatedAt ?? 0) >= Number(previous.device.updatedAt ?? 0)) {
          docs.set(doc.device.id, doc)
        }
      }
    }
    return [...docs.values()].sort((a, b) => String(a.device.name ?? '').localeCompare(String(b.device.name ?? '')))
  }

  function selfInventory() {
    const inventory = {}
    for (const skill of scanSkillRoot(skillRoot)) {
      if (skill.error) {
        inventory[skill.id] = { error: skill.error, kind: skill.kind, sourceName: skill.sourceName }
        continue
      }
      inventory[skill.id] = {
        kind: skill.kind,
        sourceName: skill.sourceName,
        description: skill.description,
        hash: skill.hash,
        files: skill.files.length,
        bytes: skill.bytes,
        manifest: skill.manifest,
      }
    }
    return inventory
  }

  function allDecls(peers) {
    const map = new Map()
    const feed = (deviceIdValue, decls) => {
      for (const [skillId, decl] of Object.entries(decls ?? {})) {
        if (!isValidSkillId(skillId)) continue
        if (!decl || !MODES.includes(decl.mode)) continue
        const entry = {
          skillId,
          mode: decl.mode,
          at: Number(decl.at) || 0,
          deviceId: deviceIdValue,
          sourceDeviceId:
            decl.sourceDeviceId && isValidDeviceId(decl.sourceDeviceId) ? decl.sourceDeviceId : null,
        }
        const previous = map.get(skillId)
        if (!previous || entry.at > previous.at || (entry.at === previous.at && entry.deviceId < previous.deviceId)) {
          map.set(skillId, entry)
        }
      }
    }
    feed(state.deviceId, state.decls)
    for (const doc of peers) feed(doc.device.id, doc.decls)
    return map
  }

  function inventoryIndex(peers, ownInventory) {
    const map = new Map()
    const add = (deviceIdValue, inventory) => {
      for (const [skillId, entry] of Object.entries(inventory ?? {})) {
        if (!isValidSkillId(skillId)) continue
        if (!entry || entry.error || entry.blocked) continue
        const manifest = Array.isArray(entry.manifest) ? entry.manifest : []
        if (!manifest.length) continue
        const validManifest = manifest.every(
          (item) =>
            item &&
            typeof item.path === 'string' &&
            Number.isFinite(item.size) &&
            typeof item.sha256 === 'string',
        )
        if (!validManifest) continue
        const list = map.get(skillId) ?? []
        // 哈希以清单为准重算：对端文档里的 hash 字段可以被伪造，
        // 用来把本机已有 skill 误判为「同内容」而跳过覆盖确认。
        list.push({ deviceId: deviceIdValue, ...entry, manifest, hash: hashManifest(manifest) })
        map.set(skillId, list)
      }
    }
    add(state.deviceId, ownInventory)
    for (const doc of peers) add(doc.device.id, doc.inventory)
    for (const list of map.values()) list.sort((a, b) => a.deviceId.localeCompare(b.deviceId))
    return map
  }

  function collect() {
    const peers = peerDocs()
    const own = selfInventory()
    const decls = allDecls(peers)
    const index = inventoryIndex(peers, own)
    const siteValue = resolvedSite()
    const ids = new Set(
      [...index.keys(), ...decls.keys(), ...Object.keys(state.managed)].filter(isValidSkillId),
    )
    const rows = [...ids].sort().map((skillId) => {
      const decl = decls.get(skillId) ?? null
      const sources = index.get(skillId) ?? []
      const hashes = [...new Set(sources.map((source) => source.hash))]
      let source = null
      if (decl?.sourceDeviceId) source = sources.find((item) => item.deviceId === decl.sourceDeviceId) ?? null
      if (!source && decl?.deviceId) source = sources.find((item) => item.deviceId === decl.deviceId) ?? null
      if (!source) source = sources[0] ?? null
      const effective = decl ? effectiveFor(decl.mode, siteValue) : false
      const installed = state.managed[skillId] ?? null
      let status = 'idle'
      if (hashes.length > 1) status = 'content-conflict'
      else if (effective && !source) status = 'missing-content'
      else if (effective && source && installed?.hash !== source.hash) status = 'pending-apply'
      else if (effective && source) status = 'applied'
      else if (!effective && installed) status = 'pending-remove'
      return { skillId, decl, sources, source, effective, installed, status, hashes }
    })
    return { peers, siteValue, rows }
  }

  function snapshot() {
    const { peers, siteValue, rows } = collect()
    const summary = { total: rows.length, applied: 0, pendingApply: 0, pendingRemove: 0, conflicts: 0, missing: 0 }
    for (const row of rows) {
      if (row.status === 'applied') summary.applied += 1
      else if (row.status === 'pending-apply') summary.pendingApply += 1
      else if (row.status === 'pending-remove') summary.pendingRemove += 1
      else if (row.status === 'content-conflict') summary.conflicts += 1
      else if (row.status === 'missing-content') summary.missing += 1
    }
    return {
      deviceId: state.deviceId,
      deviceName: currentDeviceName(),
      site: siteValue,
      skillRoot,
      publishPaths: publishPaths(),
      summary,
      rows: rows.map((row) => ({
        id: row.skillId,
        mode: row.decl?.mode ?? 'both',
        at: row.decl?.at ?? null,
        declaredBy: row.decl?.deviceId ?? null,
        effective: row.effective,
        sourceDeviceId: row.source?.deviceId ?? null,
        hash: row.source?.hash ?? null,
        installed: row.installed
          ? { hash: row.installed.hash, appliedAt: row.installed.appliedAt, target: row.installed.target }
          : null,
        status: row.status,
        sources: row.sources.map((source) => ({
          deviceId: source.deviceId,
          hash: source.hash,
          files: source.files,
          bytes: source.bytes,
          kind: source.kind,
        })),
      })),
      peers: peers.map((doc) => ({
        deviceId: doc.device.id,
        name: doc.device.name ?? '',
        site: doc.device.site ?? null,
        updatedAt: doc.device.updatedAt ?? null,
        skills: Object.keys(doc.inventory ?? {}).length,
        decls: Object.keys(doc.decls ?? {}).length,
      })),
      modes: ['both', 'off'],
    }
  }

  function update({ site: nextSite, skillId, mode, sourceDeviceId } = {}) {
    if (nextSite !== undefined) {
      if (nextSite !== 'server' && nextSite !== 'local') throw new Error('未知的本机位置：' + nextSite)
      state.site = nextSite
    }
    if (skillId) {
      if (!MODES.includes(mode)) throw new Error('未知的同步模式：' + mode)
      state.decls[skillId] = {
        mode,
        at: now(),
        ...(sourceDeviceId ? { sourceDeviceId: String(sourceDeviceId) } : {}),
      }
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

  function backupTarget(target) {
    const dir = path.join(stateDir, 'skill-backup')
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, path.basename(target) + '-' + stamp(new Date(now())))
    fs.cpSync(target, dest, { recursive: true, force: true })
    return dest
  }

  function installRow(row, { force = false } = {}) {
    if (!isValidSkillId(row.skillId)) return { ok: false, error: 'skill id 不合法' }
    const source = row.source
    if (!source) return { ok: false, error: '没有可用的来源内容' }
    const sourceDir = packageDirs(source.deviceId, row.skillId).find((dir) => fs.existsSync(dir))
    if (!sourceDir) return { ok: false, error: '来源包尚未同步到本机' }
    const target = path.join(skillRoot, source.kind === 'flat' ? row.skillId + '.md' : row.skillId)
    const managed = state.managed[row.skillId] ?? null
    let backup = null
    if (fs.existsSync(target)) {
      const currentHash = hashTarget(target, source.kind)
      if (managed && managed.target === target && managed.hash !== currentHash && !force) {
        return { ok: false, error: '本机副本已被修改，确认后（force）再替换', conflict: true }
      }
      if (!managed && currentHash !== source.hash && !force) {
        return { ok: false, error: '同名 skill 已存在且不是本插件管理的内容，确认后（force）再替换', conflict: true }
      }
      if (currentHash === source.hash) {
        state.managed[row.skillId] = {
          id: row.skillId,
          kind: source.kind,
          target,
          hash: source.hash,
          appliedAt: now(),
          sourceDeviceId: source.deviceId,
        }
        saveState()
        return { ok: true, adopted: true, target }
      }
      backup = backupTarget(target)
    }
    const staging = path.join(skillRoot, '.' + row.skillId + '.tmp-' + process.pid + '-' + now())
    try {
      fs.rmSync(staging, { recursive: true, force: true })
      for (const entry of source.manifest ?? []) {
        const from = safeJoin(sourceDir, entry.path)
        const content = fs.readFileSync(from)
        if (content.length !== entry.size || sha256(content) !== entry.sha256) {
          throw new Error('文件校验失败：' + entry.path)
        }
        const to =
          source.kind === 'flat' ? staging : safeJoin(staging, entry.path)
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.writeFileSync(to, content)
      }
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true })
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.renameSync(staging, target)
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true })
      return { ok: false, error: error.message, backup }
    }
    state.managed[row.skillId] = {
      id: row.skillId,
      kind: source.kind,
      target,
      hash: source.hash,
      appliedAt: now(),
      sourceDeviceId: source.deviceId,
      ...(backup ? { backup } : {}),
    }
    saveState()
    return { ok: true, target, backup }
  }

  function removeRow(row, { force = false } = {}) {
    const managed = state.managed[row.skillId]
    if (!managed) return { ok: false, error: '没有由本插件管理的副本' }
    if (!fs.existsSync(managed.target)) {
      delete state.managed[row.skillId]
      saveState()
      return { ok: true, removed: false }
    }
    const currentHash = hashTarget(managed.target, managed.kind)
    if (currentHash !== managed.hash && !force) {
      return { ok: false, error: '本机副本已被修改，确认后（force）再移除', conflict: true }
    }
    const backup = backupTarget(managed.target)
    fs.rmSync(managed.target, { recursive: true, force: true })
    delete state.managed[row.skillId]
    saveState()
    return { ok: true, removed: true, backup }
  }

  async function apply({ skillId, all = false, force = false, sourceDeviceId } = {}) {
    const { rows } = collect()
    // 「全部应用」只处理本机真正需要、且尚未应用的行；显式指定 skill 时保留错误反馈。
    const targets = skillId
      ? rows.filter((row) => row.skillId === skillId)
      : all
        ? rows.filter((row) => row.effective && row.status !== 'applied')
        : []
    if (!targets.length) throw new Error('没有可应用的 skill')
    const results = []
    for (const row of targets) {
      // 内容冲突时由界面显式指定来源；只接受确实持有该 skill 的设备。
      const chosen =
        sourceDeviceId && row.sources.some((source) => source.deviceId === sourceDeviceId)
          ? { ...row, source: row.sources.find((source) => source.deviceId === sourceDeviceId) }
          : row
      if (!chosen.effective) {
        results.push({ id: row.skillId, ok: false, error: '当前设备不需要该 skill' })
        continue
      }
      try {
        results.push({ id: row.skillId, ...installRow(chosen, { force }) })
      } catch (error) {
        results.push({ id: row.skillId, ok: false, error: error.message })
      }
    }
    return { results, snapshot: snapshot() }
  }

  function remove({ skillId, force = false } = {}) {
    const { rows } = collect()
    const row = rows.find((item) => item.skillId === skillId)
    if (!row) throw new Error('skill 不存在：' + skillId)
    return { ...removeRow(row, { force }), snapshot: snapshot() }
  }

  function reset() {
    state.decls = {}
    saveState()
    let warning = null
    try {
      publish()
    } catch (error) {
      warning = error.message
    }
    return { ...snapshot(), warning }
  }

  function scan() {
    publish()
    return snapshot()
  }

  return {
    snapshot,
    update,
    apply,
    remove,
    reset,
    scan,
    publish,
    deviceId: () => state.deviceId,
    site: resolvedSite,
  }
}
