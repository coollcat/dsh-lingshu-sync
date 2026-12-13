/**
 * 灵枢同步 · DSH 插件（Client 半）
 *
 * 设置页新增「灵枢同步」：
 *   Web 端    选择连接模式 → 填参数 → 生成一次性配对链接 → 查看设备
 *   桌面端    填设备名称 + 配对链接 → 连接 → 看灵枢配置状态与日志
 */
window.__ModuleLoader__.load({
  id: 'dsh-lingshu-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'lingshuSync'
    const MOUNT = '/lingshu-sync'

    const zh = {
      title: '灵枢同步',
      loading: '正在加载…',
      webSide: '核心端',
      desktopSide: '接入端',
      webLead: '生成一次性配对链接，等待其他设备接入。',
      desktopLead: '粘贴核心端生成的配对链接，自动检测、安装并配置灵枢。',
      mode: '连接模式',
      modeHint: '先选模式并填写参数，再生成一次性配对链接。',
      ssh: 'SSH',
      lan: '局域网 (LAN)',
      public: '公网 (Public Internet)',
      sshHint: '经 SSH 隧道接入，适合跨网段与公网。',
      lanHint: '局域网直连，延迟最低。',
      publicHint: '经公网 HTTPS 地址接入。',
      paramHost: 'SSH 主机',
      paramSshPort: 'SSH 端口',
      paramUser: 'SSH 用户',
      paramRemotePort: '同步服务端口',
      paramRemotePath: '记忆目录（仅记录）',
      paramLanUrl: '局域网地址',
      paramPublicUrl: '公网地址',
      generate: '生成一次性配对链接',
      regenerate: '重新生成',
      saveParams: '仅保存参数',
      saved: '参数已保存',
      pairingTitle: '一次性配对链接',
      pairingHint: '在其他设备的「接入」页粘贴此链接；配对成功后立即失效。',
      copy: '复制',
      copied: '已复制',
      expires: '有效期至',
      left: '剩余',
      paired: '已配对 {n} 台',
      expired: '配对链接已过期，请重新生成',
      used: '配对链接已被使用，请重新生成',
      devices: '已连接设备',
      deviceCount: '{n} 台',
      empty: '暂无设备，等待其他设备接入…',
      colName: '设备名称',
      colType: '设备类型',
      colOnline: '上线时间',
      colMode: '连接模式',
      colStatus: '连接状态',
      colLatency: '延迟',
      online: '在线',
      offline: '离线',
      deviceName: '设备名称',
      deviceNameHint: '必填，需唯一',
      pairingLink: '配对链接 / 配对码',
      pairingLinkPlaceholder: 'lingshu-sync://pair?code=…',
      serverAddress: 'Web 端地址',
      connect: '连接',
      connecting: '正在连接…',
      disconnect: '断开',
      statusTitle: '连接状态',
      latency: '延迟',
      syncRoot: '同步目录',
      lingshuRoot: '灵枢记忆根',
      logs: '日志',
      noLogs: '暂无日志。',
      idle: '未连接',
      configured: '已配置',
      connected: '已连接',
      errorStatus: '错误',
      nameRequired: '请先为设备设定名称',
      linkRequired: '请粘贴 Web 端生成的配对链接',
      memoryRoot: 'Web 端记忆目录',
      tabCreate: '作为核心（生成链接）',
      tabUse: '接入其他设备（使用链接）',
      topologyHint: '中心化：一台核心生成链接，其余设备接入；去中心化：每台设备都生成并接入对方的链接，形成网状。',
      peers: '已接入的对端',
      peerCount: '{n} 个对端',
      peerLabel: '对端',
      reconnect: '重连',
      noPeers: '尚未接入任何对端。',
      rewriteWarning: '在本机接入会改写灵枢记忆根（写前自动备份）。',
    }

    const en = {
      title: 'Lingshu sync',
      loading: 'Loading…',
      webSide: 'Core side',
      desktopSide: 'Joining side',
      webLead: 'Create a one-time pairing link and wait for other devices to join.',
      desktopLead: 'Paste the pairing link from the core device; Lingshu is detected, installed, and configured automatically.',
      mode: 'Connection mode',
      modeHint: 'Pick a mode, fill its parameters, then create a one-time pairing link.',
      ssh: 'SSH',
      lan: 'LAN',
      public: 'Public Internet',
      sshHint: 'Through an SSH tunnel; works across networks.',
      lanHint: 'Direct on the local network; lowest latency.',
      publicHint: 'Through a public HTTPS address.',
      paramHost: 'SSH host',
      paramSshPort: 'SSH port',
      paramUser: 'SSH user',
      paramRemotePort: 'Sync service port',
      paramRemotePath: 'Memory directory (informational)',
      paramLanUrl: 'LAN address',
      paramPublicUrl: 'Public address',
      generate: 'Create one-time pairing link',
      regenerate: 'Regenerate',
      saveParams: 'Save parameters only',
      saved: 'Parameters saved',
      pairingTitle: 'One-time pairing link',
      pairingHint: 'Paste it on another device’s Join tab; it becomes invalid after the first pairing.',
      copy: 'Copy',
      copied: 'Copied',
      expires: 'Expires',
      left: 'left',
      paired: '{n} paired',
      expired: 'This pairing link expired; create a new one',
      used: 'This pairing link was already used; create a new one',
      devices: 'Connected devices',
      deviceCount: '{n}',
      empty: 'No devices yet; waiting for a device to join…',
      colName: 'Device name',
      colType: 'Type',
      colOnline: 'Online since',
      colMode: 'Mode',
      colStatus: 'Status',
      colLatency: 'Latency',
      online: 'Online',
      offline: 'Offline',
      deviceName: 'Device name',
      deviceNameHint: 'required, must be unique',
      pairingLink: 'Pairing link / code',
      pairingLinkPlaceholder: 'lingshu-sync://pair?code=…',
      serverAddress: 'Web address',
      connect: 'Connect',
      connecting: 'Connecting…',
      disconnect: 'Disconnect',
      statusTitle: 'Status',
      latency: 'Latency',
      syncRoot: 'Sync directory',
      lingshuRoot: 'Lingshu memory root',
      logs: 'Logs',
      noLogs: 'No logs yet.',
      idle: 'Not connected',
      configured: 'Configured',
      connected: 'Connected',
      errorStatus: 'Error',
      nameRequired: 'Set a device name first',
      linkRequired: 'Paste the pairing link from the Web side',
      memoryRoot: 'Web memory directory',
      tabCreate: 'As core (create link)',
      tabUse: 'Join another device (use link)',
      topologyHint: 'Centralized: one core creates links and the rest join. Decentralized: every device creates and joins the others’ links, forming a mesh.',
      peers: 'Joined peers',
      peerCount: '{n}',
      peerLabel: 'Peer',
      reconnect: 'Reconnect',
      noPeers: 'No peers joined yet.',
      rewriteWarning: 'Joining rewrites this machine’s Lingshu memory root (backed up first).',
    }

    const STYLES = `
      .lsync-root { display: grid; gap: 16px; color: var(--dsw-alias-label-primary); max-width: 920px; padding-bottom: 24px; }
      .lsync-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .lsync-title { font-size: 16px; font-weight: 650; margin: 0; }
      .lsync-sub { color: var(--dsw-alias-label-secondary); font-size: 13px; margin: 0; }
      .lsync-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 16px; background: var(--dsw-alias-bg-layer-1); display: grid; gap: 12px; }
      .lsync-card-title { font-size: 14px; font-weight: 600; margin: 0; }
      .lsync-hint { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0; }
      .lsync-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
      .lsync-mode { display: flex; align-items: flex-start; gap: 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 11px 12px; cursor: pointer; }
      .lsync-mode[data-active="true"] { border-color: var(--dsw-alias-brand-primary); }
      .lsync-mode input { margin-top: 3px; accent-color: var(--dsw-alias-brand-primary); }
      .lsync-mode strong { display: block; font-size: 13.5px; }
      .lsync-mode small { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .lsync-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .lsync-field { display: grid; gap: 4px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
      .lsync-field input { font: inherit; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; outline: none; }
      .lsync-field input:focus { border-color: var(--dsw-alias-brand-primary); }
      .lsync-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .lsync-btn { font: inherit; font-size: 13px; border-radius: 8px; padding: 8px 14px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); }
      .lsync-btn:hover { background: var(--dsw-alias-bg-layer-2); }
      .lsync-btn.primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600; }
      .lsync-btn:disabled { opacity: 0.55; cursor: progress; }
      .lsync-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 20px; letter-spacing: 2px; color: var(--dsw-alias-brand-primary); }
      .lsync-link { display: flex; gap: 8px; align-items: center; }
      .lsync-link input { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; }
      .lsync-meta { color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-error { color: var(--dsw-alias-state-error-primary); font-size: 12.5px; white-space: pre-wrap; }
      .lsync-table-wrap { overflow-x: auto; }
      .lsync-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .lsync-table th { text-align: left; font-weight: 500; color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
      .lsync-table td { padding: 9px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
      .lsync-table tr:last-child td { border-bottom: none; }
      .lsync-table td.empty { text-align: center; color: var(--dsw-alias-label-secondary); padding: 22px 0; }
      .lsync-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
      .lsync-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; background: var(--dsw-alias-state-idle-primary); }
      .lsync-dot.online { background: var(--dsw-alias-state-success-primary); }
      .lsync-status-online { color: var(--dsw-alias-state-success-primary); }
      .lsync-status-offline { color: var(--dsw-alias-label-secondary); }
      .lsync-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 18px; margin: 0; }
      .lsync-facts div { display: grid; gap: 2px; }
      .lsync-facts dt { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .lsync-facts dd { margin: 0; font-size: 13px; word-break: break-all; }
      .lsync-logs { margin: 0; padding: 10px 12px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; max-height: 240px; overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; color: var(--dsw-alias-label-secondary); }
      .lsync-tabs { display: flex; gap: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .lsync-tab { font: inherit; font-size: 13.5px; padding: 8px 12px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
      .lsync-tab.active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); font-weight: 600; }
      .lsync-pill { font-size: 12px; padding: 2px 10px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
      .lsync-pill.connected { color: var(--dsw-alias-state-success-primary); }
      .lsync-pill.configured { color: var(--dsw-alias-state-warn-primary); }
      .lsync-pill.error { color: var(--dsw-alias-state-error-primary); }
    `

    const MODE_FIELDS = {
      ssh: [
        { key: 'host', labelKey: 'paramHost', placeholder: '192.168.1.10 / example.com' },
        { key: 'port', labelKey: 'paramSshPort', placeholder: '22', type: 'number' },
        { key: 'user', labelKey: 'paramUser', placeholder: 'user' },
        { key: 'remotePort', labelKey: 'paramRemotePort', placeholder: '3080', type: 'number' },
        { key: 'remotePath', labelKey: 'paramRemotePath', placeholder: '~/.dsh/.dsh-memory/data/mdcg' },
      ],
      lan: [{ key: 'baseUrl', labelKey: 'paramLanUrl', placeholder: 'http://192.168.1.10:3080' }],
      public: [{ key: 'baseUrl', labelKey: 'paramPublicUrl', placeholder: 'https://example.com' }],
    }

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

    function formatRemaining(ms) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const hours = String(Math.floor(total / 3600)).padStart(2, '0')
      const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
      const seconds = String(total % 60).padStart(2, '0')
      return `${hours}:${minutes}:${seconds}`
    }

    async function request(route, options = {}) {
      const response = await fetch(`${MOUNT}${route}`, {
        headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
        ...options,
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `请求失败（${response.status}）`)
      return payload
    }

    function Card({ children }) {
      return h('div', { className: 'lsync-card' }, children)
    }

    function Field({ label, ...props }) {
      return h('label', { className: 'lsync-field' }, h('span', null, label), h('input', props))
    }

    function ModePicker({ t, mode, onSelect }) {
      const items = [
        { id: 'ssh', label: t('ssh'), hint: t('sshHint') },
        { id: 'lan', label: t('lan'), hint: t('lanHint') },
        { id: 'public', label: t('public'), hint: t('publicHint') },
      ]
      return h(
        'div',
        { className: 'lsync-modes', role: 'radiogroup', 'aria-label': t('mode') },
        items.map((item) =>
          h(
            'label',
            { key: item.id, className: 'lsync-mode', 'data-active': String(mode === item.id) },
            h('input', {
              type: 'radio',
              name: 'lsync-mode',
              checked: mode === item.id,
              onChange: () => onSelect(item.id),
            }),
            h('span', null, h('strong', null, item.label), h('small', null, item.hint)),
          ),
        ),
      )
    }

    function DeviceTable({ t, devices }) {
      const rows = devices.map((device) =>
        h(
          'tr',
          { key: device.id },
          h('td', null, device.name),
          h('td', null, device.type),
          h('td', { className: 'lsync-mono' }, device.connectedAtText),
          h('td', null, device.mode === 'ssh' ? t('ssh') : device.mode === 'lan' ? t('lan') : t('public')),
          h(
            'td',
            null,
            h('span', { className: `lsync-dot ${device.status === 'online' ? 'online' : ''}` }),
            h(
              'span',
              { className: device.status === 'online' ? 'lsync-status-online' : 'lsync-status-offline' },
              device.status === 'online' ? t('online') : t('offline'),
            ),
          ),
          h('td', { className: 'lsync-mono' }, device.latencyMs == null ? '—' : `${device.latencyMs} ms`),
        ),
      )
      return h(
        'div',
        { className: 'lsync-table-wrap' },
        h(
          'table',
          { className: 'lsync-table' },
          h('thead', null, h('tr', null,
            ['colName', 'colType', 'colOnline', 'colMode', 'colStatus', 'colLatency'].map((key) => h('th', { key }, key === 'colOnline' ? t('colOnline') : t(key))),
          )),
          h('tbody', null, rows.length ? rows : h('tr', null, h('td', { className: 'empty', colSpan: 6 }, t('empty')))),
        ),
      )
    }

    function PairingCard({ t, pairing }) {
      const [tick, setTick] = useState(0)
      const [message, setMessage] = useState('')
      useEffect(() => {
        const timer = setInterval(() => setTick((value) => value + 1), 1000)
        return () => clearInterval(timer)
      }, [])
      void tick
      const remaining = pairing.expiresAt - Date.now()
      const expired = pairing.expired || remaining <= 0
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(pairing.link)
          setMessage(t('copied'))
          setTimeout(() => setMessage(''), 1600)
        } catch {
          document.getElementById('lsync-pair-link')?.select()
          document.execCommand?.('copy')
        }
      }
      return h(
        Card,
        null,
        h('h3', { className: 'lsync-card-title' }, t('pairingTitle')),
        h('div', { className: 'lsync-link' },
          h('input', { id: 'lsync-pair-link', readOnly: true, value: pairing.link ?? '' }),
          h('button', { className: 'lsync-btn', type: 'button', onClick: copy }, message || t('copy')),
        ),
        h('div', { className: 'lsync-code' }, pairing.codeText),
        expired
          ? h('div', { className: 'lsync-error' }, t('expired'))
          : pairing.used
            ? h('div', { className: 'lsync-error' }, t('used'))
            : h('div', { className: 'lsync-meta' },
                `${t('expires')} ${formatMinute(pairing.expiresAt)} · ${t('left')} ${formatRemaining(remaining)} · ${t('paired').replace('{n}', String(pairing.pairedCount ?? 0))}`),
        pairing.lastError ? h('div', { className: 'lsync-error' }, pairing.lastError) : null,
        h('div', { className: 'lsync-meta' }, t('pairingHint')),
      )
    }

    function WebPanel({ t, status }) {
      const [mode, setMode] = useState('')
      const [draft, setDraft] = useState({})
      const [pairing, setPairing] = useState(null)
      const [message, setMessage] = useState('')
      const profiles = status.profiles ?? {}
      const devices = status.devices ?? []

      useEffect(() => {
        if (!pairing || pairing.used) return undefined
        const timer = setInterval(async () => {
          try {
            const payload = await request(`/api/pairing/${encodeURIComponent(pairing.code)}`)
            setPairing((current) => ({ ...current, ...payload.pairing }))
          } catch {
            /* 网络抖动忽略 */
          }
        }, 5000)
        return () => clearInterval(timer)
      }, [pairing?.code, pairing?.used])

      const selectMode = (next) => {
        setMode(next)
        setDraft({ ...(profiles[next] ?? {}) })
        setPairing(null)
        setMessage('')
      }

      const generate = async () => {
        if (!mode) return
        try {
          const payload = await request('/api/pairing', {
            method: 'POST',
            body: JSON.stringify({ mode, profile: draft }),
          })
          setPairing(payload.pairing)
          setMessage('')
        } catch (error) {
          setMessage(error.message)
        }
      }

      const saveParams = async () => {
        if (!mode) return
        try {
          await request(`/api/profiles/${mode}`, { method: 'PUT', body: JSON.stringify(draft) })
          setMessage(t('saved'))
        } catch (error) {
          setMessage(error.message)
        }
      }

      return h(
        'div',
        { className: 'lsync-root' },
        h('div', { className: 'lsync-head' },
          h('h2', { className: 'lsync-title' }, `${t('title')} · ${t('webSide')}`),
          h('span', { className: 'lsync-pill' }, status.mountPath),
        ),
        h('p', { className: 'lsync-sub' }, t('webLead')),
        h(Card, null,
          h('h3', { className: 'lsync-card-title' }, t('mode')),
          h('p', { className: 'lsync-hint' }, t('modeHint')),
          h(ModePicker, { t, mode, onSelect: selectMode }),
          mode
            ? h('div', { className: 'lsync-grid' },
                (MODE_FIELDS[mode] ?? []).map((field) =>
                  h(Field, {
                    key: field.key,
                    label: t(field.labelKey),
                    placeholder: field.placeholder,
                    type: field.type ?? 'text',
                    value: draft[field.key] ?? '',
                    onChange: (event) => setDraft((current) => ({ ...current, [field.key]: event.target.value })),
                  }),
                ),
              )
            : null,
          h('div', { className: 'lsync-row' },
            h('button', { className: 'lsync-btn primary', type: 'button', disabled: !mode, onClick: generate }, t('generate')),
            h('button', { className: 'lsync-btn', type: 'button', disabled: !mode, onClick: saveParams }, t('saveParams')),
            message ? h('span', { className: 'lsync-hint' }, message) : null,
          ),
        ),
        pairing ? h(PairingCard, { t, pairing }) : null,
        h(Card, null,
          h('div', { className: 'lsync-row' },
            h('h3', { className: 'lsync-card-title' }, t('devices')),
            h('span', { className: 'lsync-pill' }, t('deviceCount').replace('{n}', String(devices.length))),
          ),
          h(DeviceTable, { t, devices }),
        ),
      )
    }

    function DesktopPanel({ t, status }) {
      const agent = status.agent ?? {}
      const peers = agent.peers ?? []
      const [name, setName] = useState(agent.deviceName ?? '')
      const [link, setLink] = useState('')
      const [busy, setBusy] = useState(false)
      const [hint, setHint] = useState('')

      useEffect(() => {
        if (!name && agent.deviceName) setName(agent.deviceName)
      }, [agent.deviceName])

      const connect = async () => {
        if (!name.trim()) {
          setHint(t('nameRequired'))
          return
        }
        if (!link.trim()) {
          setHint(t('linkRequired'))
          return
        }
        setBusy(true)
        setHint(t('connecting'))
        try {
          await request('/api/plugin/connect', {
            method: 'POST',
            body: JSON.stringify({ deviceName: name.trim(), link: link.trim() }),
          })
          setHint('')
          setLink('')
        } catch (error) {
          setHint(error.message)
        } finally {
          setBusy(false)
        }
      }

      const act = async (route, peerId) => {
        try {
          await request(route, { method: 'POST', body: JSON.stringify({ peerId }) })
        } catch (error) {
          setHint(error.message)
        }
      }

      const pillClass =
        agent.status === '已连接' ? 'lsync-pill connected'
          : agent.status === '已配置' ? 'lsync-pill configured'
            : agent.status === '错误' ? 'lsync-pill error'
              : 'lsync-pill'
      const logs = (agent.logs ?? [])
        .map((entry) => `[${new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false })}] ${entry.text}`)
        .join('\n')

      return h(
        'div',
        { className: 'lsync-root' },
        h('div', { className: 'lsync-head' },
          h('h2', { className: 'lsync-title' }, `${t('title')} · ${t('desktopSide')}`),
          h('span', { className: pillClass }, agent.statusLabel || t('idle')),
        ),
        h('p', { className: 'lsync-sub' }, t('desktopLead')),
        status.role === 'web' ? h('div', { className: 'lsync-warn' }, t('rewriteWarning')) : null,
        h(Card, null,
          h('div', { className: 'lsync-grid' },
            h(Field, {
              label: `${t('deviceName')}（${t('deviceNameHint')}）`,
              value: name,
              maxLength: 40,
              placeholder: 'Studio PC',
              onChange: (event) => setName(event.target.value),
            }),
            h(Field, {
              label: t('pairingLink'),
              value: link,
              placeholder: t('pairingLinkPlaceholder'),
              onChange: (event) => setLink(event.target.value),
            }),
          ),
          h('div', { className: 'lsync-row' },
            h('button', { className: 'lsync-btn primary', type: 'button', disabled: busy, onClick: connect }, busy ? t('connecting') : t('connect')),
            hint ? h('span', { className: 'lsync-hint' }, hint) : null,
          ),
        ),
        h(Card, null,
          h('div', { className: 'lsync-row' },
            h('h3', { className: 'lsync-card-title' }, t('peers')),
            h('span', { className: 'lsync-pill' }, t('peerCount').replace('{n}', String(peers.length))),
          ),
          peers.length
            ? h('div', { className: 'lsync-table-wrap' },
                h('table', { className: 'lsync-table' },
                  h('thead', null, h('tr', null,
                    h('th', null, t('peerLabel')),
                    h('th', null, t('colMode')),
                    h('th', null, t('colLatency')),
                    h('th', null, t('colStatus')),
                    h('th', null, ''),
                  )),
                  h('tbody', null, peers.map((peer) =>
                    h('tr', { key: peer.id },
                      h('td', { className: 'lsync-mono' }, peer.label || peer.baseUrl),
                      h('td', null, peer.mode === 'ssh' ? t('modeSsh') : peer.mode === 'lan' ? t('modeLan') : t('modePublic')),
                      h('td', { className: 'lsync-mono' }, peer.latencyMs == null ? '—' : `${peer.latencyMs} ms`),
                      h('td', null,
                        h('span', { className: `lsync-dot ${peer.status === 'connected' ? 'online' : ''}` }),
                        h('span', { className: peer.status === 'connected' ? 'lsync-status-online' : 'lsync-status-offline' }, peer.statusLabel),
                      ),
                      h('td', null,
                        h('div', { className: 'lsync-row' },
                          peer.status !== 'connected'
                            ? h('button', { className: 'lsync-btn', type: 'button', onClick: () => act('/api/plugin/resume', peer.id) }, t('reconnect'))
                            : null,
                          h('button', { className: 'lsync-btn', type: 'button', onClick: () => act('/api/plugin/disconnect', peer.id) }, t('disconnect')),
                        ),
                      ),
                    ),
                  )),
                ),
              )
            : h('div', { className: 'lsync-hint' }, t('noPeers')),
          agent.lastError ? h('div', { className: 'lsync-error' }, agent.lastError) : null,
        ),
        h(Card, null,
          h('dl', { className: 'lsync-facts' },
            h('div', null, h('dt', null, t('deviceName')), h('dd', null, agent.deviceName || '—')),
            h('div', null, h('dt', null, t('syncRoot')), h('dd', { className: 'lsync-mono' }, agent.syncRoot || '—')),
            h('div', null, h('dt', null, t('lingshuRoot')), h('dd', { className: 'lsync-mono' }, agent.lingshu?.configuredRoot || '（未配置）')),
          ),
        ),
        h(Card, null,
          h('h3', { className: 'lsync-card-title' }, t('logs')),
          h('pre', { className: 'lsync-logs' }, logs || t('noLogs')),
        ),
      )
    }

    function Section({ t }) {
      const [status, setStatus] = useState(null)
      const [error, setError] = useState('')
      const [tab, setTab] = useState(null)

      useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const response = await fetch(`${MOUNT}/api/plugin/status`)
            const payload = await response.json()
            if (!alive) return
            if (payload.ok) {
              setStatus(payload)
              setError('')
            } else {
              setError(payload.error || '加载失败')
            }
          } catch (loadError) {
            if (alive) setError(loadError.message)
          }
        }
        load()
        const timer = setInterval(load, 2000)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [])

      if (error) {
        return h('div', { className: 'lsync-root' }, h('style', null, STYLES), h('div', { className: 'lsync-error' }, error))
      }
      if (!status) {
        return h('div', { className: 'lsync-root' }, h('style', null, STYLES), h('div', { className: 'lsync-meta' }, t('loading')))
      }
      const activeTab = tab ?? (status.role === 'desktop' ? 'use' : 'create')
      return h(
        'div',
        null,
        h('style', null, STYLES),
        h('div', { className: 'lsync-root' },
          h('div', { className: 'lsync-tabs', role: 'tablist' },
            h('button', {
              type: 'button', role: 'tab', 'aria-selected': String(activeTab === 'create'),
              className: `lsync-tab${activeTab === 'create' ? ' active' : ''}`,
              onClick: () => setTab('create'),
            }, t('tabCreate')),
            h('button', {
              type: 'button', role: 'tab', 'aria-selected': String(activeTab === 'use'),
              className: `lsync-tab${activeTab === 'use' ? ' active' : ''}`,
              onClick: () => setTab('use'),
            }, t('tabUse')),
          ),
          h('p', { className: 'lsync-hint' }, t('topologyHint')),
          activeTab === 'create' ? h(WebPanel, { t, status }) : h(DesktopPanel, { t, status }),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'lingshu-sync: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'lingshu-sync',
              order: 40,
              label: () => t('title'),
              locale: NS,
              inject: () => ({ t }),
            },
            Section,
          ),
        )
      },
    }
  },
})
