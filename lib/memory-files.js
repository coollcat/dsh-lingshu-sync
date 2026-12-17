/**
 * 灵枢同步 · 记忆文件遍历（服务端与桌面端共用）
 * 跳过锁文件与版本库元数据；路径必须落在根目录内。
 * 冲突副本（.conflict-*）由调用方决定是否跳过：服务端为了兼容旧客户端
 * 仍然列出它们，新的同步客户端则在拉取与推送两侧都忽略。
 */
import fs from 'node:fs'
import path from 'node:path'

const CONFLICT_MARKER = '.conflict-'

export function isSkippedMemoryPath(name) {
  return (
    name.endsWith('.lock') ||
    name.endsWith('.tmp') ||
    name.includes('.tmp-') ||
    name === '.git' ||
    name === 'node_modules' ||
    name.startsWith('.git-')
  )
}

/** 是否是冲突副本（文件或目录名里带 .conflict- 标记）。 */
export function isConflictCopyPath(name) {
  return String(name ?? '')
    .split(/[\\/]/)
    .some((segment) => segment.includes(CONFLICT_MARKER))
}

/**
 * 远端清单里的相对路径能否参与同步：逐段排除锁文件、版本库元数据与
 * 冲突副本，并拒绝空段、`.`、`..`。
 */
export function isSyncableMemoryPath(relative) {
  const segments = String(relative ?? '')
    .replaceAll('\\', '/')
    .split('/')
  if (!segments.length) return false
  return segments.every(
    (segment) =>
      segment &&
      segment !== '.' &&
      segment !== '..' &&
      !isSkippedMemoryPath(segment) &&
      !segment.includes(CONFLICT_MARKER),
  )
}

/**
 * 灵枢数据根里以下划线开头的内部状态（索引、锁、审计、热数据、会话等）不参与
 * 跨设备同步：它们是本机运行态，复制到对端只会互相覆盖。`_plugin_sync` 与
 * `_skill_sync` 是本插件自己的发布目录，必须保留。
 */
export function isInternalMemoryPath(relative) {
  const first = String(relative ?? '').replaceAll('\\', '/').split('/')[0] ?? ''
  if (first === '_plugin_sync' || first === '_skill_sync') return false
  return first.startsWith('_')
}

/**
 * 递归列出记忆根下所有文件：[{path, size, mtimeMs}]，按路径排序。
 * `skipConflicts: true` 时跳过 .conflict-* 副本（桌面端推送使用）。
 */
export function walkMemoryFiles(root, { skipConflicts = false } = {}) {
  const rootAbs = path.resolve(root)
  const out = []
  function walk(dir, prefix) {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (isSkippedMemoryPath(entry.name)) continue
      if (skipConflicts && entry.name.includes(CONFLICT_MARKER)) continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (isInternalMemoryPath(rel)) continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(abs, rel)
      else if (entry.isFile()) {
        const stat = fs.statSync(abs)
        out.push({ path: rel, size: stat.size, mtimeMs: Math.round(stat.mtimeMs) })
      }
    }
  }
  walk(rootAbs, '')
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * 把旧记忆根里的记忆文档合并进新根：只复制缺失文件，绝不覆盖新根已有内容，
 * 也跳过内部状态、锁文件与冲突副本。用于首次连接时改写灵枢记忆根。
 */
export function mergeMemoryRoot(from, to, { now = () => Date.now() } = {}) {
  const source = path.resolve(from)
  const target = path.resolve(to)
  const result = { source, target, copied: 0, skipped: 0, bytes: 0, at: now() }
  if (source === target) return result

  function walk(dir, prefix) {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (isSkippedMemoryPath(entry.name)) continue
      if (entry.name.includes(CONFLICT_MARKER)) continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (!isSyncableMemoryPath(rel) || isInternalMemoryPath(rel)) continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(abs, rel)
        continue
      }
      if (!entry.isFile()) continue
      const dest = path.join(target, rel)
      if (fs.existsSync(dest)) {
        result.skipped += 1
        continue
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.copyFileSync(abs, dest)
      result.copied += 1
      result.bytes += fs.statSync(abs).size
    }
  }

  walk(source, '')
  return result
}

/** 把相对路径安全地拼到根目录内；越界抛错。 */
export function safeJoin(root, relative) {
  const rootAbs = path.resolve(root)
  const rel = String(relative ?? '').replaceAll('\\', '/')
  const abs = path.resolve(rootAbs, rel)
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
    const error = new Error('路径越界')
    error.status = 400
    throw error
  }
  return abs
}
