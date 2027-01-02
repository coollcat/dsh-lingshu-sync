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

test('来源记录：首次落入本机的设备、改写不改来源、删除清除', () => {
  const root = tmpRoot()
  const originFile = path.join(tmpRoot('lingshu-origin-'), 'memory-origins.json')
  const memory = createMemoryService({ root, originFile })
  memory.acquireLease('pc-home')
  assert.equal(memory.writeFile('contextual/a.md', 'a', { deviceId: 'pc-home' }).ok, true)
  assert.equal(memory.origins()['contextual/a.md'].deviceId, 'pc-home')
  // 本机生成的文件没有来源记录（视为本机/服务器）。
  fs.mkdirSync(path.join(root, 'contextual'), { recursive: true })
  fs.writeFileSync(path.join(root, 'contextual/local.md'), 'local')
  assert.equal(memory.origins()['contextual/local.md'], undefined)
  // 对端改写已有文件（如 access_count）不改变首次来源。
  memory.releaseLease('pc-home')
  memory.acquireLease('pc-two')
  assert.equal(memory.writeFile('contextual/a.md', 'a2', { deviceId: 'pc-two' }).ok, true)
  assert.equal(memory.origins()['contextual/a.md'].deviceId, 'pc-home')
  // 重建服务后仍可读，删除文件来源随之清除。
  const reopened = createMemoryService({ root, originFile })
  assert.equal(reopened.origins()['contextual/a.md'].deviceId, 'pc-home')
  reopened.acquireLease('pc-two')
  assert.equal(reopened.removeFile('contextual/a.md', { deviceId: 'pc-two' }).ok, true)
  assert.equal(reopened.origins()['contextual/a.md'], undefined)
})
