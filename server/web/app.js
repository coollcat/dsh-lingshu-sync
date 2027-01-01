/**
 * 灵枢同步 · Web 端界面逻辑
 * 流程：选择连接模式 → 填写该模式参数 → 生成一次性配对链接。
 * 设备列表由 SSE 实时刷新。
 */
const MODE_LABELS = { ssh: 'SSH', lan: '局域网 (LAN)', public: '公网 (Public Internet)' }
const MODE_FIELDS = {
  ssh: [
    { key: 'host', label: 'SSH 主机', placeholder: '例如 192.168.1.10 或 example.com' },
    { key: 'port', label: 'SSH 端口', placeholder: '22', type: 'number' },
    { key: 'user', label: 'SSH 用户', placeholder: 'user' },
    { key: 'remotePort', label: '同步服务端口（DSH Web）', placeholder: '3080', type: 'number' },
    { key: 'remotePath', label: '记忆目录（可选，仅记录）', placeholder: '~/.dsh/.dsh-memory/data/mdcg' },
  ],
  lan: [{ key: 'baseUrl', label: '局域网地址', placeholder: 'http://192.168.1.10:3080' }],
  public: [{ key: 'baseUrl', label: '公网地址', placeholder: 'https://sync.example.com' }],
}

const state = {
  mode: localStorage.getItem('lingshu-sync.mode') ?? '',
  pairing: null,
  profiles: {},
  devices: [],
  timer: null,
  poller: null,
}

const $ = (id) => document.getElementById(id)

function formatMinute(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date)
  const get = (type) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || `请求失败（${response.status}）`)
    error.payload = payload
    throw error
  }
  return payload
}

function renderProfileForm() {
  const form = $('profile-form')
  form.replaceChildren()
  if (!state.mode) {
    const note = document.createElement('div')
    note.className = 'hint'
    note.textContent = '先选择连接模式。'
    form.append(note)
    return
  }
  for (const field of MODE_FIELDS[state.mode] ?? []) {
    const wrap = document.createElement('div')
    wrap.className = 'field'
    const label = document.createElement('label')
    label.textContent = field.label
    label.htmlFor = `profile-${field.key}`
    const input = document.createElement('input')
    input.id = `profile-${field.key}`
    input.name = field.key
    input.placeholder = field.placeholder ?? ''
    input.type = field.type ?? 'text'
    input.value = state.profiles[state.mode]?.[field.key] ?? ''
    wrap.append(label, input)
    form.append(wrap)
  }
}

function collectProfile() {
  const profile = {}
  for (const field of MODE_FIELDS[state.mode] ?? []) {
    profile[field.key] = $(`profile-${field.key}`).value.trim()
  }
  return profile
}

function renderPairing() {
  const box = $('pairing')
  if (!state.pairing) {
    box.hidden = true
    return
  }
  box.hidden = false
  $('pair-link').value = state.pairing.link ?? ''
  $('code').textContent = state.pairing.codeText
  const errorBox = $('code-error')
  const error = state.pairing.used
    ? '配对链接已被使用，请重新生成'
    : state.pairing.lastError
  errorBox.hidden = !error
  errorBox.textContent = error ?? ''

  const meta = $('code-meta')
  if (state.pairing.expired) {
    meta.textContent = '配对链接已过期，请重新生成。'
    return
  }
  const total = Math.max(0, Math.floor((state.pairing.expiresAt - Date.now()) / 1000))
  const hours = String(Math.floor(total / 3600)).padStart(2, '0')
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const seconds = String(total % 60).padStart(2, '0')
  meta.textContent =
    `有效期至 ${formatMinute(state.pairing.expiresAt)}（剩余 ${hours}:${minutes}:${seconds}）` +
    ` · 模式 ${MODE_LABELS[state.pairing.mode] ?? state.pairing.mode}` +
    ` · 已配对 ${state.pairing.pairedCount} 台`
}

function stopPairingTimers() {
  if (state.timer) clearInterval(state.timer)
  if (state.poller) clearTimeout(state.poller)
  state.timer = null
  state.poller = null
}

async function generatePairing() {
  if (!state.mode) {
    window.alert('请先选择连接模式')
    return
  }
  // 重新生成前先停掉上一轮的倒计时与轮询，避免多条轮询链并发。
  stopPairingTimers()
  try {
    const payload = await api('/api/pairing', {
      method: 'POST',
      body: JSON.stringify({ mode: state.mode, profile: collectProfile() }),
    })
    state.pairing = payload.pairing
    renderPairing()
    startCountdown()
    pollPairing()
  } catch (error) {
    state.pairing = null
    renderPairing()
    window.alert(error.message)
  }
}

function clearPairing() {
  state.pairing = null
  stopPairingTimers()
  renderPairing()
}

function startCountdown() {
  if (state.timer) clearInterval(state.timer)
  state.timer = setInterval(() => {
    if (!state.pairing) return
    if (Date.now() >= state.pairing.expiresAt) {
      state.pairing.expired = true
      clearInterval(state.timer)
      state.timer = null
    }
    renderPairing()
  }, 1000)
}

async function pollPairing() {
  const target = state.pairing
  if (!target) return
  try {
    const payload = await api(`/api/pairing/${encodeURIComponent(target.code)}`)
    // 响应回来时用户可能已重新生成或清空：只接受仍在展示的同一条链接。
    if (!state.pairing || state.pairing.code !== target.code) return
    state.pairing = { ...state.pairing, ...payload.pairing }
    renderPairing()
  } catch (error) {
    if (!state.pairing || state.pairing.code !== target.code) return
    const pairing = error?.payload?.pairing
    if (pairing?.expired || pairing?.used) {
      state.pairing = { ...state.pairing, ...pairing }
      renderPairing()
      return
    }
    /* 网络抖动忽略，倒计时继续 */
  }
  if (
    state.pairing &&
    state.pairing.code === target.code &&
    !state.pairing.expired &&
    !state.pairing.used
  ) {
    state.poller = setTimeout(pollPairing, 5000)
  }
}

function renderDevices() {
  const tbody = $('device-rows')
  tbody.replaceChildren()
  $('device-count').textContent = `${state.devices.length} 台`
  if (!state.devices.length) {
    const row = document.createElement('tr')
    row.className = 'empty'
    const cell = document.createElement('td')
    cell.colSpan = 6
    cell.textContent = '暂无设备，等待桌面端配对…'
    row.append(cell)
    tbody.append(row)
    return
  }
  for (const device of state.devices) {
    const row = document.createElement('tr')
    const name = document.createElement('td')
    name.className = 'device-name'
    name.textContent = device.name
    const type = document.createElement('td')
    type.className = 'device-type'
    type.textContent = device.type
    const connectedAt = document.createElement('td')
    connectedAt.className = 'mono'
    connectedAt.textContent = device.connectedAtText
    const mode = document.createElement('td')
    mode.textContent = device.modeLabel
    const status = document.createElement('td')
    const dot = document.createElement('span')
    dot.className = `dot ${device.status === 'online' ? 'online' : 'offline'}`
    const statusText = document.createElement('span')
    statusText.className = device.status === 'online' ? 'status-online' : 'status-offline'
    statusText.textContent = device.statusLabel
    status.append(dot, statusText)
    const latency = document.createElement('td')
    latency.className = 'mono'
    latency.textContent = device.latencyMs == null ? '—' : `${device.latencyMs} ms`
    row.append(name, type, connectedAt, mode, status, latency)
    tbody.append(row)
  }
}

function connectEvents() {
  const source = new EventSource('/api/events')
  source.addEventListener('devices', (event) => {
    const payload = JSON.parse(event.data)
    state.devices = payload.devices ?? []
    renderDevices()
  })
  source.onerror = () => {
    /* EventSource 自动重连 */
  }
}

function selectMode(mode) {
  state.mode = mode
  localStorage.setItem('lingshu-sync.mode', mode)
  document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true
  renderProfileForm()
  clearPairing()
}

async function saveProfile() {
  const status = $('save-status')
  if (!state.mode) {
    status.textContent = '先选择连接模式。'
    return
  }
  try {
    const payload = await api(`/api/profiles/${state.mode}`, {
      method: 'PUT',
      body: JSON.stringify(collectProfile()),
    })
    state.profiles = payload.profiles
    status.textContent = '已保存。'
    setTimeout(() => { status.textContent = '' }, 2500)
  } catch (error) {
    status.textContent = error.message
  }
}

async function copyLink() {
  const value = $('pair-link').value
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    $('copy-link').textContent = '已复制'
    setTimeout(() => { $('copy-link').textContent = '复制' }, 1600)
  } catch {
    $('pair-link').select()
    document.execCommand?.('copy')
  }
}

async function init() {
  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener('change', () => selectMode(radio.value))
  }
  $('generate').addEventListener('click', generatePairing)
  $('regenerate').addEventListener('click', generatePairing)
  $('copy-link').addEventListener('click', copyLink)
  $('save-profile').addEventListener('click', saveProfile)

  try {
    const [profilesPayload, devicesPayload] = await Promise.all([
      api('/api/profiles'),
      api('/api/devices'),
    ])
    state.profiles = profilesPayload.profiles
    state.devices = devicesPayload.devices
    renderDevices()
  } catch (error) {
    console.error(error)
  }
  connectEvents()
  if (state.mode) selectMode(state.mode)
  else renderProfileForm()
}

init()
