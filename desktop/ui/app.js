/**
 * 灵枢同步 · 桌面端设置界面逻辑
 * 每秒轮询本地代理状态；连接/断开走本地 HTTP API。
 */
const $ = (id) => document.getElementById(id)
let prefilledName = false
let prefilledServer = false
let refreshing = false

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok && !payload.status) {
    throw new Error(payload.error || `请求失败（${response.status}）`)
  }
  return payload
}

function chipClass(status) {
  if (status === '已连接') return 'chip connected'
  if (status === '已配置') return 'chip configured'
  if (status === '错误') return 'chip error'
  return 'chip'
}

function formatClock(ms) {
  return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false })
}

function render(status) {
  const chip = $('status-chip')
  chip.textContent = status.statusLabel
  chip.className = chipClass(status.status)

  $('fact-name').textContent = status.deviceName || '—'
  $('fact-type').textContent = status.deviceType || '—'
  $('fact-mode').textContent = status.modeLabel || '—'
  $('fact-latency').textContent = status.latencyMs == null ? '—' : `${status.latencyMs} ms`
  $('fact-sync-root').textContent = status.syncRoot || '—'
  $('fact-lingshu-root').textContent = status.lingshu?.configuredRoot || '（未配置）'

  const errorBox = $('last-error')
  if (status.lastError) {
    errorBox.hidden = false
    errorBox.textContent = status.lastError
  } else {
    errorBox.hidden = true
    errorBox.textContent = ''
  }

  const logs = $('logs')
  logs.textContent = (status.logs ?? [])
    .map((entry) => `[${formatClock(entry.at)}] ${entry.text}`)
    .join('\n')
  logs.scrollTop = logs.scrollHeight

  // 两个字段各自只预填一次：首轮状态里可能还没有值，不能因为一次空值就放弃。
  if (!prefilledName && status.deviceName) {
    $('device-name').value = status.deviceName
    prefilledName = true
  }
  if (!prefilledServer && status.serverUrl) {
    $('server-url').value = status.serverUrl
    prefilledServer = true
  }
}

async function refresh() {
  if (refreshing) return
  if (typeof document !== 'undefined' && document.hidden) return
  refreshing = true
  try {
    const payload = await api('/api/status')
    if (payload.ok) render(payload.status)
  } catch {
    /* 本地代理未就绪时忽略，下一轮继续 */
  } finally {
    refreshing = false
  }
}

async function connect(event) {
  event.preventDefault()
  const button = $('connect')
  const hint = $('form-hint')
  const deviceName = $('device-name').value.trim()
  if (!deviceName) {
    hint.textContent = '请先为设备设定名称'
    $('device-name').focus()
    return
  }
  button.disabled = true
  hint.textContent = '正在连接…'
  try {
    const payload = await api('/api/connect', {
      method: 'POST',
      body: JSON.stringify({
        deviceName,
        link: $('pairing-code').value.trim() || undefined,
        serverUrl: $('server-url').value.trim() || undefined,
      }),
    })
    if (payload.status) render(payload.status)
    if (payload.ok === false) throw new Error(payload.error || '连接失败')
    hint.textContent = ''
  } catch (error) {
    hint.textContent = error.message
  } finally {
    button.disabled = false
  }
}

async function disconnect() {
  try {
    const payload = await api('/api/disconnect', { method: 'POST', body: '{}' })
    if (payload.status) render(payload.status)
  } catch (error) {
    $('form-hint').textContent = error.message
  }
}

$('connect-form').addEventListener('submit', connect)
$('disconnect').addEventListener('click', disconnect)
refresh()
setInterval(refresh, 1200)
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh()
  })
}
