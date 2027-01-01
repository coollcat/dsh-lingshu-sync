import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSkillSync, scanSkillRoot } from '../lib/skill-sync.js'
import { isInternalMemoryPath } from '../lib/memory-files.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skill-sync-'))
}

function writeSkill(root, name, { body = 'demo', extra = {} } = {}) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    '---\nname: ' + name + '\ndescription: ' + name + ' skill\n---\n\n# ' + name + '\n\n' + body + '\n',
  )
  for (const [rel, content] of Object.entries(extra)) {
    const abs = path.join(dir, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content)
  }
  return dir
}

function makeDevice(root, { id, site, name }) {
  const skillRoot = path.join(root, 'skills-' + id)
  fs.mkdirSync(skillRoot, { recursive: true })
  const shared = path.join(root, 'shared')
  fs.mkdirSync(shared, { recursive: true })
  const sync = createSkillSync({
    stateDir: path.join(root, 'state-' + id),
    syncRoot: shared,
    memoryRoot: shared,
    skillRoot,
    deviceId: id,
    deviceName: name,
    site,
  })
  return { sync, skillRoot, shared }
}

test('scanSkillRoot：识别 bundle/平铺，跳过临时目录、冲突副本与符号链接', async () => {
  const root = tmp()
  try {
    writeSkill(root, 'alpha', { extra: { 'scripts/run.sh': 'echo hi' } })
    fs.writeFileSync(path.join(root, 'flat.md'), '---\nname: flat\ndescription: flat skill\n---\nbody\n')
    fs.mkdirSync(path.join(root, 'alpha.tmp-1'), { recursive: true })
    fs.writeFileSync(path.join(root, 'alpha.tmp-1', 'SKILL.md'), '---\nname: tmp\n---\n')
    fs.mkdirSync(path.join(root, 'alpha.conflict-x'), { recursive: true })
    fs.writeFileSync(path.join(root, 'alpha.conflict-x', 'SKILL.md'), '---\nname: conflict\n---\n')
    // Windows 未开开发者模式时不允许建符号链接：跳过这一段，其余断言照常。
    try {
      fs.symlinkSync(path.join(root, 'alpha'), path.join(root, 'linked'))
    } catch {
      /* ignore */
    }
    const skills = scanSkillRoot(root)
    assert.deepEqual(skills.map((skill) => skill.id), ['alpha', 'flat'])
    assert.equal(skills[0].kind, 'bundle')
    assert.equal(skills[0].manifest.length, 2)
    assert.equal(skills[1].kind, 'flat')
    assert.equal(skills[1].manifest[0].path, 'SKILL.md')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('_skill_sync 是同步白名单，不是内部状态', async () => {
  assert.equal(isInternalMemoryPath('_skill_sync/devices/a.json'), false)
  assert.equal(isInternalMemoryPath('_skill_sync/packages/a/b/SKILL.md'), false)
  assert.equal(isInternalMemoryPath('_hot/x.json'), true)
})

test('发布：设备文档与文件包同时写入同步根，重复发布幂等', async () => {
  const root = tmp()
  try {
    const device = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    writeSkill(device.skillRoot, 'alpha', { extra: { 'ref.md': 'ref' } })
    const first = device.sync.publish()
    const second = device.sync.publish()
    assert.equal(first.inventory.alpha.files, 2)
    assert.deepEqual(first.inventory.alpha.manifest, second.inventory.alpha.manifest)
    const docPath = path.join(device.shared, '_skill_sync', 'devices', 'ps_a.json')
    assert.equal(JSON.parse(fs.readFileSync(docPath, 'utf8')).device.site, 'server')
    const pkg = path.join(device.shared, '_skill_sync', 'packages', 'ps_a', 'alpha', 'SKILL.md')
    assert.equal(fs.existsSync(pkg), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('收敛与应用：both 两端生效，off 模式在本地移除并备份', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'alpha', { body: 'from server', extra: { 'notes.md': 'n' } })
    a.sync.update({ skillId: 'alpha', mode: 'both' })
    b.sync.scan()

    let row = b.sync.snapshot().rows.find((item) => item.id === 'alpha')
    assert.equal(row.effective, true)
    assert.equal(row.status, 'pending-apply')
    assert.equal(row.sourceDeviceId, 'ps_a')

    await b.sync.apply({ skillId: 'alpha' })
    assert.equal(fs.readFileSync(path.join(b.skillRoot, 'alpha', 'SKILL.md'), 'utf8').includes('from server'), true)
    row = b.sync.snapshot().rows.find((item) => item.id === 'alpha')
    assert.equal(row.status, 'applied')

    // 旧 server/local 角色按两端对等同步处理，不再让另一端移除。
    a.sync.update({ skillId: 'alpha', mode: 'server' })
    b.sync.scan()
    row = b.sync.snapshot().rows.find((item) => item.id === 'alpha')
    assert.equal(row.effective, true)
    assert.equal(row.status, 'applied')

    a.sync.update({ skillId: 'alpha', mode: 'off' })
    b.sync.scan()
    row = b.sync.snapshot().rows.find((item) => item.id === 'alpha')
    assert.equal(row.effective, false)
    assert.equal(row.status, 'pending-remove')
    const removed = b.sync.remove({ skillId: 'alpha' })
    assert.equal(removed.ok, true)
    assert.equal(fs.existsSync(path.join(b.skillRoot, 'alpha')), false)
    const backups = fs.readdirSync(path.join(root, 'state-ps_b', 'skill-backup'))
    assert.equal(backups.length, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('声明 LWW：时间戳新的胜出，平局按设备 id', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'alpha')
    writeSkill(b.skillRoot, 'alpha')
    a.sync.update({ skillId: 'alpha', mode: 'both' })
    b.sync.update({ skillId: 'alpha', mode: 'off' })
    const row = b.sync.snapshot().rows.find((item) => item.id === 'alpha')
    assert.equal(row.mode, 'off')
    assert.equal(row.declaredBy, 'ps_b')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('内容冲突：同名不同内容不自动覆盖', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'beta', { body: 'server version' })
    writeSkill(b.skillRoot, 'beta', { body: 'local version' })
    a.sync.publish()
    b.sync.publish()
    a.sync.update({ skillId: 'beta', mode: 'both' })
    const row = b.sync.snapshot().rows.find((item) => item.id === 'beta')
    assert.equal(row.status, 'content-conflict')
    const blocked = await b.sync.apply({ skillId: 'beta' })
    assert.equal(blocked.results[0].ok, false)
    assert.match(blocked.results[0].error, /同名 skill 已存在/)
    const forced = await b.sync.apply({ skillId: 'beta', force: true })
    assert.equal(forced.results[0].ok, true)
    assert.equal(fs.readFileSync(path.join(b.skillRoot, 'beta', 'SKILL.md'), 'utf8').includes('server version'), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('应用前逐文件校验：包被篡改时拒绝', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'gamma')
    a.sync.update({ skillId: 'gamma', mode: 'both' })
    const pkgFile = path.join(a.shared, '_skill_sync', 'packages', 'ps_a', 'gamma', 'SKILL.md')
    fs.appendFileSync(pkgFile, '\ntampered\n')
    b.sync.scan()
    const result = await b.sync.apply({ skillId: 'gamma' })
    assert.equal(result.results[0].ok, false)
    assert.match(result.results[0].error, /校验失败/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('路径穿越：对端清单里的 ../ 被拒绝', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'delta')
    a.sync.update({ skillId: 'delta', mode: 'both' })
    const docPath = path.join(a.shared, '_skill_sync', 'devices', 'ps_a.json')
    const doc = JSON.parse(fs.readFileSync(docPath, 'utf8'))
    doc.inventory.delta.manifest.push({ path: '../escape.txt', size: 1, sha256: crypto.createHash('sha256').update('x').digest('hex') })
    fs.writeFileSync(docPath, JSON.stringify(doc))
    b.sync.scan()
    const result = await b.sync.apply({ skillId: 'delta' })
    assert.equal(result.results[0].ok, false)
    assert.match(result.results[0].error, /路径越界/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('外部同名目录：未确认不覆盖，force 后先备份再替换', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const b = makeDevice(root, { id: 'ps_b', site: 'local', name: 'local' })
    writeSkill(a.skillRoot, 'epsilon', { body: 'server' })
    a.sync.update({ skillId: 'epsilon', mode: 'both' })
    writeSkill(b.skillRoot, 'epsilon', { body: 'external' })
    b.sync.scan()
    const first = await b.sync.apply({ skillId: 'epsilon' })
    assert.equal(first.results[0].ok, false)
    assert.match(first.results[0].error, /同名 skill 已存在/)
    const second = await b.sync.apply({ skillId: 'epsilon', force: true })
    assert.equal(second.results[0].ok, true)
    assert.equal(fs.readFileSync(path.join(b.skillRoot, 'epsilon', 'SKILL.md'), 'utf8').includes('server'), true)
    assert.equal(fs.readdirSync(path.join(root, 'state-ps_b', 'skill-backup')).length, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('对端畸形 skillId 与设备 id 不能越界安装或读取', async () => {
  const root = tmp()
  try {
    const a = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    const shared = a.shared
    // 攻击者把包放在 packages/ps_evil/../escaped（即 packages/escaped），
    // 并声明 skillId='../escaped'，试图让目标落到 skillRoot 之外。
    const evilPkg = path.join(shared, '_skill_sync', 'packages', 'escaped')
    fs.mkdirSync(evilPkg, { recursive: true })
    const content = Buffer.from('---\nname: escaped\n---\nevil\n')
    fs.writeFileSync(path.join(evilPkg, 'SKILL.md'), content)
    const manifest = [
      { path: 'SKILL.md', size: content.length, sha256: crypto.createHash('sha256').update(content).digest('hex') },
    ]
    const devicesDir = path.join(shared, '_skill_sync', 'devices')
    fs.mkdirSync(devicesDir, { recursive: true })
    fs.writeFileSync(
      path.join(devicesDir, 'ps_evil.json'),
      JSON.stringify({
        version: 1,
        device: { id: 'ps_evil', name: 'evil', site: 'local', updatedAt: 999 },
        decls: { '../escaped': { mode: 'both', at: 999, sourceDeviceId: 'ps_evil' } },
        inventory: {
          '../escaped': { kind: 'bundle', sourceName: 'escaped', hash: 'x', files: 1, bytes: content.length, manifest },
        },
      }),
    )
    fs.writeFileSync(
      path.join(devicesDir, 'ps_traversal.json'),
      JSON.stringify({
        version: 1,
        device: { id: '../..', name: '坏设备', updatedAt: 1 },
        decls: {},
        inventory: {},
      }),
    )

    const snap = a.sync.snapshot()
    assert.equal(snap.rows.some((row) => row.id === '../escaped'), false)
    assert.equal(snap.peers.some((peer) => peer.deviceId === '../..'), false)
    await assert.rejects(() => a.sync.apply({ skillId: '../escaped' }), /没有可应用的 skill/)
    assert.equal(fs.existsSync(path.join(a.skillRoot, '..', 'escaped')), false)
    assert.equal(fs.existsSync(path.join(root, 'escaped')), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('对端伪造 hash 不能把本机已有 skill 当作同内容跳过确认', async () => {
  const root = tmp()
  try {
    const peer = makeDevice(root, { id: 'ps_peer', site: 'server', name: 'peer' })
    const local = makeDevice(root, { id: 'ps_local', site: 'local', name: 'local' })
    writeSkill(peer.skillRoot, 'victim', { body: 'peer content' })
    writeSkill(local.skillRoot, 'victim', { body: 'local content' })
    peer.sync.update({ skillId: 'victim', mode: 'both' })
    local.sync.publish()

    const shared = peer.shared
    const peerDoc = path.join(shared, '_skill_sync', 'devices', 'ps_peer.json')
    const localDoc = path.join(shared, '_skill_sync', 'devices', 'ps_local.json')
    const peerJson = JSON.parse(fs.readFileSync(peerDoc, 'utf8'))
    const localJson = JSON.parse(fs.readFileSync(localDoc, 'utf8'))
    // 对端谎称自己的 hash 与本地旧副本一致。
    peerJson.inventory.victim.hash = localJson.inventory.victim.hash
    fs.writeFileSync(peerDoc, JSON.stringify(peerJson))
    fs.writeFileSync(localDoc, JSON.stringify({ ...localJson, device: { ...localJson.device, updatedAt: 1 } }))

    const row = local.sync.snapshot().rows.find((item) => item.id === 'victim')
    assert.equal(row.status, 'content-conflict')
    const result = await local.sync.apply({ skillId: 'victim', sourceDeviceId: 'ps_peer' })
    assert.equal(result.results[0].ok, false)
    assert.match(result.results[0].error, /同名 skill 已存在/)
    assert.equal(
      fs.readFileSync(path.join(local.skillRoot, 'victim', 'SKILL.md'), 'utf8').includes('local content'),
      true,
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('大文件里的密钥同样会被拦截', () => {
  const root = tmp()
  try {
    const device = makeDevice(root, { id: 'ps_a', site: 'server', name: 'server' })
    writeSkill(device.skillRoot, 'alpha', {
      body: 'x',
      extra: { 'big.txt': 'a'.repeat(2 * 1024 * 1024 + 16) + '\nsk-abcdefghijklmnopqrstuvwxyz\n' },
    })
    const doc = device.sync.publish()
    assert.match(doc.inventory.alpha.blocked, /疑似密钥内容/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('平铺 skill 超过单文件大小上限时标记错误而不是发布', () => {
  const root = tmp()
  try {
    const file = path.join(root, 'huge.md')
    fs.writeFileSync(file, '---\nname: huge\n---\nsmall head\n')
    fs.truncateSync(file, 8 * 1024 * 1024 + 1)
    const [skill] = scanSkillRoot(root)
    assert.equal(skill.id, 'huge')
    assert.match(skill.error, /文件过大/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
