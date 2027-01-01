import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMemoryService } from '../lib/memory.js'

function tmpRoot(prefix = 'lingshu-memory-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

test('memory root 支持函数：每次请求重新解析', () => {
  const first = tmpRoot()
  const second = tmpRoot()
  let root = first
  fs.writeFileSync(path.join(first, 'a.md'), 'a')
  fs.writeFileSync(path.join(second, 'b.md'), 'b')

  const memory = createMemoryService({ root: () => root })
  assert.equal(memory.manifest().root, first)
  assert.deepEqual(memory.manifest().files.map((entry) => entry.path), ['a.md'])

  root = second
  assert.equal(memory.manifest().root, second)
  assert.deepEqual(memory.manifest().files.map((entry) => entry.path), ['b.md'])
})

test('memory removeFile 拒绝删除根目录与目录，文件删除仍可用', () => {
  const root = tmpRoot()
  fs.mkdirSync(path.join(root, 'dir'))
  fs.writeFileSync(path.join(root, 'dir', 'a.md'), 'a')
  const memory = createMemoryService({ root })
  assert.equal(memory.acquireLease('dev').ok, true)
  assert.equal(memory.removeFile('.', { deviceId: 'dev' }).ok, false)
  assert.equal(memory.removeFile('', { deviceId: 'dev' }).ok, false)
  assert.equal(memory.removeFile('dir', { deviceId: 'dev' }).ok, false)
  assert.equal(fs.existsSync(path.join(root, 'dir', 'a.md')), true)
  assert.equal(memory.removeFile('dir/a.md', { deviceId: 'dev' }).ok, true)
  assert.equal(fs.existsSync(path.join(root, 'dir', 'a.md')), false)
})
