/**
 * 灵枢同步 · 记忆文件遍历（服务端与桌面端共用）
 * 跳过锁文件与版本库元数据；路径必须落在根目录内。
 */
import fs from 'node:fs'
import path from 'node:path'

export function isSkippedMemoryPath(name) {
  return (
    name.endsWith('.lock') ||
    name === '.git' ||
    name === 'node_modules' ||
    name.startsWith('.git-')
  )
}

/** 递归列出记忆根下所有文件：[{path, size, mtimeMs}]，按路径排序。 */
export function walkMemoryFiles(root) {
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
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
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
