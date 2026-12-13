/**
 * 灵枢同步 · DSH 插件（Client 半）
 *
 * 设置页「灵枢同步」：
 *   作为核心   选择模式 → 参数 → 生成一次性配对链接 → 管理已接入设备（可删除）
 *   接入设备   粘贴链接 → 连接 → 管理已接入的对端（重连 / 断开）
 *
 * 两种能力在每个实例上同时可用，因此可组成中心化或去中心化拓扑。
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
      topologyHint: '任意设备都可作为核心或接入端：一台核心 + 多台设备即中心化，设备两两互连即去中心化。',
      tabCreate: '作为核心',
      tabUse: '接入设备',
      createLead: '生成一次性配对链接，等待其他设备接入。',
      joinLead: '粘贴核心端的配对链接，自动检测、安装并配置灵枢。',
      modeTitle: '连接模式',
      modeHint: '选择模式并填写参数，再生成配对链接。',
      modeSsh: 'SSH',
      modeLan: '局域网 (LAN)',
      modePublic: '公网 (Public Internet)',
      modeSshHint: '经 SSH 隧道接入，适合跨网段与公网。',
      modeLanHint: '局域网直连，延迟最低。',
      modePublicHint: '经公网 HTTPS 地址接入。',
      fieldHost: 'SSH 主机',
      fieldSshPort: 'SSH 端口',
      fieldUser: 'SSH 用户',
      fieldRemotePort: '同步服务端口',
      fieldRemotePath: '记忆目录（仅记录）',
      fieldLanUrl: '局域网地址',
      fieldPublicUrl: '公网地址',
      paramsTitle: '连接参数',
      generate: '生成配对链接',
      regenerate: '重新生成',
      saveParams: '保存参数',
      saved: '参数已保存',
      pairingTitle: '一次性配对链接',
      pairingHint: '在另一台设备的「接入设备」页粘贴；配对成功后立即失效。',
      copy: '复制',
      copied: '已复制',
      expires: '有效期至',
      left: '剩余',
      paired: '已配对 {n} 台',
      expired: '配对链接已过期，请重新生成',
      used: '配对链接已被使用，请重新生成',
      devices: '已接入设备',
      deviceCount: '{n} 台',
      noDevices: '还没有设备接入',
      noDevicesHint: '生成一次性配对链接，在另一台设备的「接入设备」页粘贴。',
      colName: '设备名称',
      colType: '设备类型',
      colOnline: '上线时间',
      colMode: '连接模式',
      colStatus: '连接状态',
      colLatency: '延迟',
      colActions: '操作',
      online: '在线',
      offline: '离线',
      remove: '删除',
      confirmRemove: '确认删除',
      cancel: '取消',
      removed: '已删除',
      deviceName: '设备名称',
      deviceNameHint: '必填，需唯一',
      pairingLink: '配对链接 / 配对码',
      pairingLinkPlaceholder: 'lingshu-sync://pair?code=…',
      connect: '连接',
      connecting: '正在连接…',
      disconnect: '断开',
      confirmDisconnect: '确认断开',
      reconnect: '重连',
      peers: '已接入的对端',
      peerCount: '{n} 个对端',
      peerLabel: '对端',
      noPeers: '尚未接入任何对端',
      noPeersHint: '在核心端生成配对链接，然后粘贴到这里。',
      statusTitle: '运行状态',
      latency: '延迟',
      syncRoot: '同步目录',
      lingshuRoot: '灵枢记忆根',
      logsToggle: '运行日志',
      noLogs: '暂无日志。',
      idle: '未连接',
      configured: '已配置',
      connected: '已连接',
      errorStatus: '错误',
      nameRequired: '请先为设备设定名称',
      linkRequired: '请粘贴核心端生成的配对链接',
      rewriteWarning: '在本机接入会改写灵枢记忆根（写前自动备份）。',
      statusLabel: '状态',
      notConfigured: '（未配置）',
    }

    const en = {
      title: 'Lingshu sync',
      loading: 'Loading…',
      topologyHint: 'Any device can be a core or a joiner: one core with many devices is centralized; devices joining each other form a decentralized mesh.',
      tabCreate: 'As core',
      tabUse: 'Join device',
      createLead: 'Create a one-time pairing link and wait for other devices to join.',
      joinLead: 'Paste the pairing link from the core device; Lingshu is detected, installed, and configured automatically.',
      modeTitle: 'Connection mode',
      modeHint: 'Pick a mode, fill its parameters, then create the pairing link.',
      modeSsh: 'SSH',
      modeLan: 'LAN',
      modePublic: 'Public Internet',
      modeSshHint: 'Through an SSH tunnel; works across networks.',
      modeLanHint: 'Direct on the local network; lowest latency.',
      modePublicHint: 'Through a public HTTPS address.',
      fieldHost: 'SSH host',
      fieldSshPort: 'SSH port',
      fieldUser: 'SSH user',
      fieldRemotePort: 'Sync service port',
      fieldRemotePath: 'Memory directory (informational)',
      fieldLanUrl: 'LAN address',
      fieldPublicUrl: 'Public address',
      paramsTitle: 'Parameters',
      generate: 'Create pairing link',
      regenerate: 'Regenerate',
      saveParams: 'Save parameters',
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
      devices: 'Joined devices',
      deviceCount: '{n}',
      noDevices: 'No devices yet',
      noDevicesHint: 'Create a one-time pairing link and paste it on another device’s Join tab.',
      colName: 'Device',
      colType: 'Type',
      colOnline: 'Online since',
      colMode: 'Mode',
      colStatus: 'Status',
      colLatency: 'Latency',
      colActions: '',
      online: 'Online',
      offline: 'Offline',
      remove: 'Remove',
      confirmRemove: 'Confirm removal',
      cancel: 'Cancel',
      removed: 'Removed',
      deviceName: 'Device name',
      deviceNameHint: 'required, unique',
      pairingLink: 'Pairing link / code',
      pairingLinkPlaceholder: 'lingshu-sync://pair?code=…',
      connect: 'Connect',
      connecting: 'Connecting…',
      disconnect: 'Disconnect',
      confirmDisconnect: 'Confirm disconnect',
      reconnect: 'Reconnect',
      peers: 'Joined peers',
      peerCount: '{n}',
      peerLabel: 'Peer',
      noPeers: 'No peers joined yet',
      noPeersHint: 'Create a pairing link on a core device, then paste it here.',
      statusTitle: 'Runtime status',
      latency: 'Latency',
      syncRoot: 'Sync directory',
      lingshuRoot: 'Lingshu memory root',
      logsToggle: 'Runtime logs',
      noLogs: 'No logs yet.',
      idle: 'Not connected',
      configured: 'Configured',
      connected: 'Connected',
      errorStatus: 'Error',
      nameRequired: 'Set a device name first',
      linkRequired: 'Paste the pairing link from the core device',
      rewriteWarning: 'Joining rewrites this machine’s Lingshu memory root (backed up first).',
      statusLabel: 'Status',
      notConfigured: 'Not configured',
    }

    const STYLES = `
      .lsync-root { display: grid; gap: 18px; color: var(--dsw-alias-label-primary); max-width: 960px; padding-bottom: 24px; }
      .lsync-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .lsync-title { font-size: 17px; font-weight: 650; margin: 0 0 4px; }
      .lsync-sub { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0; max-width: 620px; }
      .lsync-badges { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-pill { font-size: 12px; padding: 3px 10px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .lsync-pill.connected { color: var(--dsw-alias-state-success-primary); }
      .lsync-pill.configured { color: var(--dsw-alias-state-warn-primary); }
      .lsync-pill.error { color: var(--dsw-alias-state-error-primary); }

      .lsync-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .lsync-tab { font: inherit; font-size: 13.5px; padding: 9px 14px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
      .lsync-tab:hover { color: var(--dsw-alias-label-primary); }
      .lsync-tab.active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); font-weight: 600; }

      .lsync-panel { display: grid; gap: 16px; }
      .lsync-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 16px; background: var(--dsw-alias-bg-layer-1); display: grid; gap: 12px; }
      .lsync-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .lsync-card-title { font-size: 14px; font-weight: 600; margin: 0; display: flex; align-items: center; gap: 8px; }
      .lsync-step { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; font-size: 11px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
      .lsync-hint { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0; }
      .lsync-warn { color: var(--dsw-alias-state-warn-primary); font-size: 12.5px; }
      .lsync-error { color: var(--dsw-alias-state-error-primary); font-size: 12.5px; white-space: pre-wrap; }

      .lsync-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .lsync-mode { display: flex; align-items: flex-start; gap: 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 11px 12px; cursor: pointer; transition: border-color .15s, background .15s; }
      .lsync-mode:hover { background: var(--dsw-alias-bg-layer-2); }
      .lsync-mode[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
      .lsync-mode input { margin-top: 3px; accent-color: var(--dsw-alias-brand-primary); }
      .lsync-mode strong { display: block; font-size: 13.5px; }
      .lsync-mode small { color: var(--dsw-alias-label-secondary); font-size: 12px; }

      .lsync-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .lsync-field { display: grid; gap: 4px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
      .lsync-field input { font: inherit; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; outline: none; }
      .lsync-field input:focus { border-color: var(--dsw-alias-brand-primary); }

      .lsync-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .lsync-actions { display: flex; gap: 6px; flex-wrap: wrap; }
      .lsync-btn { font: inherit; font-size: 12.5px; border-radius: 8px; padding: 7px 12px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); white-space: nowrap; }
      .lsync-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .lsync-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .lsync-btn.primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600; }
      .lsync-btn.subtle { color: var(--dsw-alias-label-secondary); }
      .lsync-btn.danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .lsync-btn.danger-text { color: var(--dsw-alias-state-error-primary); }

      .lsync-link { display: flex; gap: 8px; align-items: center; }
      .lsync-link input { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; }
      .lsync-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 18px; letter-spacing: 2px; color: var(--dsw-alias-brand-primary); }
      .lsync-meta { color: var(--dsw-alias-label-secondary); font-size: 12.5px; }

      .lsync-table-wrap { overflow-x: auto; }
      .lsync-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .lsync-table th { text-align: left; font-weight: 500; color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
      .lsync-table td { padding: 10px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: middle; white-space: nowrap; }
      .lsync-table tr:last-child td { border-bottom: none; }
      .lsync-cell-main { font-weight: 550; }
      .lsync-cell-sub { color: var(--dsw-alias-label-secondary); font-size: 11.5px; margin-top: 2px; }
      .lsync-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }

      .lsync-peers { display: grid; gap: 8px; }
      .lsync-peer { display: flex; align-items: center; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 10px 12px; flex-wrap: wrap; }
      .lsync-peer-main { flex: 1; min-width: 160px; }
      .lsync-peer-name { font-size: 13px; font-weight: 550; word-break: break-all; }
      .lsync-peer-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 2px; }

      .lsync-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; background: var(--dsw-alias-state-idle-primary); flex: none; }
      .lsync-dot.online { background: var(--dsw-alias-state-success-primary); }
      .lsync-status-online { color: var(--dsw-alias-state-success-primary); }
      .lsync-status-offline { color: var(--dsw-alias-label-secondary); }

      .lsync-empty { text-align: center; padding: 24px 12px; color: var(--dsw-alias-label-secondary); display: grid; gap: 4px; }
      .lsync-empty strong { color: var(--dsw-alias-label-primary); font-weight: 550; font-size: 13px; }
      .lsync-empty span { font-size: 12.5px; }

      .lsync-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px 18px; margin: 0; }
      .lsync-facts div { display: grid; gap: 2px; }
      .lsync-facts dt { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .lsync-facts dd { margin: 0; font-size: 13px; word-break: break-all; }

      .lsync-details { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }
      .lsync-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-logs { margin: 10px 0 0; padding: 10px 12px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; max-height: 220px; overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; color: var(--dsw-alias-label-secondary); }

      @media (max-width: 640px) {
        .lsync-header { flex-direction: column; }
        .lsync-peer { align-items: flex-start; }
      }
    `

    const MODE_FIELDS = {
      ssh: [
        { key: 'host', labelKey: 'fieldHost', placeholder: '192.168.1.10 / example.com' },
        { key: 'port', labelKey: 'fieldSshPort', placeholder: '22', type: 'number' },
        { key: 'user', labelKey: 'fieldUser', placeholder: 'user' },
        { key: 'remotePort', labelKey: 'fieldRemotePort', placeholder: '3080', type: 'number' },
        { key: 'remotePath', labelKey: 'fieldRemotePath', placeholder: '~/.dsh/.dsh-memory/data/mdcg' },
      ],
      lan: [{ key: 'baseUrl', labelKey: 'fieldLanUrl', placeholder: 'http://192.168.1.10:3080' }],
      public: [{ key: 'baseUrl', labelKey: 'fieldPublicUrl', placeholder: 'https://example.com' }],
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

    function modeLabel(t, mode) {
      if (mode === 'ssh') return t('modeSsh')
      if (mode === 'lan') return t('modeLan')
      if (mode === 'public') return t('modePublic')
      return '—'
    }

    function statusPillClass(status) {
      if (status === '已连接') return 'lsync-pill connected'
      if (status === '已配置') return 'lsync-pill configured'
      if (status === '错误') return 'lsync-pill error'
      return 'lsync-pill'
    }

    function Field({ label, ...props }) {
      return h('label', { className: 'lsync-field' }, h('span', null, label), h('input', props))
    }

    function ModePicker({ t, mode, onSelect }) {
      const items = [
        { id: 'ssh', label: t('modeSsh'), hint: t('modeSshHint') },
        { id: 'lan', label: t('modeLan'), hint: t('modeLanHint') },
        { id: 'public', label: t('modePublic'), hint: t('modePublicHint') },
      ]
      return h(
        'div',
        { className: 'lsync-modes', role: 'radiogroup', 'aria-label': t('modeTitle') },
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

    function EmptyState({ title, hint }) {
      return h('div', { className: 'lsync-empty' }, h('strong', null, title), hint ? h('span', null, hint) : null)
    }

    /** 两段式危险操作：先点一次进入确认，4 秒后自动取消。 */
    function ConfirmButton({ t, label, confirmLabel, className = 'lsync-btn', onConfirm, disabled }) {
      const [confirming, setConfirming] = useState(false)
      useEffect(() => {
        if (!confirming) return undefined
        const timer = setTimeout(() => setConfirming(false), 4000)
        return () => clearTimeout(timer)
      }, [confirming])
      if (!confirming) {
        return h(
          'button',
          { type: 'button', className, disabled, onClick: () => setConfirming(true) },
          label,
        )
      }
      return h(
        'span',
        { className: 'lsync-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'lsync-btn danger',
            onClick: async () => {
              setConfirming(false)
              await onConfirm()
            },
          },
          confirmLabel,
        ),
        h('button', { type: 'button', className: 'lsync-btn', onClick: () => setConfirming(false) }, t('cancel')),
      )
    }

    function LogsDetails({ t, logs }) {
      const text = (logs ?? [])
        .map((entry) => `[${new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false })}] ${entry.text}`)
        .join('\n')
      return h(
        'details',
        { className: 'lsync-details' },
        h('summary', null, t('logsToggle')),
        h('pre', { className: 'lsync-logs' }, text || t('noLogs')),
      )
    }

    function DeviceTable({ t, devices, onRemove }) {
      if (!devices.length) {
        return h(EmptyState, { title: t('noDevices'), hint: t('noDevicesHint') })
      }
      return h(
        'div',
        { className: 'lsync-table-wrap' },
        h(
          'table',
          { className: 'lsync-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              ['colName', 'colMode', 'colOnline', 'colStatus', 'colLatency', 'colActions'].map((key) =>
                h('th', { key }, t(key)),
              ),
            ),
          ),
          h(
            'tbody',
            null,
            devices.map((device) =>
              h(
                'tr',
                { key: device.id },
                h(
                  'td',
                  null,
                  h('div', { className: 'lsync-cell-main' }, device.name),
                  h('div', { className: 'lsync-cell-sub' }, device.type),
                ),
                h('td', null, modeLabel(t, device.mode)),
                h('td', { className: 'lsync-mono' }, device.connectedAtText),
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
                h(
                  'td',
                  null,
                  h(ConfirmButton, {
                    t,
                    label: t('remove'),
                    confirmLabel: t('confirmRemove'),
                    className: 'lsync-btn subtle',
                    onConfirm: () => onRemove(device.id),
                  }),
                ),
              ),
            ),
          ),
        ),
      )
    }

    function PeerList({ t, peers, onResume, onDisconnect }) {
      if (!peers.length) {
        return h(EmptyState, { title: t('noPeers'), hint: t('noPeersHint') })
      }
      return h(
        'div',
        { className: 'lsync-peers' },
        peers.map((peer) =>
          h(
            'div',
            { className: 'lsync-peer', key: peer.id },
            h('span', { className: `lsync-dot ${peer.status === 'connected' ? 'online' : ''}` }),
            h(
              'div',
              { className: 'lsync-peer-main' },
              h('div', { className: 'lsync-peer-name' }, peer.label || peer.baseUrl),
              h(
                'div',
                { className: 'lsync-peer-meta' },
                `${modeLabel(t, peer.mode)} · ${peer.latencyMs == null ? '—' : `${peer.latencyMs} ms`} · ${peer.statusLabel}`,
              ),
            ),
            h(
              'div',
              { className: 'lsync-actions' },
              peer.status !== 'connected'
                ? h('button', { type: 'button', className: 'lsync-btn subtle', onClick: () => onResume(peer.id) }, t('reconnect'))
                : null,
              h(ConfirmButton, {
                t,
                label: t('disconnect'),
                confirmLabel: t('confirmDisconnect'),
                className: 'lsync-btn subtle danger-text',
                onConfirm: () => onDisconnect(peer.id),
              }),
            ),
          ),
        ),
      )
    }

    function WebPanel({ t, status }) {
      const [mode, setMode] = useState('')
      const [draft, setDraft] = useState({})
      const [pairing, setPairing] = useState(null)
      const [message, setMessage] = useState('')
      const [busy, setBusy] = useState(false)
      const [copied, setCopied] = useState(false)
      const [tick, setTick] = useState(0)
      const profiles = status.profiles ?? {}
      const devices = status.devices ?? []

      useEffect(() => {
        const timer = setInterval(() => setTick((value) => value + 1), 1000)
        return () => clearInterval(timer)
      }, [])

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
        setBusy(true)
        try {
          const payload = await request('/api/pairing', {
            method: 'POST',
            body: JSON.stringify({ mode, profile: draft }),
          })
          setPairing(payload.pairing)
          setMessage('')
        } catch (error) {
          setMessage(error.message)
        } finally {
          setBusy(false)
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

      const copy = async () => {
        try {
          await navigator.clipboard.writeText(pairing.link)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        } catch {
          document.getElementById('lsync-pair-link')?.select()
          document.execCommand?.('copy')
        }
      }

      const removeDevice = async (deviceId) => {
        try {
          await request(`/api/plugin/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
          setMessage(t('removed'))
        } catch (error) {
          setMessage(error.message)
        }
      }

      const remaining = pairing ? pairing.expiresAt - Date.now() : 0
      const expired = pairing ? pairing.expired || remaining <= 0 : false
      void tick

      return h(
        'div',
        { className: 'lsync-panel' },
        h('p', { className: 'lsync-hint' }, t('createLead')),
        h(
          'div',
          { className: 'lsync-card' },
          h('div', { className: 'lsync-card-head' },
            h('h3', { className: 'lsync-card-title' }, h('span', { className: 'lsync-step' }, '1'), t('modeTitle')),
            h('span', { className: 'lsync-hint' }, t('modeHint')),
          ),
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
            h('button', { className: 'lsync-btn primary', type: 'button', onClick: generate, disabled: !mode || busy }, busy ? t('loading') : t('generate')),
            h('button', { className: 'lsync-btn', type: 'button', onClick: saveParams, disabled: !mode }, t('saveParams')),
            message ? h('span', { className: 'lsync-hint' }, message) : null,
          ),
        ),
        pairing
          ? h(
              'div',
              { className: 'lsync-card' },
              h('div', { className: 'lsync-card-head' },
                h('h3', { className: 'lsync-card-title' }, h('span', { className: 'lsync-step' }, '2'), t('pairingTitle')),
                h('span', { className: 'lsync-code' }, pairing.codeText),
              ),
              h('div', { className: 'lsync-link' },
                h('input', { id: 'lsync-pair-link', readOnly: true, value: pairing.link ?? '' }),
                h('button', { className: 'lsync-btn', type: 'button', onClick: copy }, copied ? t('copied') : t('copy')),
                h('button', { className: 'lsync-btn subtle', type: 'button', onClick: generate }, t('regenerate')),
              ),
              expired
                ? h('div', { className: 'lsync-error' }, t('expired'))
                : pairing.used
                  ? h('div', { className: 'lsync-error' }, t('used'))
                  : h('div', { className: 'lsync-meta' },
                      `${t('expires')} ${formatMinute(pairing.expiresAt)} · ${t('left')} ${formatRemaining(remaining)} · ${t('paired').replace('{n}', String(pairing.pairedCount ?? 0))}`),
              pairing.lastError ? h('div', { className: 'lsync-error' }, pairing.lastError) : null,
              h('div', { className: 'lsync-hint' }, t('pairingHint')),
            )
          : null,
        h(
          'div',
          { className: 'lsync-card' },
          h('div', { className: 'lsync-card-head' },
            h('h3', { className: 'lsync-card-title' }, t('devices')),
            h('span', { className: 'lsync-pill' }, t('deviceCount').replace('{n}', String(devices.length))),
          ),
          h(DeviceTable, { t, devices, onRemove: removeDevice }),
        ),
      )
    }

    function DesktopPanel({ t, status }) {
      const agent = status.agent ?? {}
      const peers = agent.peers ?? []
      const [name, setName] = useState(agent.deviceName ?? '')
      const [link, setLink] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const [messageIsError, setMessageIsError] = useState(false)

      useEffect(() => {
        if (!name && agent.deviceName) setName(agent.deviceName)
      }, [agent.deviceName])

      const show = (text, isError = false) => {
        setMessage(text)
        setMessageIsError(isError)
      }

      const connect = async () => {
        if (!name.trim()) {
          show(t('nameRequired'), true)
          return
        }
        if (!link.trim()) {
          show(t('linkRequired'), true)
          return
        }
        setBusy(true)
        show(t('connecting'))
        try {
          await request('/api/plugin/connect', {
            method: 'POST',
            body: JSON.stringify({ deviceName: name.trim(), link: link.trim() }),
          })
          setLink('')
          show('')
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusy(false)
        }
      }

      const act = async (route, peerId) => {
        try {
          await request(route, { method: 'POST', body: JSON.stringify({ peerId }) })
          show('')
        } catch (error) {
          show(error.message, true)
        }
      }

      return h(
        'div',
        { className: 'lsync-panel' },
        h('p', { className: 'lsync-hint' }, t('joinLead')),
        status.role === 'web' ? h('div', { className: 'lsync-warn' }, t('rewriteWarning')) : null,
        h(
          'div',
          { className: 'lsync-card' },
          h('div', { className: 'lsync-card-head' },
            h('h3', { className: 'lsync-card-title' }, h('span', { className: 'lsync-step' }, '1'), t('pairingLink')),
          ),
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
            message ? h('span', { className: messageIsError ? 'lsync-error' : 'lsync-hint' }, message) : null,
          ),
        ),
        h(
          'div',
          { className: 'lsync-card' },
          h('div', { className: 'lsync-card-head' },
            h('h3', { className: 'lsync-card-title' }, t('peers')),
            h('span', { className: 'lsync-pill' }, t('peerCount').replace('{n}', String(peers.length))),
          ),
          h(PeerList, {
            t,
            peers,
            onResume: (peerId) => act('/api/plugin/resume', peerId),
            onDisconnect: (peerId) => act('/api/plugin/disconnect', peerId),
          }),
        ),
        h(
          'div',
          { className: 'lsync-card' },
          h('div', { className: 'lsync-card-head' }, h('h3', { className: 'lsync-card-title' }, t('statusTitle'))),
          h(
            'dl',
            { className: 'lsync-facts' },
            h('div', null, h('dt', null, t('deviceName')), h('dd', null, agent.deviceName || '—')),
            h('div', null, h('dt', null, t('latency')), h('dd', null, agent.latencyMs == null ? '—' : `${agent.latencyMs} ms`)),
            h('div', null, h('dt', null, t('syncRoot')), h('dd', { className: 'lsync-mono' }, agent.syncRoot || '—')),
            h('div', null, h('dt', null, t('lingshuRoot')), h('dd', { className: 'lsync-mono' }, agent.lingshu?.configuredRoot || t('notConfigured'))),
          ),
          agent.lastError ? h('div', { className: 'lsync-error' }, agent.lastError) : null,
          h(LogsDetails, { t, logs: agent.logs }),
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
      const agent = status.agent ?? {}
      const devices = status.devices ?? []
      return h(
        'div',
        null,
        h('style', null, STYLES),
        h(
          'div',
          { className: 'lsync-root' },
          h(
            'header',
            { className: 'lsync-header' },
            h(
              'div',
              null,
              h('h2', { className: 'lsync-title' }, t('title')),
              h('p', { className: 'lsync-sub' }, t('topologyHint')),
            ),
            h(
              'div',
              { className: 'lsync-badges' },
              h('span', { className: statusPillClass(agent.status) }, `${t('statusLabel')}：${agent.statusLabel || t('idle')}`),
              h('span', { className: 'lsync-pill' }, t('deviceCount').replace('{n}', String(devices.length))),
              h('span', { className: 'lsync-pill' }, t('peerCount').replace('{n}', String(agent.peerCount ?? 0))),
            ),
          ),
          h(
            'nav',
            { className: 'lsync-tabs', role: 'tablist' },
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
