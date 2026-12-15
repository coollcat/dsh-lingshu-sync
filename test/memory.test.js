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
