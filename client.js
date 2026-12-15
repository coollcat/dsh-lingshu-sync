/**
 * dsh同步 · DSH 插件（Client 半）
 *
 * 插件页「dsh同步」标签：
 *   最上方     确认要同步的插件（只列第三方插件）
 *   创建连接   选择模式 → 参数 → 生成一次性配对链接 → 管理已接入设备（可删除）
 *   输入连接   粘贴链接 → 连接 → 管理已接入的对端（重连 / 断开）
 *
 * 两种能力在每个实例上同时可用，因此可组成中心化或去中心化拓扑。
 */
window.__ModuleLoader__.load({
  id: 'dsh-lingshu-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const NS = 'lingshuSync'
    const MOUNT = '/lingshu-sync'

    const zh = {
      title: 'dsh同步',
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
      close: '关闭',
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
      rewriteWarning: '接入时会检测/安装灵枢，并可能改写本机灵枢记忆根（写前自动备份并合并旧记忆）。',
      connectLingshu: '连接时检测并配置灵枢',
      connectLingshuHint: '关闭后仅建立通道并同步文件与插件，不安装灵枢、不改写记忆根。',
      coreAddress: '核心地址',
      coreAddressHint: '仅粘贴配对码时必填（如 http://192.168.1.10:3080）；粘贴完整配对链接可留空。',
      coreAddressRequired: '只粘贴配对码时，请填写核心地址；或粘贴完整配对链接。',
      linkInvalid: '配对链接格式不正确，应以 lingshu-sync:// 开头。',
      connectedWithoutLingshu: '已连接；本次未检测/配置灵枢，可稍后重新连接并启用。',
      reconnected: '已重新连接',
      disconnected: '已断开',
      restartNeeded: '需要重启 DSH 才能加载灵枢；重启后再回来完成连接。',
      onboardInstalledRestart: '灵枢已安装，需要重启 DSH 后加载',
      authExpired: '设备凭证已失效，请删除后重新配对',
      statusRefreshFailed: '状态刷新失败：{error}',
      retry: '重试',
      sshHostRequired: '请填写 SSH 主机',
      sshUserRequired: '请填写 SSH 用户',
      sshRemotePortRequired: '请填写同步服务端口',
      portInvalid: '端口必须是 1–65535 的整数',
      statusLabel: '状态',
      notConfigured: '（未配置）',
      reset: '重置',
      confirmReset: '确认重置',
      resetAll: '重置全部',
      resetDone: '已重置，可重新确认',
      onboardTitle: '欢迎使用灵枢同步',
      onboardWelcome: '先完成引导，之后可随时在插件页调整。',
      onboardStepSync: '同步',
      onboardStepLingshu: '灵枢',
      onboardStepConnect: '连接',
      onboardSyncQuestion: '要同步灵枢记忆吗？',
      onboardSyncYes: '同步灵枢记忆',
      onboardSyncYesHint: '在这台设备与其他设备之间同步灵枢记忆；本机没有灵枢时会提示下载安装。',
      onboardSyncNo: '暂不同步',
      onboardSyncNoHint: '只使用插件同步功能，不接入灵枢记忆。',
      onboardSkip: '跳过引导',
      onboardBack: '上一步',
      onboardNext: '下一步',
      onboardFinish: '完成',
      onboardLingshuTitle: '检查灵枢',
      onboardChecking: '正在检查本机灵枢…',
      detectFailed: '检测灵枢失败：{error}',
      onboardInstalled: '已检测到灵枢',
      onboardNotInstalled: '本机未检测到灵枢。同步记忆需要先安装灵枢（dsh-memory）。',
      onboardInstall: '下载并安装灵枢',
      onboardInstalling: '正在安装…',
      onboardInstallFailed: '安装失败，见下方日志',
      onboardInstallLog: '安装日志',
      onboardSkipInstall: '跳过安装，仅连接',
      onboardConnectTitle: '建立连接',
      onboardConnectHint: '选择这台设备作为核心，还是接入其他设备。',
      onboardConnectedHint: '已连接设备，首次记忆同步会在后台开始。',
      onboardNotConnectedHint: '还没有连接设备：可以先创建配对链接，稍后在其他设备上接入。',
      onboardCreate: '作为核心',
      onboardJoin: '接入设备',
      onboardRestart: '重置引导',
      onboardDone: '引导完成',
      sectionConnect: '连接与配对',
      createConnection: '创建连接',
      joinConnection: '输入连接',
      sectionPlugins: '插件同步',
      fieldsCount: '{n} 个同步项',
      packageEnabled: '代码包',
      show: '显示',
      hide: '收起',
      edit: '编辑',
      collapse: '收起',
      restore: '恢复',
      markAllNoSync: '全部设为不同步',
      confirmMarkAllNoSync: '确认全部不同步',
      pendingUpdatesBanner: '收到 {n} 项来自其他设备的更新',
      viewUpdates: '查看',
      nonePending: '没有待确认的插件。',
      noneSync: '还没有插件需要同步。',
      ignoredHint: '这些插件不参与同步。',
      peersReadOnly: '只读展示其他设备已发布的内容；应用请在上方更新提示里确认。',
      sectionStatus: '运行状态',
      sectionSync: '同步',
      syncing: '同步中…',
      syncIdle: '空闲',
      lastSync: '上次同步',
      syncPulled: '拉取',
      syncPushed: '推送',
      syncFailed: '失败',
      pluginSyncHint:
        '逐个确认插件是否参与同步；待确认的插件不会自行猜测。需同步的插件可以配置同步项，密钥类配置永不同步。',
      pluginSyncSummary: '共 {total} 个 · 需同步 {sync} · 不同步 {noSync} · 待确认 {pending}',
      pluginSyncNoService: '运行时插件配置服务不可用：只能查看清单，不能读取或应用配置。',
      pluginSettingsUnavailable: '该插件没有可编辑的运行时配置，字段与保存已禁用。',
      pluginSyncEmpty: '尚未发现可管理的插件。',
      pluginSyncEmptyThirdParty: '没有需要同步的第三方插件。',
      categoryBuiltin: 'DSH 自带',
      categoryNoSync: '不同步',
      categorySync: '需同步',
      categoryPending: '待确认',
      categorySourceDefault: '默认判定',
      categorySourceManual: '手动确认',
      categorySourcePending: '未确认',
      pendingReason: '待确认：{reason}',
      pendingHint: '请确认这个插件是否需要跨设备同步。',
      markSync: '设为需同步',
      markNoSync: '设为不同步',
      saveSyncSettings: '保存同步设置',
      syncSaved: '同步设置已保存',
      syncField: '同步',
      selectAllFields: '全选',
      clearAllFields: '全不选',
      useCurrentValue: '用当前值',
      clearSaved: '清除保存值',
      savedValue: '已保存',
      valueOn: '开启',
      valueOff: '关闭',
      fieldsSelected: '{n}/{total} 项已选',
      builtinGroup: 'DSH 自带插件（仅同步设置）',
      builtinGroupHint:
        '自带插件的代码不会同步；勾选后只把设置项同步到其他设备。默认不同步。',
      syncSettingsOnly: '同步设置',
      experimentalTag: '实验性',
      experimentalHint: '实验性插件默认不同步，也不进入插件选择列表。',
      secretNotSynced: '密钥类配置不同步',
      noSyncFields: '该插件没有可同步的配置项。',
      otherDevices: '其他设备',
      otherDevicesEmpty: '还没有其他设备发布配置。',
      applyFromPeer: '应用',
      applyDone: '已应用：{fields}',
      applyFailed: '应用失败：{error}',
      updateDialogTitle: '收到插件更新',
      updateDialogHint: '对端推送的更新和新插件不会自动应用，需要你确认后才会同步到本机。',
      applyAll: '全部应用',
      applyAllDone: '已应用 {n} 项',
      applyAllFailed: '{n} 项失败',
      later: '稍后',
      pendingAgain: '还有 {n} 项待确认',
      newPlugin: '新插件',
      updateFields: '{n} 个同步项',
      updatePackage: '代码包更新',
      publishedAt: '更新于',
      pluginFields: '同步项',
      valuePlaceholder: '值',
      refresh: '刷新',
      sourceBuiltin: 'DSH 自带',
      sourceLocal: '本地插件',
      sourceGithub: 'GitHub',
      sourceNpm: 'npm',
      sourceRemote: '远端',
      sourceUnknown: '来源未知',
      codeSync: '点对点同步插件代码',
      codeSyncHint: '没有 GitHub 等远端来源的本地插件，可把代码放进记忆同步。',
      includePaths: '包含路径（逗号分隔，留空=全部）',
      excludePaths: '排除路径（逗号分隔）',
      packageEstimate: '{files} 个文件 · {size}',
      savePackageSettings: '保存代码同步设置',
      packagePublished: '已发布插件包',
      installPackage: '安装到本机',
      installDone: '已安装 {files} 个文件，重启 DSH 后生效',
      packageNeedsRestart: '需要重启 DSH 才能加载',
    }

    const en = {
      title: 'dsh sync',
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
      close: 'Close',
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
      rewriteWarning:
        'Joining detects/installs Lingshu and may rewrite this machine’s Lingshu memory root (backed up first, old memory merged).',
      connectLingshu: 'Detect and configure Lingshu when joining',
      connectLingshuHint:
        'When off, only the channel is established and files/plugins are synced; Lingshu is not installed and the memory root is not rewritten.',
      coreAddress: 'Core address',
      coreAddressHint:
        'Required only for a bare pairing code (e.g. http://192.168.1.10:3080); leave empty with a full pairing link.',
      coreAddressRequired: 'A bare pairing code needs the core address too; or paste the full pairing link.',
      linkInvalid: 'Invalid pairing link; it must start with lingshu-sync://.',
      connectedWithoutLingshu:
        'Connected without configuring Lingshu; reconnect later to enable it.',
      reconnected: 'Reconnected',
      disconnected: 'Disconnected',
      restartNeeded: 'Restart DSH to load Lingshu, then come back to finish connecting.',
      onboardInstalledRestart: 'Lingshu installed; restart DSH to load it',
      authExpired: 'This device’s credentials are no longer valid; remove it and pair again.',
      statusRefreshFailed: 'Status refresh failed: {error}',
      retry: 'Retry',
      sshHostRequired: 'Enter the SSH host',
      sshUserRequired: 'Enter the SSH user',
      sshRemotePortRequired: 'Enter the sync service port',
      portInvalid: 'Ports must be integers from 1 to 65535',
      statusLabel: 'Status',
      notConfigured: 'Not configured',
      reset: 'Reset',
      confirmReset: 'Confirm reset',
      resetAll: 'Reset all',
      resetDone: 'Reset; you can confirm again',
      onboardTitle: 'Welcome to Lingshu sync',
      onboardWelcome: 'Finish the setup once; you can change everything later on this page.',
      onboardStepSync: 'Sync',
      onboardStepLingshu: 'Lingshu',
      onboardStepConnect: 'Connect',
      onboardSyncQuestion: 'Sync Lingshu memory?',
      onboardSyncYes: 'Sync Lingshu memory',
      onboardSyncYesHint: 'Keep Lingshu memory in sync between this device and others; install Lingshu here if it is missing.',
      onboardSyncNo: 'Not now',
      onboardSyncNoHint: 'Use plugin sync only, without Lingshu memory.',
      onboardSkip: 'Skip setup',
      onboardBack: 'Back',
      onboardNext: 'Next',
      onboardFinish: 'Finish',
      onboardLingshuTitle: 'Check Lingshu',
      onboardChecking: 'Checking Lingshu on this device…',
      detectFailed: 'Lingshu detection failed: {error}',
      onboardInstalled: 'Lingshu detected',
      onboardNotInstalled: 'Lingshu was not found. Syncing memory requires Lingshu (dsh-memory).',
      onboardInstall: 'Download and install Lingshu',
      onboardInstalling: 'Installing…',
      onboardInstallFailed: 'Installation failed; see the log below',
      onboardInstallLog: 'Installation log',
      onboardSkipInstall: 'Skip installation, just connect',
      onboardConnectTitle: 'Connect',
      onboardConnectHint: 'Choose whether this device is the core or joins another device.',
      onboardConnectedHint: 'Device connected; the first memory sync starts in the background.',
      onboardNotConnectedHint: 'No device connected yet — you can create a pairing link and join from another device later.',
      onboardCreate: 'As core',
      onboardJoin: 'Join device',
      onboardRestart: 'Reset setup',
      onboardDone: 'Setup complete',
      sectionConnect: 'Connection & pairing',
      createConnection: 'Create connection',
      joinConnection: 'Enter connection',
      sectionPlugins: 'Plugin sync',
      fieldsCount: '{n} field(s)',
      packageEnabled: 'Code package',
      show: 'Show',
      hide: 'Hide',
      edit: 'Edit',
      collapse: 'Collapse',
      restore: 'Restore',
      markAllNoSync: 'Mark all as no-sync',
      confirmMarkAllNoSync: 'Confirm all no-sync',
      pendingUpdatesBanner: '{n} update(s) from other devices',
      viewUpdates: 'View',
      nonePending: 'No plugins awaiting confirmation.',
      noneSync: 'No plugins marked for sync yet.',
      ignoredHint: 'These plugins do not sync.',
      peersReadOnly: 'Read-only view of what other devices published; apply updates from the prompt above.',
      sectionStatus: 'Runtime status',
      sectionSync: 'Sync',
      syncing: 'Syncing…',
      syncIdle: 'Idle',
      lastSync: 'Last sync',
      syncPulled: 'pulled',
      syncPushed: 'pushed',
      syncFailed: 'failed',
      pluginSyncHint:
        'Confirm each plugin one by one. Unconfirmed plugins stay pending and are never guessed. Syncable plugins expose their settings; secrets are never synced.',
      pluginSyncSummary: '{total} plugins · {sync} sync · {noSync} no-sync · {pending} pending',
      pluginSyncNoService:
        'Runtime plugin config service is unavailable: inventory is visible, but values cannot be read or applied.',
      pluginSettingsUnavailable: 'This plugin exposes no editable runtime settings; fields and saving are disabled.',
      pluginSyncEmpty: 'No manageable plugins found.',
      pluginSyncEmptyThirdParty: 'No third-party plugins to sync.',
      categoryBuiltin: 'DSH built-in',
      categoryNoSync: 'No sync',
      categorySync: 'Sync',
      categoryPending: 'Pending',
      categorySourceDefault: 'default',
      categorySourceManual: 'manual',
      categorySourcePending: 'unconfirmed',
      pendingReason: 'Pending: {reason}',
      pendingHint: 'Confirm whether this plugin should sync across devices.',
      markSync: 'Mark as sync',
      markNoSync: 'Mark as no-sync',
      saveSyncSettings: 'Save sync settings',
      syncSaved: 'Sync settings saved',
      syncField: 'Sync',
      selectAllFields: 'Select all',
      clearAllFields: 'Clear all',
      useCurrentValue: 'Use current',
      clearSaved: 'Clear saved',
      savedValue: 'Saved',
      valueOn: 'On',
      valueOff: 'Off',
      fieldsSelected: '{n}/{total} selected',
      builtinGroup: 'DSH built-in plugins (settings only)',
      builtinGroupHint:
        'Built-in plugin code is never synced; ticking one syncs only its settings. Off by default.',
      syncSettingsOnly: 'Sync settings',
      experimentalTag: 'Experimental',
      experimentalHint: 'Experimental plugins are not synced and never enter the plugin picker.',
      secretNotSynced: 'Secret values are not synced',
      noSyncFields: 'This plugin has no syncable settings.',
      otherDevices: 'Other devices',
      otherDevicesEmpty: 'No other device has published settings yet.',
      applyFromPeer: 'Apply',
      applyDone: 'Applied: {fields}',
      applyFailed: 'Apply failed: {error}',
      updateDialogTitle: 'Plugin updates received',
      updateDialogHint:
        'Updates and new plugins pushed by other devices are not applied automatically; confirm before they sync to this device.',
      applyAll: 'Apply all',
      applyAllDone: 'Applied {n} item(s)',
      applyAllFailed: '{n} failed',
      later: 'Later',
      pendingAgain: '{n} more pending',
      newPlugin: 'New plugin',
      updateFields: '{n} synced field(s)',
      updatePackage: 'Code package update',
      publishedAt: 'Updated',
      pluginFields: 'Synced fields',
      valuePlaceholder: 'value',
      refresh: 'Refresh',
      sourceBuiltin: 'DSH built-in',
      sourceLocal: 'Local plugin',
      sourceGithub: 'GitHub',
      sourceNpm: 'npm',
      sourceRemote: 'Remote',
      sourceUnknown: 'Unknown source',
      codeSync: 'Peer-to-peer code sync',
      codeSyncHint: 'For local plugins without a GitHub-like source, publish the code through memory sync.',
      includePaths: 'Include paths (comma separated, empty = all)',
      excludePaths: 'Exclude paths (comma separated)',
      packageEstimate: '{files} files · {size}',
      savePackageSettings: 'Save code sync settings',
      packagePublished: 'Published package',
      installPackage: 'Install here',
      installDone: 'Installed {files} files; restart DSH to load',
      packageNeedsRestart: 'Restart DSH to load',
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

      .lsync-section { display: grid; gap: 12px; }
      .lsync-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .lsync-section-title { font-size: 14.5px; font-weight: 650; margin: 0; }
      .lsync-section-note { color: var(--dsw-alias-label-secondary); font-size: 12px; margin: 0; }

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
      .lsync-field input, .lsync-field select { font: inherit; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; outline: none; }
      .lsync-field input:focus, .lsync-field select:focus { border-color: var(--dsw-alias-brand-primary); }
      .lsync-field input:focus-visible, .lsync-field select:focus-visible, .lsync-btn:focus-visible,
      .lsync-category:focus-visible, .lsync-mode input:focus-visible, .lsync-choice:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .lsync-field input[type="checkbox"], .lsync-row input[type="checkbox"] { width: auto; accent-color: var(--dsw-alias-brand-primary); }

      .lsync-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .lsync-actions { display: flex; gap: 6px; flex-wrap: wrap; }
      .lsync-btn { font: inherit; font-size: 12.5px; border-radius: 8px; padding: 7px 12px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); white-space: nowrap; }
      .lsync-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .lsync-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .lsync-btn.primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600; }
      .lsync-btn.subtle { color: var(--dsw-alias-label-secondary); }
      .lsync-btn.danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .lsync-btn.danger-text { color: var(--dsw-alias-state-error-primary); }
      .lsync-connect-switch { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-connect-choice { min-width: 132px; }
      .lsync-connect-options { display: grid; gap: 6px; }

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

      .lsync-badge { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; padding: 2px 9px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .lsync-badge.builtin { color: var(--dsw-alias-label-secondary); }
      .lsync-badge.no-sync { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
      .lsync-badge.sync { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
      .lsync-badge.pending { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }

      .lsync-plugin-list { display: grid; gap: 10px; }
      .lsync-plugin { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px; display: grid; gap: 10px; background: var(--dsw-alias-bg-base); }
      .lsync-plugin-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .lsync-plugin-name { font-size: 13px; font-weight: 600; word-break: break-all; }
      .lsync-plugin-meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; margin-top: 2px; }
      .lsync-plugin-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
      .lsync-sync-item { display: grid; gap: 6px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
      .lsync-sync-enable { font-size: 12.5px; color: var(--dsw-alias-label-primary); cursor: pointer; }
      .lsync-sync-value { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .lsync-sync-value .lsync-field { flex: 1; min-width: 140px; }
      .lsync-category { font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 5px 8px; }
      .lsync-plugin-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-secret { color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
      .lsync-pending { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; color: var(--dsw-alias-state-warn-primary); font-size: 12.5px; }
      .lsync-peer-doc { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; display: grid; gap: 6px; }
      .lsync-peer-doc:first-of-type { border-top: none; padding-top: 0; }
      .lsync-peer-plugin { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; padding: 4px 0; }
      .lsync-peer-plugin span { word-break: break-all; }

      .lsync-modal-backdrop { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 20px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 65%, transparent); backdrop-filter: blur(2px); }
      .lsync-modal { width: min(560px, 100%); max-height: min(80vh, 620px); overflow: auto; display: grid; gap: 12px; padding: 18px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-overlay); }
      .lsync-modal-title { margin: 0; font-size: 15px; font-weight: 650; }
      .lsync-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .lsync-modal-list { display: grid; gap: 8px; }
      .lsync-modal-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 10px 12px; }
      .lsync-modal-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }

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

      .lsync-group { display: grid; gap: 8px; }
      .lsync-group-title { font-size: 13px; font-weight: 650; margin: 0; display: flex; align-items: center; gap: 8px; }
      .lsync-plugin.compact { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px; }
      .lsync-plugin-body { display: grid; gap: 10px; }
      .lsync-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 9px 12px; background: var(--dsw-alias-bg-layer-1); font-size: 12.5px; }

      @media (max-width: 640px) {
        .lsync-header { flex-direction: column; }
        .lsync-peer { align-items: flex-start; }
      }

      .lsync-onboarding { display: grid; gap: 16px; }
      .lsync-wizard-steps { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-wizard-step { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); padding: 5px 10px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); }
      .lsync-wizard-step.active { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .lsync-wizard-step.done { color: var(--dsw-alias-state-success-primary); }
      .lsync-wizard-index { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--dsw-alias-bg-base); font-size: 11px; }
      .lsync-choices { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
      .lsync-choice { text-align: left; display: grid; gap: 4px; padding: 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: transparent; cursor: pointer; color: inherit; font: inherit; }
      .lsync-choice:hover { border-color: var(--dsw-alias-brand-primary); }
      .lsync-choice strong { font-size: 13.5px; }
      .lsync-choice span { color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-wizard-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
      .lsync-github { color: var(--dsw-alias-brand-primary); text-decoration: none; font-size: 12.5px; }
      .lsync-github:hover { text-decoration: underline; }
      .lsync-ok { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-state-success-primary); font-size: 13px; flex-wrap: wrap; }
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
      if (!response.ok) {
        const error = new Error(payload.error || payload.result?.error || `请求失败（${response.status}）`)
        error.status = response.status
        error.payload = payload
        throw error
      }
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

    function Field({ label, hint, ...props }) {
      return h(
        'label',
        { className: 'lsync-field' },
        h('span', null, label),
        h('input', props),
        hint ? h('span', { className: 'lsync-hint' }, hint) : null,
      )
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
      const confirmRef = useRef(null)
      useEffect(() => {
        if (!confirming) {
          if (confirmRef.current) confirmRef.current = null
          return undefined
        }
        confirmRef.current?.focus()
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
            ref: confirmRef,
            type: 'button',
            className: 'lsync-btn danger',
            disabled,
            onClick: async () => {
              setConfirming(false)
              await onConfirm()
            },
          },
          confirmLabel,
        ),
        h('button', { type: 'button', className: 'lsync-btn', disabled, onClick: () => setConfirming(false) }, t('cancel')),
      )
    }

    function LogsDetails({ t, logs }) {
      const text = (logs ?? [])
        .map((entry) => `[${new Date(entry.at).toLocaleTimeString(undefined, { hour12: false })}] ${entry.text}`)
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

    function PeerList({ t, peers, onResume, onDisconnect, busyPeer = '' }) {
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
              peer.authError
                ? h('div', { className: 'lsync-error' }, t('authExpired'))
                : peer.lastError
                  ? h('div', { className: 'lsync-error' }, peer.lastError)
                  : peer.lastSync
                    ? h(
                        'div',
                        { className: peer.lastSync.ok ? 'lsync-peer-meta' : 'lsync-error' },
                        peer.lastSync.ok
                          ? `${t('lastSync')} ${formatMinute(peer.lastSync.at)} · ${t('syncPulled')} ${peer.lastSync.pulled} · ${t('syncPushed')} ${peer.lastSync.pushed}`
                          : `${t('lastSync')} ${t('syncFailed')}：${peer.lastSync.error}`,
                      )
                    : null,
            ),
            h(
              'div',
              { className: 'lsync-actions' },
              peer.status !== 'connected'
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'lsync-btn subtle',
                      disabled: Boolean(busyPeer),
                      onClick: () => onResume(peer.id),
                    },
                    t('reconnect'),
                  )
                : null,
              h(ConfirmButton, {
                t,
                label: t('disconnect'),
                confirmLabel: t('confirmDisconnect'),
                className: 'lsync-btn subtle danger-text',
                disabled: Boolean(busyPeer),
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
      const [messageIsError, setMessageIsError] = useState(false)
      const [busy, setBusy] = useState(false)
      const [copied, setCopied] = useState(false)
      const [tick, setTick] = useState(0)
      const profiles = status.profiles ?? {}
      const devices = status.devices ?? []

      const show = (text, isError = false) => {
        setMessage(text)
        setMessageIsError(isError)
      }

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
        show('')
      }

      const validateDraft = () => {
        if (mode !== 'ssh') return null
        if (!String(draft.host ?? '').trim()) return t('sshHostRequired')
        if (!String(draft.user ?? '').trim()) return t('sshUserRequired')
        if (draft.remotePort === '' || draft.remotePort == null) return t('sshRemotePortRequired')
        const port = draft.port === '' || draft.port == null ? 22 : Number(draft.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) return t('portInvalid')
        const remotePort = Number(draft.remotePort)
        if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) return t('portInvalid')
        return null
      }

      const generate = async () => {
        if (!mode) return
        const invalid = validateDraft()
        if (invalid) {
          show(invalid, true)
          return
        }
        setBusy(true)
        try {
          const payload = await request('/api/pairing', {
            method: 'POST',
            body: JSON.stringify({ mode, profile: draft }),
          })
          setPairing(payload.pairing)
          show('')
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusy(false)
        }
      }

      const saveParams = async () => {
        if (!mode) return
        const invalid = validateDraft()
        if (invalid) {
          show(invalid, true)
          return
        }
        setBusy(true)
        try {
          await request(`/api/profiles/${mode}`, { method: 'PUT', body: JSON.stringify(draft) })
          show(t('saved'))
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusy(false)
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
          show(t('removed'))
        } catch (error) {
          show(error.message, true)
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
            h('button', { className: 'lsync-btn', type: 'button', onClick: saveParams, disabled: !mode || busy }, t('saveParams')),
            message
              ? h('span', { className: messageIsError ? 'lsync-error' : 'lsync-hint', role: messageIsError ? 'alert' : 'status' }, message)
              : null,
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
                h('button', { className: 'lsync-btn subtle', type: 'button', disabled: busy, onClick: generate }, t('regenerate')),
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

    function DesktopPanel({ t, status, defaultSkipLingshu = false }) {
      const agent = status.agent ?? {}
      const peers = agent.peers ?? []
      const [name, setName] = useState(agent.deviceName ?? '')
      const [link, setLink] = useState('')
      const [serverUrl, setServerUrl] = useState('')
      const [skipLingshu, setSkipLingshu] = useState(Boolean(defaultSkipLingshu))
      const [busy, setBusy] = useState(false)
      const [busyPeer, setBusyPeer] = useState('')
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
        const trimmedName = name.trim()
        const trimmedLink = link.trim()
        const trimmedServer = serverUrl.trim()
        if (!trimmedName) {
          show(t('nameRequired'), true)
          return
        }
        if (!trimmedLink) {
          show(t('linkRequired'), true)
          return
        }
        if (!/^lingshu-sync:\/\//i.test(trimmedLink)) {
          if (trimmedLink.includes('://')) {
            show(t('linkInvalid'), true)
            return
          }
          if (!trimmedServer) {
            show(t('coreAddressRequired'), true)
            return
          }
        }
        setBusy(true)
        show(t('connecting'))
        try {
          await request('/api/plugin/connect', {
            method: 'POST',
            body: JSON.stringify({
              deviceName: trimmedName,
              link: trimmedLink,
              ...(trimmedServer ? { serverUrl: trimmedServer } : {}),
              ...(skipLingshu ? { skipLingshu: true } : {}),
            }),
          })
          setLink('')
          show(skipLingshu ? t('connectedWithoutLingshu') : '')
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusy(false)
        }
      }

      const act = async (route, peerId) => {
        setBusyPeer(peerId)
        try {
          await request(route, { method: 'POST', body: JSON.stringify({ peerId }) })
          show(route.endsWith('/resume') ? t('reconnected') : t('disconnected'))
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusyPeer('')
        }
      }

      return h(
        'div',
        { className: 'lsync-panel' },
        h('p', { className: 'lsync-hint' }, t('joinLead')),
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
            h(Field, {
              label: t('coreAddress'),
              hint: t('coreAddressHint'),
              value: serverUrl,
              placeholder: 'http://192.168.1.10:3080',
              onChange: (event) => setServerUrl(event.target.value),
            }),
          ),
          h(
            'div',
            { className: 'lsync-connect-options' },
            h(
              'label',
              { className: 'lsync-row lsync-sync-enable' },
              h('input', {
                type: 'checkbox',
                checked: !skipLingshu,
                disabled: busy,
                onChange: (event) => setSkipLingshu(!event.target.checked),
              }),
              h('span', null, t('connectLingshu')),
            ),
            h('div', { className: 'lsync-hint' }, t('connectLingshuHint')),
            skipLingshu ? null : h('div', { className: 'lsync-warn' }, t('rewriteWarning')),
          ),
          h('div', { className: 'lsync-row' },
            h('button', { className: 'lsync-btn primary', type: 'button', disabled: busy, onClick: connect }, busy ? t('connecting') : t('connect')),
            message
              ? h('span', { className: messageIsError ? 'lsync-error' : 'lsync-hint', role: messageIsError ? 'alert' : 'status' }, message)
              : null,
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
            busyPeer,
            onResume: (peerId) => act('/api/plugin/resume', peerId),
            onDisconnect: (peerId) => act('/api/plugin/disconnect', peerId),
          }),
        ),
      )
    }

    function WizardSteps({ t, step, syncLingshu }) {
      const steps = [
        { id: 'sync', label: t('onboardStepSync') },
        ...(syncLingshu ? [{ id: 'lingshu', label: t('onboardStepLingshu') }] : []),
        { id: 'connect', label: t('onboardStepConnect') },
      ]
      const current = steps.findIndex((item) => item.id === step)
      return h(
        'div',
        { className: 'lsync-wizard-steps' },
        steps.map((item, index) =>
          h(
            'div',
            {
              key: item.id,
              className: `lsync-wizard-step${index === current ? ' active' : ''}${index < current ? ' done' : ''}`,
            },
            h('span', { className: 'lsync-wizard-index' }, index < current ? '✓' : String(index + 1)),
            item.label,
          ),
        ),
      )
    }

    /** 首次打开的引导：是否同步灵枢 → 检查/安装 → 建立连接。 */
    function OnboardingCard({ t, status, onFinish }) {
      const [step, setStep] = useState('sync')
      const [syncLingshu, setSyncLingshu] = useState(null)
      const [lingshu, setLingshu] = useState(null)
      const [checking, setChecking] = useState(false)
      const [installing, setInstalling] = useState(false)
      const [installResult, setInstallResult] = useState(null)
      const [choice, setChoice] = useState(status.role === 'desktop' ? 'join' : 'create')
      const [skipInstall, setSkipInstall] = useState(false)
      const [message, setMessage] = useState('')
      const [saving, setSaving] = useState(false)

      const loadLingshu = async () => {
        setChecking(true)
        try {
          const payload = await request('/api/plugin/lingshu')
          setLingshu(payload.lingshu)
        } catch (error) {
          setLingshu({ installed: false, error: error.message })
        } finally {
          setChecking(false)
        }
      }

      const chooseSync = (value) => {
        setSyncLingshu(value)
        setInstallResult(null)
        setSkipInstall(false)
        if (value) {
          setStep('lingshu')
          loadLingshu()
        } else {
          setStep('connect')
        }
      }

      const install = async () => {
        setInstalling(true)
        setMessage('')
        try {
          const payload = await request('/api/plugin/lingshu', {
            method: 'POST',
            body: JSON.stringify({ action: 'install' }),
          })
          setInstallResult(
            payload.result
              ? {
                  ...payload.result,
                  needsRestart: Boolean(
                    payload.result.needsRestart || payload.result.application === 'restart-required',
                  ),
                }
              : payload.result,
          )
          await loadLingshu()
        } catch (error) {
          const result = error.payload?.result
          setInstallResult(
            result && typeof result === 'object'
              ? {
                  ...result,
                  ok: false,
                  needsRestart: Boolean(result.needsRestart || result.application === 'restart-required'),
                  error: result.error || error.message,
                  log: result.log || '',
                }
              : { ok: false, error: error.message, log: '' },
          )
        } finally {
          setInstalling(false)
        }
      }

      const finish = async (extra = {}) => {
        setSaving(true)
        setMessage('')
        try {
          const payload = await request('/api/plugin/onboarding', {
            method: 'PUT',
            body: JSON.stringify({
              completed: true,
              syncLingshu: Boolean(syncLingshu),
              lingshuInstalled: Boolean(lingshu?.installed),
              completedAt: Date.now(),
              ...extra,
            }),
          })
          onFinish(payload.onboarding)
        } catch (error) {
          setMessage(error.message)
        } finally {
          setSaving(false)
        }
      }

      const back = () => {
        setSkipInstall(false)
        if (step === 'connect') setStep(syncLingshu ? 'lingshu' : 'sync')
        else if (step === 'lingshu') setStep('sync')
      }

      let body
      if (step === 'sync') {
        body = h(
          'div',
          { className: 'lsync-card' },
          h('h3', { className: 'lsync-card-title' }, t('onboardSyncQuestion')),
          h('div', { className: 'lsync-choices' },
            h('button', { className: 'lsync-choice', type: 'button', onClick: () => chooseSync(true) },
              h('strong', null, t('onboardSyncYes')), h('span', null, t('onboardSyncYesHint'))),
            h('button', { className: 'lsync-choice', type: 'button', onClick: () => chooseSync(false) },
              h('strong', null, t('onboardSyncNo')), h('span', null, t('onboardSyncNoHint'))),
          ),
          h('div', { className: 'lsync-wizard-actions' },
            h('span', { className: 'lsync-hint' }, ''),
            h('button', { className: 'lsync-btn', type: 'button', disabled: saving, onClick: () => finish({ skipped: true }) }, t('onboardSkip')),
          ),
        )
      } else if (step === 'lingshu') {
        body = h(
          'div',
          { className: 'lsync-card' },
          h('h3', { className: 'lsync-card-title' }, t('onboardLingshuTitle')),
          checking
            ? h('p', { className: 'lsync-hint' }, t('onboardChecking'))
            : lingshu?.installed
              ? h('div', { className: 'lsync-ok' },
                  h('span', null, `✓ ${t('onboardInstalled')}`),
                  lingshu.detail ? h('span', { className: 'lsync-mono' }, lingshu.detail) : null)
              : h('div', null,
                  h(
                    'p',
                    { className: lingshu?.error ? 'lsync-error' : 'lsync-hint', role: lingshu?.error ? 'alert' : undefined },
                    lingshu?.error
                      ? t('detectFailed').replace('{error}', lingshu.error)
                      : t('onboardNotInstalled'),
                  ),
                  h(
                    'div',
                    { className: 'lsync-row' },
                    lingshu?.error
                      ? h('button', { className: 'lsync-btn', type: 'button', disabled: checking, onClick: loadLingshu }, t('retry'))
                      : null,
                    h('button', { className: 'lsync-btn primary', type: 'button', disabled: installing, onClick: install },
                      installing ? t('onboardInstalling') : t('onboardInstall')),
                  ),
                ),
          installResult
            ? h('div', null,
                installResult.ok
                  ? installResult.needsRestart
                    ? h('div', { className: 'lsync-warn', role: 'status' }, `! ${t('onboardInstalledRestart')}`)
                    : h('div', { className: 'lsync-ok' }, `✓ ${t('onboardInstalled')}`)
                  : h('div', { className: 'lsync-error' }, `${t('onboardInstallFailed')}${installResult.error ? `：${installResult.error}` : ''}`),
                h('details', { className: 'lsync-details' },
                  h('summary', null, t('onboardInstallLog')),
                  h('pre', { className: 'lsync-logs' }, installResult.log || t('noLogs')),
                ),
              )
            : null,
          h('div', { className: 'lsync-wizard-actions' },
            h('button', { className: 'lsync-btn', type: 'button', onClick: back }, t('onboardBack')),
            h('div', { className: 'lsync-row' },
              h('button', { className: 'lsync-btn', type: 'button', onClick: () => { setSkipInstall(true); setStep('connect') } }, t('onboardSkipInstall')),
              h('button', { className: 'lsync-btn primary', type: 'button', disabled: !lingshu?.installed, onClick: () => { setSkipInstall(false); setStep('connect') } }, t('onboardNext')),
            ),
          ),
        )
      } else {
        body = h(
          'div',
          { className: 'lsync-card' },
          h('h3', { className: 'lsync-card-title' }, t('onboardConnectTitle')),
          h('p', { className: 'lsync-hint' }, t('onboardConnectHint')),
          h(
            'p',
            { className: status.agent?.peerCount ? 'lsync-ok' : 'lsync-hint' },
            status.agent?.peerCount ? t('onboardConnectedHint') : t('onboardNotConnectedHint'),
          ),
          h('div', { className: 'lsync-connect-switch', role: 'group', 'aria-label': t('onboardConnectTitle') },
            [{ id: 'create', label: t('onboardCreate') }, { id: 'join', label: t('onboardJoin') }].map((option) =>
              h('button', {
                key: option.id,
                type: 'button',
                'aria-pressed': String(choice === option.id),
                className: `lsync-btn lsync-connect-choice${choice === option.id ? ' primary' : ''}`,
                onClick: () => setChoice(option.id),
              }, option.label),
            ),
          ),
          h(
            'div',
            null,
            choice === 'create'
              ? h(WebPanel, { t, status })
              : h(DesktopPanel, { t, status, defaultSkipLingshu: syncLingshu === false || skipInstall }),
          ),
          h('div', { className: 'lsync-wizard-actions' },
            h('button', { className: 'lsync-btn', type: 'button', onClick: back }, t('onboardBack')),
            h('button', { className: 'lsync-btn primary', type: 'button', disabled: saving, onClick: () => finish() }, t('onboardFinish')),
          ),
        )
      }

      return h(
        'div',
        { className: 'lsync-onboarding' },
        h('div', { className: 'lsync-header' },
          h('div', null,
            h('h2', { className: 'lsync-title' }, t('onboardTitle')),
            h('p', { className: 'lsync-sub' }, t('onboardWelcome')),
            h('p', { className: 'lsync-sub' },
              h('a', {
                className: 'lsync-github',
                href: 'https://github.com/coollcat/dsh-lingshu-sync',
                target: '_blank',
                rel: 'noreferrer noopener',
              }, 'GitHub · coollcat/dsh-lingshu-sync'),
            ),
          ),
        ),
        h(WizardSteps, { t, step, syncLingshu }),
        message ? h('div', { className: 'lsync-error', role: 'alert' }, message) : null,
        body,
      )
    }

    function categoryClass(category) {
      return `lsync-badge ${category}`
    }

    /** 两种连接方式二选一：创建连接（作为核心）或输入连接（接入其他核心）。 */
    function ConnectPanel({ t, status }) {
      const [choice, setChoice] = useState(status.role === 'desktop' ? 'join' : 'create')
      const options = [
        { id: 'create', label: t('createConnection') },
        { id: 'join', label: t('joinConnection') },
      ]
      return h(
        'div',
        { className: 'lsync-section' },
        h(
          'div',
          { className: 'lsync-section-head' },
          h('h3', { className: 'lsync-section-title' }, t('sectionConnect')),
        ),
        h(
          'div',
          { className: 'lsync-connect-switch', role: 'group', 'aria-label': t('sectionConnect') },
          options.map((option) =>
            h(
              'button',
              {
                key: option.id,
                type: 'button',
                'aria-pressed': String(choice === option.id),
                className: `lsync-btn lsync-connect-choice${choice === option.id ? ' primary' : ''}`,
                onClick: () => setChoice(option.id),
              },
              option.label,
            ),
          ),
        ),
        h('div', { hidden: choice !== 'create' }, h(WebPanel, { t, status })),
        h('div', { hidden: choice !== 'join' }, h(DesktopPanel, {
          t,
          status,
          defaultSkipLingshu: status.onboarding?.syncLingshu === false,
        })),
      )
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      return `${(value / 1024 / 1024).toFixed(1)} MB`
    }

    function sourceLabel(t, source) {
      const kind = source?.kind
      if (kind === 'builtin') return t('sourceBuiltin')
      if (kind === 'local') return t('sourceLocal')
      if (kind === 'github') return t('sourceGithub')
      if (kind === 'npm') return t('sourceNpm')
      if (kind === 'remote') return t('sourceRemote')
      return t('sourceUnknown')
    }

    function normalizeFieldValue(field, value) {
      if (field.type !== 'array' && field.type !== 'object') return value
      if (typeof value !== 'string') return value
      const text = value.trim()
      if (!text) return null
      return JSON.parse(text)
    }

    function FieldInput({ t, field, value, onChange, disabled, hideLabel = false }) {
      if (field.type === 'boolean') {
        if (hideLabel) {
          return h(
            'label',
            { className: 'lsync-field' },
            h(
              'select',
              {
                value: value === true ? 'true' : 'false',
                disabled,
                'aria-label': field.label,
                onChange: (event) => onChange(event.target.value === 'true'),
              },
              h('option', { value: 'true' }, t('valueOn')),
              h('option', { value: 'false' }, t('valueOff')),
            ),
          )
        }
        return h(
          'label',
          { className: 'lsync-row' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(value),
            disabled,
            onChange: (event) => onChange(event.target.checked),
          }),
          h('span', null, field.label),
        )
      }
      if (field.type === 'select') {
        const options = field.options ?? []
        const currentIndex = options.findIndex(
          (option) => JSON.stringify(option) === JSON.stringify(value),
        )
        return h(
          'label',
          { className: 'lsync-field' },
          hideLabel ? null : h('span', null, field.label),
          h(
            'select',
            {
              value: String(currentIndex),
              disabled,
              'aria-label': field.label,
              onChange: (event) => onChange(options[Number(event.target.value)]),
            },
            currentIndex < 0 ? h('option', { value: '-1' }, String(value ?? '')) : null,
            options.map((option, index) =>
              h('option', { key: String(index), value: String(index) }, String(option)),
            ),
          ),
        )
      }
      if (field.type === 'number') {
        return h(
          'label',
          { className: 'lsync-field' },
          hideLabel ? null : h('span', null, field.label),
          h('input', {
            type: 'number',
            min: field.min,
            max: field.max,
            value: value ?? '',
            disabled,
            'aria-label': field.label,
            onChange: (event) => onChange(event.target.value === '' ? null : Number(event.target.value)),
          }),
        )
      }
      const text =
        field.type === 'array' || field.type === 'object'
          ? typeof value === 'string'
            ? value
            : JSON.stringify(value ?? null)
          : (value ?? '')
      return h(
        'label',
        { className: 'lsync-field' },
        hideLabel ? null : h('span', null, field.label),
        h('input', {
          value: text,
          disabled,
          'aria-label': field.label,
          placeholder:
            field.type === 'array' || field.type === 'object' ? 'JSON' : tPlaceholder(field),
          onChange: (event) => onChange(event.target.value),
        }),
      )
    }

    function tPlaceholder(field) {
      return field.placeholder ?? ''
    }

    function pendingMeta(t, item) {
      const parts = [item.deviceName]
      if (!item.installed) parts.push(t('newPlugin'))
      if (item.version) parts.push(`v${item.version}`)
      if (item.fieldsPending) parts.push(t('updateFields').replace('{n}', String(item.fields.length)))
      if (item.packagePending) parts.push(t('updatePackage'))
      return parts.join(' · ')
    }

    function PluginSyncPanel({ t, sync, onUpdate, onApply, onApplyPackage, onReset }) {
      const [draft, setDraft] = useState({})
      const [packageDraft, setPackageDraft] = useState({})
      const [busy, setBusy] = useState('')
      const [message, setMessage] = useState('')
      const [messageIsError, setMessageIsError] = useState(false)
      const [dismissed, setDismissed] = useState({})
      const [expanded, setExpanded] = useState({})
      const [showIgnored, setShowIgnored] = useState(false)
      const dialogRef = useRef(null)
      // 对端推送来、尚未确认的更新；用户在本次页面里点了「稍后」就不再重复弹窗。
      const pendingItems = (sync?.pending ?? []).filter(
        (item) => !dismissed[`${item.deviceId}|${item.pluginId}|${item.fingerprint}`],
      )
      const dialogOpen = pendingItems.length > 0

      useEffect(() => {
        if (!dialogOpen) return undefined
        const previous = document.activeElement
        dialogRef.current?.focus()
        return () => previous?.focus?.()
      }, [dialogOpen])

      if (!sync) {
        return h(
          'div',
          { className: 'lsync-section' },
          h('div', { className: 'lsync-section-head' }, h('h3', { className: 'lsync-section-title' }, t('sectionPlugins'))),
          h('div', { className: 'lsync-meta' }, t('loading')),
        )
      }

      // DSH 自带插件默认不参与同步；实验性插件固定不同步，也不进入选择列表。
      const allPlugins = sync.plugins ?? []
      const visiblePlugins = allPlugins.filter(
        (plugin) => !plugin.builtin || plugin.category !== 'builtin',
      )
      const peers = sync.peers ?? []
      const pendingPlugins = visiblePlugins.filter((plugin) => plugin.category === 'pending')
      const syncPlugins = visiblePlugins.filter((plugin) => plugin.category === 'sync')
      const ignoredPlugins = visiblePlugins.filter((plugin) => plugin.category === 'no-sync')
      // 自带插件默认不可见；有可同步设置时提供一个折叠入口，只能同步设置。
      const builtinPlugins = allPlugins.filter(
        (plugin) =>
          plugin.builtin &&
          plugin.category === 'builtin' &&
          plugin.settingsAvailable &&
          (plugin.fields ?? []).some((field) => field.editable !== false && !field.secret),
      )
      const summary = {
        total: visiblePlugins.length,
        sync: syncPlugins.length,
        noSync: ignoredPlugins.length,
        pending: pendingPlugins.length,
      }
      const show = (text, isError = false) => {
        setMessage(text)
        setMessageIsError(isError)
      }

      const setDraftField = (pluginId, key, patch) =>
        setDraft((current) => ({
          ...current,
          [pluginId]: {
            ...(current[pluginId] ?? {}),
            [key]: { ...(current[pluginId]?.[key] ?? {}), ...patch },
          },
        }))

      const setValue = (pluginId, key, value) => setDraftField(pluginId, key, { value })
      const setEnabled = (pluginId, key, enabled) => setDraftField(pluginId, key, { enabled })

      const enabledOf = (plugin, field) => {
        const key = field.path.join('.')
        const local = draft[plugin.id]?.[key]?.enabled
        return local === undefined ? Boolean(field.enabled) : local
      }

      const valueOf = (plugin, field) => {
        const key = field.path.join('.')
        const local = draft[plugin.id]?.[key]?.value
        return local === undefined ? field.selected : local
      }

      const setAllFields = (plugin, enabled) =>
        setDraft((current) => {
          const next = { ...(current[plugin.id] ?? {}) }
          for (const field of plugin.fields ?? []) {
            if (field.secret || !field.syncable || field.editable === false) continue
            const key = field.path.join('.')
            next[key] = { ...(next[key] ?? {}), enabled }
          }
          return { ...current, [plugin.id]: next }
        })

      const run = async (key, action) => {
        setBusy(key)
        show('')
        try {
          await action()
        } catch (error) {
          show(error.message, true)
        } finally {
          setBusy('')
        }
      }

      const setCategory = (plugin, category) =>
        run(`category:${plugin.id}`, async () => {
          const next = await onUpdate({ pluginId: plugin.id, category, confirmed: true })
          if (next?.warning) show(next.warning, true)
        })

      const save = (plugin) =>
        run(`save:${plugin.id}`, async () => {
          const fields = {}
          for (const field of plugin.fields ?? []) {
            if (field.secret || !field.syncable || field.editable === false) continue
            const key = field.path.join('.')
            if (draft[plugin.id]?.[key]?.clear) {
              fields[key] = { clear: true }
              continue
            }
            const enabled = enabledOf(plugin, field)
            // 没保存过又没勾选的字段不落状态，避免每次保存堆一堆空条目。
            if (!enabled && !field.saved) continue
            const value = valueOf(plugin, field)
            const entry = { enabled }
            if (enabled && value !== undefined && value !== null) {
              entry.value = normalizeFieldValue(field, value)
            }
            fields[key] = entry
          }
          const next = await onUpdate({ pluginId: plugin.id, fields })
          setDraft((current) => ({ ...current, [plugin.id]: {} }))
          if (next?.warning) show(next.warning, true)
          else show(t('syncSaved'))
        })

      const resetPlugin = (plugin) =>
        run(`reset:${plugin.id}`, async () => {
          const next = await onReset({ pluginId: plugin.id })
          if (next?.warning) show(next.warning, true)
          else show(t('resetDone'))
        })

      const resetAll = () =>
        run('reset-all', async () => {
          const next = await onReset({})
          if (next?.warning) show(next.warning, true)
          else show(t('resetDone'))
        })

      const setAllNoSync = () =>
        run('bulk:no-sync', async () => {
          let warning = null
          for (const plugin of pendingPlugins) {
            const next = await onUpdate({ pluginId: plugin.id, category: 'no-sync', confirmed: true })
            warning = warning ?? next?.warning ?? null
          }
          if (warning) show(warning, true)
          else show(t('syncSaved'))
        })

      const toggle = (pluginId) =>
        setExpanded((current) => ({ ...current, [pluginId]: !current[pluginId] }))

      const categorySelect = (plugin) =>
        h(
          'select',
          {
            key: 'category',
            className: 'lsync-category',
            value: plugin.category,
            disabled: Boolean(busy),
            onChange: (event) => setCategory(plugin, event.target.value),
          },
          [
            ['sync', 'categorySync'],
            ['pending', 'categoryPending'],
            ['no-sync', 'categoryNoSync'],
            ...(plugin.builtin ? [['builtin', 'categoryBuiltin']] : []),
          ].map(([id, label]) => h('option', { key: id, value: id }, t(label))),
        )

      const splitList = (text) =>
        String(text ?? '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)

      const packageValue = (plugin, key) => {
        const local = packageDraft[plugin.id]?.[key]
        if (local !== undefined) return local
        if (key === 'includeText') return (plugin.packageSync?.include ?? []).join(', ')
        if (key === 'excludeText') return (plugin.packageSync?.exclude ?? []).join(', ')
        return Boolean(plugin.packageSync?.code)
      }

      const setPackageValue = (pluginId, key, value) =>
        setPackageDraft((current) => ({
          ...current,
          [pluginId]: { ...(current[pluginId] ?? {}), [key]: value },
        }))

      const savePackage = (plugin) =>
        run(`package:${plugin.id}`, async () => {
          const next = await onUpdate({
            pluginId: plugin.id,
            packageSync: {
              code: Boolean(packageValue(plugin, 'code')),
              include: splitList(packageValue(plugin, 'includeText')),
              exclude: splitList(packageValue(plugin, 'excludeText')),
            },
          })
          setPackageDraft((current) => ({ ...current, [plugin.id]: {} }))
          if (next?.warning) show(next.warning, true)
          else show(t('syncSaved'))
        })

      const installPackage = (pluginId, deviceId) =>
        run(`install:${pluginId}:${deviceId}`, async () => {
          const result = await onApplyPackage({ pluginId, fromDeviceId: deviceId })
          show(t('installDone').replace('{files}', String(result?.files ?? 0)))
        })

      const applyPeer = (pluginId, deviceId) =>
        run(`apply:${pluginId}:${deviceId}`, async () => {
          const result = await onApply({ pluginId, fromDeviceId: deviceId })
          show(t('applyDone').replace('{fields}', (result?.applied ?? []).join('、') || '0'))
        })

      const applyAll = () =>
        run('apply-all', async () => {
          let applied = 0
          let restart = false
          const failures = []
          for (const item of pendingItems) {
            if (item.fieldsPending) {
              try {
                await onApply({ pluginId: item.pluginId, fromDeviceId: item.deviceId })
                applied += 1
              } catch (error) {
                failures.push(`${item.pluginName}: ${error.message}`)
              }
            }
            if (item.packagePending) {
              try {
                await onApplyPackage({ pluginId: item.pluginId, fromDeviceId: item.deviceId })
                applied += 1
                restart = true
              } catch (error) {
                failures.push(`${item.pluginName}: ${error.message}`)
              }
            }
          }
          const done =
            t('applyAllDone').replace('{n}', String(applied)) + (restart ? ` · ${t('packageNeedsRestart')}` : '')
          if (failures.length) {
            throw new Error(
              `${done}\n${t('applyAllFailed').replace('{n}', String(failures.length))}\n${failures.join('\n')}`,
            )
          }
          show(done)
        })

      const dismissAll = () =>
        setDismissed((current) => {
          const next = { ...current }
          for (const item of pendingItems) {
            next[`${item.deviceId}|${item.pluginId}|${item.fingerprint}`] = true
          }
          return next
        })

      const summaryText = t('pluginSyncSummary')
        .replace('{total}', String(summary.total ?? visiblePlugins.length))
        .replace('{sync}', String(summary.sync ?? 0))
        .replace('{noSync}', String(summary.noSync ?? 0))
        .replace('{pending}', String(summary.pending ?? 0))
      const hiddenPending = (sync.pending ?? []).length - pendingItems.length

      const pluginMeta = (plugin) => `v${plugin.version || '—'} · ${sourceLabel(t, plugin.source)}`

      const pluginHead = (plugin, actions, meta) =>
        h(
          'div',
          { className: 'lsync-plugin-head' },
          h(
            'div',
            null,
            h('div', { className: 'lsync-plugin-name' }, plugin.name),
            h('div', { className: 'lsync-plugin-meta' }, meta),
          ),
          h('div', { className: 'lsync-plugin-actions' }, actions),
        )

      const renderPending = (plugin) => {
        const editable = (plugin.fields ?? []).filter(
          (field) => field.editable !== false && !field.secret,
        )
        return h(
          'div',
          { className: 'lsync-plugin', key: plugin.id },
          pluginHead(
            plugin,
            [
              categorySelect(plugin),
              h(
                'button',
                { key: 'sync', type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy), onClick: () => setCategory(plugin, 'sync') },
                t('markSync'),
              ),
              h(
                'button',
                { key: 'no', type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => setCategory(plugin, 'no-sync') },
                t('markNoSync'),
              ),
            ],
            pluginMeta(plugin),
          ),
          h('div', { className: 'lsync-hint' }, plugin.reason || t('pendingHint')),
          editable.length
            ? h('div', { className: 'lsync-hint' }, t('fieldsCount').replace('{n}', String(editable.length)))
            : h('div', { className: 'lsync-hint' }, t('pluginSettingsUnavailable')),
        )
      }

      const renderSync = (plugin) => {
        const open = Boolean(expanded[plugin.id])
        const fields = (plugin.fields ?? []).filter((field) => !field.secret)
        const editable = fields.filter((field) => field.editable !== false)
        const enabledCount = editable.filter((field) => enabledOf(plugin, field)).length
        const secretCount = (plugin.fields ?? []).length - fields.length
        return h(
          'div',
          { className: 'lsync-plugin', key: plugin.id },
          pluginHead(
            plugin,
            [
              categorySelect(plugin),
              h(
                'button',
                { key: 'edit', type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => toggle(plugin.id) },
                open ? t('collapse') : t('edit'),
              ),
              h(ConfirmButton, {
                key: 'reset',
                t,
                label: t('reset'),
                confirmLabel: t('confirmReset'),
                className: 'lsync-btn subtle',
                disabled: Boolean(busy),
                onConfirm: () => resetPlugin(plugin),
              }),
            ],
            [
              pluginMeta(plugin),
              t('fieldsSelected')
                .replace('{n}', String(enabledCount))
                .replace('{total}', String(editable.length)),
              plugin.packageSync?.code ? t('packageEnabled') : null,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          open
            ? h(
                'div',
                { className: 'lsync-plugin-body' },
                plugin.settingsAvailable
                  ? h(
                      'div',
                      { className: 'lsync-plugin-fields' },
                      editable.length
                        ? editable.map((field) => {
                            const key = field.path.join('.')
                            const enabled = enabledOf(plugin, field)
                            const current = valueOf(plugin, field)
                            const canUseCurrent =
                              field.saved &&
                              field.value !== null &&
                              JSON.stringify(field.value) !== JSON.stringify(current)
                            return h(
                              'div',
                              { className: 'lsync-sync-item', key },
                              h(
                                'label',
                                { className: 'lsync-row lsync-sync-enable' },
                                h('input', {
                                  type: 'checkbox',
                                  checked: enabled,
                                  disabled: Boolean(busy),
                                  onChange: (event) => setEnabled(plugin.id, key, event.target.checked),
                                }),
                                h('span', null, field.label),
                                field.saved
                                  ? h('span', { className: 'lsync-plugin-meta' }, t('savedValue'))
                                  : null,
                              ),
                              h(
                                'div',
                                { className: 'lsync-sync-value' },
                                h(FieldInput, {
                                  t,
                                  field,
                                  value: current,
                                  disabled: !enabled || Boolean(busy),
                                  hideLabel: true,
                                  onChange: (value) => setValue(plugin.id, key, value),
                                }),
                                canUseCurrent
                                  ? h(
                                      'button',
                                      {
                                        type: 'button',
                                        className: 'lsync-btn subtle',
                                        disabled: Boolean(busy) || !enabled,
                                        onClick: () => setValue(plugin.id, key, field.value),
                                      },
                                      t('useCurrentValue'),
                                    )
                                  : null,
                                field.saved
                                  ? h(
                                      'button',
                                      {
                                        type: 'button',
                                        className: 'lsync-btn subtle',
                                        disabled: Boolean(busy),
                                        onClick: () =>
                                          setDraftField(plugin.id, key, { enabled: false, clear: true }),
                                      },
                                      t('clearSaved'),
                                    )
                                  : null,
                              ),
                            )
                          })
                        : h('div', { className: 'lsync-hint' }, t('noSyncFields')),
                    )
                  : h('div', { className: 'lsync-warn' }, t('pluginSettingsUnavailable')),
                secretCount
                  ? h('div', { className: 'lsync-secret' }, `${secretCount} · ${t('secretNotSynced')}`)
                  : null,
                h(
                  'div',
                  { className: 'lsync-plugin-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn', disabled: Boolean(busy) || !editable.length, onClick: () => setAllFields(plugin, true) },
                    t('selectAllFields'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn', disabled: Boolean(busy) || !editable.length, onClick: () => setAllFields(plugin, false) },
                    t('clearAllFields'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy) || !editable.length, onClick: () => save(plugin) },
                    t('saveSyncSettings'),
                  ),
                ),
                plugin.source?.kind === 'local'
                  ? h(
                      'details',
                      { className: 'lsync-details' },
                      h('summary', null, t('codeSync')),
                      h(
                        'div',
                        { className: 'lsync-plugin-fields' },
                        h(
                          'label',
                          { className: 'lsync-row' },
                          h('input', {
                            type: 'checkbox',
                            checked: packageValue(plugin, 'code'),
                            disabled: Boolean(busy),
                            onChange: (event) => setPackageValue(plugin.id, 'code', event.target.checked),
                          }),
                          h('span', null, t('codeSync')),
                        ),
                        h('div', { className: 'lsync-hint' }, t('codeSyncHint')),
                        h(Field, {
                          label: t('includePaths'),
                          value: packageValue(plugin, 'includeText'),
                          disabled: Boolean(busy),
                          onChange: (event) => setPackageValue(plugin.id, 'includeText', event.target.value),
                        }),
                        h(Field, {
                          label: t('excludePaths'),
                          value: packageValue(plugin, 'excludeText'),
                          disabled: Boolean(busy),
                          onChange: (event) => setPackageValue(plugin.id, 'excludeText', event.target.value),
                        }),
                        h(
                          'div',
                          { className: 'lsync-plugin-meta' },
                          t('packageEstimate')
                            .replace('{files}', String(plugin.packageSync?.estimate?.files ?? 0))
                            .replace('{size}', formatBytes(plugin.packageSync?.estimate?.bytes ?? 0)),
                        ),
                        h(
                          'div',
                          { className: 'lsync-plugin-actions' },
                          h(
                            'button',
                            { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => savePackage(plugin) },
                            t('savePackageSettings'),
                          ),
                        ),
                      ),
                    )
                  : null,
              )
            : null,
        )
      }

      const renderIgnored = (plugin) =>
        h(
          'div',
          { className: 'lsync-plugin compact', key: plugin.id },
          h(
            'div',
            null,
            h(
              'div',
              { className: 'lsync-plugin-name' },
              plugin.name,
              plugin.experimental
                ? h('span', { className: 'lsync-pill' }, t('experimentalTag'))
                : null,
            ),
            h('div', { className: 'lsync-plugin-meta' }, pluginMeta(plugin)),
            plugin.experimental
              ? h('div', { className: 'lsync-hint' }, t('experimentalHint'))
              : null,
          ),
          plugin.locked
            ? null
            : h(
                'div',
                { className: 'lsync-plugin-actions' },
                categorySelect(plugin),
                h(ConfirmButton, {
                  t,
                  label: t('restore'),
                  confirmLabel: t('confirmReset'),
                  className: 'lsync-btn subtle',
                  disabled: Boolean(busy),
                  onConfirm: () => resetPlugin(plugin),
                }),
              ),
        )

      const group = (title, count, children, extra) =>
        h(
          'div',
          { className: 'lsync-group' },
          h(
            'div',
            { className: 'lsync-section-head' },
            h('h4', { className: 'lsync-group-title' }, title, h('span', { className: 'lsync-pill' }, String(count))),
            extra ?? null,
          ),
          children,
        )

      return h(
        'div',
        { className: 'lsync-section' },
        h(
          'div',
          { className: 'lsync-section-head' },
          h('h3', { className: 'lsync-section-title' }, t('sectionPlugins')),
          h('span', { className: 'lsync-pill' }, summaryText),
          h(ConfirmButton, {
            t,
            label: t('resetAll'),
            confirmLabel: t('confirmReset'),
            className: 'lsync-btn subtle',
            disabled: Boolean(busy),
            onConfirm: resetAll,
          }),
        ),
        h('p', { className: 'lsync-hint' }, t('pluginSyncHint')),
        sync.settingsAvailable ? null : h('div', { className: 'lsync-warn' }, t('pluginSyncNoService')),
        message
          ? h('div', {
              className: messageIsError ? 'lsync-error' : 'lsync-hint',
              role: messageIsError ? 'alert' : 'status',
            }, message)
          : null,
        hiddenPending > 0
          ? h(
              'div',
              { className: 'lsync-banner' },
              h('span', null, t('pendingUpdatesBanner').replace('{n}', String(hiddenPending))),
              h(
                'button',
                { type: 'button', className: 'lsync-btn subtle', onClick: () => setDismissed({}) },
                t('viewUpdates'),
              ),
            )
          : null,
        group(
          t('categoryPending'),
          pendingPlugins.length,
          pendingPlugins.length
            ? [
                ...pendingPlugins.map(renderPending),
                pendingPlugins.length > 1
                  ? h(
                      'div',
                      { className: 'lsync-plugin-actions', key: 'bulk' },
                      h(ConfirmButton, {
                        t,
                        label: t('markAllNoSync'),
                        confirmLabel: t('confirmMarkAllNoSync'),
                        className: 'lsync-btn subtle',
                        disabled: Boolean(busy),
                        onConfirm: setAllNoSync,
                      }),
                    )
                  : null,
              ]
            : [h('div', { className: 'lsync-hint', key: 'empty' }, t('nonePending'))],
        ),
        group(
          t('categorySync'),
          syncPlugins.length,
          syncPlugins.length
            ? syncPlugins.map(renderSync)
            : [h('div', { className: 'lsync-hint' }, t('noneSync'))],
        ),
        group(
          t('categoryNoSync'),
          ignoredPlugins.length,
          showIgnored
            ? ignoredPlugins.map(renderIgnored)
            : [h('div', { className: 'lsync-hint' }, t('ignoredHint'))],
          h(
            'button',
            { type: 'button', className: 'lsync-btn subtle', onClick: () => setShowIgnored((value) => !value) },
            showIgnored ? t('hide') : t('show'),
          ),
        ),
        builtinPlugins.length
          ? h(
              'details',
              { className: 'lsync-details' },
              h('summary', null, `${t('builtinGroup')}（${builtinPlugins.length}）`),
              h('div', { className: 'lsync-hint' }, t('builtinGroupHint')),
              builtinPlugins.map((plugin) =>
                h(
                  'div',
                  { className: 'lsync-plugin compact', key: plugin.id },
                  h(
                    'div',
                    null,
                    h('div', { className: 'lsync-plugin-name' }, plugin.name),
                    h('div', { className: 'lsync-plugin-meta' }, pluginMeta(plugin)),
                  ),
                  h(
                    'div',
                    { className: 'lsync-plugin-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'lsync-btn subtle',
                        disabled: Boolean(busy),
                        onClick: () => setCategory(plugin, 'sync'),
                      },
                      t('syncSettingsOnly'),
                    ),
                  ),
                ),
              ),
            )
          : null,
        h(
          'details',
          { className: 'lsync-details' },
          h('summary', null, `${t('otherDevices')}（${peers.length}）`),
          peers.length === 0
            ? h('div', { className: 'lsync-hint' }, t('otherDevicesEmpty'))
            : h(
                'div',
                { className: 'lsync-panel' },
                h('div', { className: 'lsync-hint' }, t('peersReadOnly')),
                peers.map((peer) =>
                  h(
                    'div',
                    { className: 'lsync-peer-doc', key: peer.device.id },
                    h(
                      'div',
                      null,
                      h('div', { className: 'lsync-plugin-name' }, peer.device.name || peer.device.id),
                      h(
                        'div',
                        { className: 'lsync-plugin-meta' },
                        `${peer.device.platform || ''} · ${t('publishedAt')} ${formatMinute(peer.device.updatedAt)}`,
                      ),
                    ),
                    Object.entries(peer.plugins ?? {})
                      .filter(([, published]) => published.category === 'sync')
                      .map(([pluginId, published]) =>
                        h(
                          'div',
                          { className: 'lsync-peer-plugin', key: pluginId },
                          h(
                            'span',
                            null,
                            `${pluginId} · ${t('fieldsCount').replace('{n}', String(Object.keys(published.fields ?? {}).length))}` +
                              (published.package?.manifest?.length
                                ? ` · ${t('packagePublished')} ${published.package.files} · ${formatBytes(published.package.bytes)}`
                                : ''),
                          ),
                        ),
                      ),
                  ),
                ),
              ),
        ),
        pendingItems.length
          ? h(
              'div',
              {
                className: 'lsync-modal-backdrop',
                onClick: (event) => {
                  if (event.target === event.currentTarget) dismissAll()
                },
              },
              h(
                'div',
                {
                  className: 'lsync-modal',
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-labelledby': 'lsync-update-title',
                  'aria-describedby': 'lsync-update-hint',
                  ref: dialogRef,
                  tabIndex: -1,
                  onKeyDown: (event) => {
                    if (event.key === 'Escape') {
                      event.stopPropagation()
                      dismissAll()
                      return
                    }
                    if (event.key !== 'Tab') return
                    const focusable = [
                      ...(dialogRef.current?.querySelectorAll(
                        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
                      ) ?? []),
                    ].filter((node) => node !== dialogRef.current)
                    if (!focusable.length) return
                    const first = focusable[0]
                    const last = focusable[focusable.length - 1]
                    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
                      event.preventDefault()
                      last.focus()
                    } else if (!event.shiftKey && document.activeElement === last) {
                      event.preventDefault()
                      first.focus()
                    }
                  },
                },
                h(
                  'div',
                  { className: 'lsync-modal-head' },
                  h(
                    'h3',
                    { className: 'lsync-modal-title', id: 'lsync-update-title' },
                    `${t('updateDialogTitle')} · ${pendingItems.length}`,
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn subtle', 'aria-label': t('close'), onClick: dismissAll },
                    '×',
                  ),
                ),
                h('p', { className: 'lsync-hint', id: 'lsync-update-hint' }, t('updateDialogHint')),
                message
                  ? h(
                      'div',
                      { className: messageIsError ? 'lsync-error' : 'lsync-hint', role: messageIsError ? 'alert' : 'status' },
                      message,
                    )
                  : null,
                h(
                  'div',
                  { className: 'lsync-modal-list' },
                  pendingItems.map((item) =>
                    h(
                      'div',
                      { className: 'lsync-modal-item', key: `${item.deviceId}|${item.pluginId}` },
                      h(
                        'div',
                        null,
                        h('div', { className: 'lsync-plugin-name' }, item.pluginName),
                        h('div', { className: 'lsync-plugin-meta' }, pendingMeta(t, item)),
                      ),
                      h(
                        'div',
                        { className: 'lsync-plugin-actions' },
                        item.fieldsPending
                          ? h(
                              'button',
                              { type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy), onClick: () => applyPeer(item.pluginId, item.deviceId) },
                              t('applyFromPeer'),
                            )
                          : null,
                        item.packagePending
                          ? h(
                              'button',
                              { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => installPackage(item.pluginId, item.deviceId) },
                              t('installPackage'),
                            )
                          : null,
                      ),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'lsync-modal-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy), onClick: applyAll },
                    t('applyAll'),
                  ),
                  h('button', { type: 'button', className: 'lsync-btn', onClick: dismissAll }, t('later')),
                ),
              ),
            )
          : null,
      )
    }

    function StatusPanel({ t, status }) {
      const agent = status.agent ?? {}
      return h(
        'div',
        { className: 'lsync-section' },
        h('div', { className: 'lsync-section-head' }, h('h3', { className: 'lsync-section-title' }, t('sectionStatus'))),
        h(
          'div',
          { className: 'lsync-card' },
          h(
            'dl',
            { className: 'lsync-facts' },
            h('div', null, h('dt', null, t('deviceName')), h('dd', null, agent.deviceName || '—')),
            h('div', null, h('dt', null, t('latency')), h('dd', null, agent.latencyMs == null ? '—' : `${agent.latencyMs} ms`)),
            h('div', null, h('dt', null, t('sectionSync')), h('dd', null, agent.syncing ? t('syncing') : t('syncIdle'))),
            h('div', null, h('dt', null, t('syncRoot')), h('dd', { className: 'lsync-mono' }, agent.syncRoot || '—')),
            h(
              'div',
              null,
              h('dt', null, t('lingshuRoot')),
              h('dd', { className: 'lsync-mono' }, agent.lingshu?.configuredRoot || t('notConfigured')),
            ),
          ),
          agent.lastError ? h('div', { className: 'lsync-error' }, agent.lastError) : null,
          h(LogsDetails, { t, logs: agent.logs }),
        ),
      )
    }

    function Section({ t }) {
      const [status, setStatus] = useState(null)
      const [error, setError] = useState('')
      const [actionError, setActionError] = useState('')
      const [refreshTick, setRefreshTick] = useState(0)
      const pollSeq = useRef(0)
      const localRev = useRef(0)

      useEffect(() => {
        let alive = true
        const load = async () => {
          const seq = ++pollSeq.current
          const revAtStart = localRev.current
          try {
            const payload = await request('/api/plugin/status')
            if (!alive || seq !== pollSeq.current || revAtStart !== localRev.current) return
            if (payload.ok) {
              setStatus(payload)
              setError('')
            } else {
              setError(payload.error || '加载失败')
            }
          } catch (loadError) {
            if (alive && seq === pollSeq.current && revAtStart === localRev.current) {
              setError(loadError.message)
            }
          }
        }
        load()
        const timer = setInterval(load, 2000)
        return () => {
          alive = false
          pollSeq.current += 1
          clearInterval(timer)
        }
      }, [refreshTick])

      const beginLocalChange = () => {
        localRev.current += 1
      }

      const updatePluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync', {
          method: 'PUT',
          body: JSON.stringify(body),
        })
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.pluginSync
      }

      const applyPluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/apply', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.result
      }

      const resetPluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/reset', {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        })
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.pluginSync
      }

      const applyPluginPackage = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/apply-package', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.result
      }

      const retryRefresh = () => {
        setError('')
        setRefreshTick((value) => value + 1)
      }
      const refreshError = error
        ? h(
            'div',
            { className: 'lsync-banner', role: 'alert' },
            h('span', { className: 'lsync-error' }, t('statusRefreshFailed').replace('{error}', error)),
            h('button', { type: 'button', className: 'lsync-btn subtle', onClick: retryRefresh }, t('retry')),
          )
        : null
      const actionBanner = actionError
        ? h(
            'div',
            { className: 'lsync-banner', role: 'alert' },
            h('span', { className: 'lsync-error' }, actionError),
            h(
              'button',
              { type: 'button', className: 'lsync-btn subtle', onClick: () => setActionError('') },
              t('close'),
            ),
          )
        : null
      if (!status) {
        return h(
          'div',
          null,
          h('style', null, STYLES),
          h(
            'div',
            { className: 'lsync-root' },
            actionBanner,
            refreshError ?? h('div', { className: 'lsync-meta' }, t('loading')),
          ),
        )
      }
      const agent = status.agent ?? {}
      const devices = status.devices ?? []
      const showOnboarding = status.onboarding?.completed !== true
      const finishOnboarding = (next) => {
        beginLocalChange()
        setStatus((current) => (current ? { ...current, onboarding: next } : current))
      }
      const restartOnboarding = async () => {
        beginLocalChange()
        try {
          const payload = await request('/api/plugin/onboarding', {
            method: 'PUT',
            body: JSON.stringify({ ...(status.onboarding ?? {}), completed: false }),
          })
          setActionError('')
          finishOnboarding(payload.onboarding)
        } catch (restartError) {
          setActionError(restartError.message)
        }
      }
      if (showOnboarding) {
        return h(
          'div',
          null,
          h('style', null, STYLES),
          h(
            'div',
            { className: 'lsync-root' },
            actionBanner,
            refreshError,
            h(OnboardingCard, { t, status, onFinish: finishOnboarding }),
          ),
        )
      }
      return h(
        'div',
        null,
        h('style', null, STYLES),
        h(
          'div',
          { className: 'lsync-root' },
          actionBanner,
          refreshError,
          h(PluginSyncPanel, {
            t,
            sync: status.pluginSync,
            onUpdate: updatePluginSync,
            onApply: applyPluginSync,
            onApplyPackage: applyPluginPackage,
            onReset: resetPluginSync,
          }),
          h(ConnectPanel, { t, status }),
          h(
            'header',
            { className: 'lsync-header' },
            h('p', { className: 'lsync-sub' }, t('topologyHint')),
            h(
              'div',
              { className: 'lsync-badges' },
              h('span', { className: statusPillClass(agent.status) }, `${t('statusLabel')}：${agent.statusLabel || t('idle')}`),
              h('span', { className: 'lsync-pill' }, t('deviceCount').replace('{n}', String(devices.length))),
              h('span', { className: 'lsync-pill' }, t('peerCount').replace('{n}', String(agent.peerCount ?? 0))),
              h('button', { className: 'lsync-btn subtle', type: 'button', onClick: restartOnboarding }, t('onboardRestart')),
            ),
          ),
          h(StatusPanel, { t, status }),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'lingshu-sync: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('plugins.tab', () =>
          ctx.slots.register(
            {
              name: 'plugins.tab',
              id: 'dsh-sync',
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
