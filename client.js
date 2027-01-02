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
      topologyHint: '每台设备都可以生成配对链接，也可以接入其他设备：一台核心 + 多台设备即中心化，设备两两互连即去中心化。',
      createLead: '选择连接模式并填写参数，生成一次性配对链接，供其他设备粘贴接入。',
      joinLead: '填写设备名称并粘贴核心端的配对链接，即可接入；默认同时检测并配置灵枢。',
      modeTitle: '连接模式',
      modeHint: '先选连接模式，再填写对应参数。',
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
      generate: '生成配对链接',
      regenerate: '重新生成',
      saveParams: '保存参数',
      saved: '参数已保存',
      pairingTitle: '一次性配对链接',
      pairingHint: '另一台设备在「连接与配对 → 输入连接」中粘贴；配对成功后立即失效。',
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
      colOnline: '上线时间',
      colMode: '连接模式',
      colStatus: '连接状态',
      colLatency: '延迟',
      colActions: '操作',
      alias: '备注名',
      aliasEdit: '备注',
      aliasPlaceholder: '例如：家里的电脑',
      aliasEditHint: '设置这个设备在来源里显示的名字',
      aliasHelp: '留空则显示设备名称',
      save: '保存',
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
      noPeers: '尚未接入任何对端',
      noPeersHint: '在核心端生成配对链接，然后粘贴到这里。',
      latency: '延迟',
      syncRoot: '同步目录',
      lingshuRoot: '灵枢记忆根',
      logsToggle: '运行日志',
      noLogs: '暂无日志。',
      idle: '未连接',
      connected: '已连接',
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
      connectedSuccess: '连接成功，正在开始同步',
      coreAddressIgnored: '已粘贴完整配对链接，将使用链接内的核心地址；此输入不会生效。',
      installableTitle: '可安装的缺失插件',
      installableHint: '以下插件由其他设备发布、本机尚未安装。安装后需要重启 DSH 才会加载。',
      installFromPeer: '安装',
      installableDone: '已安装 {plugin}，重启 DSH 后生效',
      pendingRestartTitle: '待重启生效',
      pendingRestartHint: '以下插件已安装或更新，重启 DSH 后才会加载：',
      pendingRestartAck: '我已重启，确认',
      pendingRestartAckDone: '已确认重启',
      reconnected: '已重新连接',
      disconnected: '已断开',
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
      resetAll: '重置全部选择',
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
      onboardInstallingWait: '正在安装灵枢，完成后会自动继续检测…',
      onboardInstallStale: '上次安装未完成或已超时，请重新检测或重试安装',
      onboardInstallRecovered: '检测到灵枢已安装，已按成功处理',
      onboardSkipInstall: '跳过安装，仅连接',
      onboardConnectTitle: '建立连接',
      onboardConnectHint: '选择这台设备作为核心，还是接入其他设备。',
      onboardConnectedHint: '已连接设备，首次记忆同步会在后台开始。',
      onboardNotConnectedHint: '还没有连接设备：可以先创建配对链接，稍后在其他设备上接入。',
      onboardCreate: '作为核心',
      onboardJoin: '接入设备',
      onboardRestart: '重置引导',
      sectionConnect: '连接与配对',
      createConnection: '创建连接',
      joinConnection: '输入连接',
      sectionPlugins: '插件同步',
      fieldsCount: '{n} 个同步项',
      packageEnabled: '代码包',
      show: '展开',
      hide: '收起',
      edit: '展开设置',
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
        '逐个确认插件是否跨设备同步：未确认的插件不会生效；需同步的插件可勾选具体同步项，密钥类配置永不同步。',
      pluginSyncSummary: '共 {total} 个 · 需同步 {sync} · 不同步 {noSync} · 待确认 {pending}',
      pluginSyncNoService: '运行时插件配置服务不可用：只能查看清单，不能读取或应用配置。',
      pluginSettingsUnavailable: '该插件没有可编辑的运行时配置，字段与保存已禁用。',
      pluginSyncEmpty: '尚未发现可管理的插件。',
      pluginSyncEmptyThirdParty: '没有需要同步的第三方插件。',
      categoryBuiltin: 'DSH 自带',
      categoryNoSync: '不同步',
      categorySync: '需同步',
      categoryPending: '待确认',
      pendingReason: '待确认：{reason}',
      pendingHint: '请确认这个插件是否需要跨设备同步。',
      markSync: '设为需同步',
      markNoSync: '设为不同步',
      saveSyncSettings: '保存同步设置',
      syncSaved: '同步设置已保存',
      syncField: '同步此项',
      selectAllFields: '全选',
      clearAllFields: '全不选',
      useCurrentValue: '用当前值',
      clearSaved: '清除保存值',
      savedValue: '已保存值',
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
      credentialReady: '本机已配置该凭据，勾选后参与同步',
      credentialMissing: '本机未配置该凭据，勾选后等待其他设备提供',
      muteStateEmpty: '当前没有静音记录',
      credentialSyncHint: '凭据与静音状态会写入插件发布文档，并随灵枢记忆同步到服务器；界面只显示是否配置，不返回明文。',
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
      newPlugin: '新插件',
      updateFields: '{n} 个同步项',
      updatePackage: '代码包更新',
      publishedAt: '更新于',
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
      sectionSkills: 'Skill 同步',
      skillSyncHint: '在各设备间同步 Skill 声明与内容：选择本机位置，逐项确认应用或移除。',
      skillSite: '本机位置',
      skillSiteServer: '服务器',
      skillSiteLocal: '本地',
      skillRoot: 'Skill 目录',
      skillSummary: '共 {total} 个 · 已应用 {applied} · 待应用 {pendingApply} · 待移除 {pendingRemove} · 冲突 {conflicts} · 缺内容 {missing}',
      skillMode: '模式',
      skillModeNone: '未声明',
      skillModeServer: '仅服务器',
      skillModeLocal: '仅本地',
      skillModeBoth: '两端',
      skillModeOff: '关闭',
      skillStatusApplied: '已应用',
      skillStatusPendingApply: '待应用',
      skillStatusPendingRemove: '待移除',
      skillStatusConflict: '内容冲突',
      skillStatusMissing: '缺内容',
      skillStatusIdle: '未声明',
      skillApply: '应用',
      skillRemove: '移除',
      skillConfirmRemove: '确认移除',
      skillApplyAll: '全部应用',
      skillRescan: '重新扫描',
      skillResetDecls: '重置声明',
      skillConfirmReset: '确认重置',
      skillNoRows: '还没有 Skill 声明。',
      skillNoRowsHint: '在其他设备上发布 Skill 后，这里会出现待同步的条目。',
      skillPeers: '对端设备',
      skillNoPeers: '还没有对端发布 Skill。',
      skillPeerMeta: '{skills} 个 Skill · {decls} 条声明',
      skillSourceDevice: '来源设备',
      skillConflictHint: '多个来源内容不一致；选择来源设备后强制应用。',
      skillApplyDone: '已应用 {n} 个 Skill',
      skillRemoveDone: '已移除 {n} 个 Skill',
      skillRemoveFailed: '移除失败',
      skillResetDone: '声明已重置',
      skillScanDone: '扫描完成',

      identityUnnamed: '未命名设备',
      identityUnknownPlatform: '未知平台',
      navLabel: 'dsh同步分区',
      connectAction: '连接设备',
      pluginLoading: '正在加载插件清单…',
      pluginLoadingHint: '读取本机插件与同步设置。',
      pluginSearchPlaceholder: '搜索插件名、来源或版本…',
      pluginSearchClear: '清除搜索',
      pluginFilterAll: '全部',
      pluginListEmpty: '没有匹配的插件',
      pluginListEmptyHint: '试试清除搜索或切换分类。',
      pluginClearFilters: '清除筛选',
      pluginSettingsError: '读取运行时插件配置失败：{error}',
      pluginBusyHint: '正在处理，请稍候…',
      pluginFieldDisabledHint: '先勾选左上角复选框，才能编辑该项的值。',
      pluginCategoryLabel: '插件分类',
      pendingUpdatesTitle: '待确认更新',
      pluginBuiltinEmpty: '没有可同步设置的自带插件。',
      pluginPackageToggle: '发布插件代码包',
      skillLoading: '正在加载 Skill 状态…',
      skillSiteBadge: '本机位置：{site}',
      skillModeStatsLabel: '模式统计',
      skillApplyHere: '应用到本机',
      skillInstalledHint: '已落地到本机',
      skillNotEffectiveHint: '当前模式与本机位置不匹配，不会应用。',
      skillMissingHint: '缺少内容，无法应用。',
      skillHashLabel: '内容指纹',
      skillDeclaredBy: '声明设备',
      skillAppliedAt: '应用于 {time}',
      skillToolbarLabel: '批量操作',
      skillBusyWorking: '正在处理…',
    }

    const en = {
      title: 'dsh sync',
      loading: 'Loading…',
      topologyHint: 'Any device can be a core or a joiner: one core with many devices is centralized; devices joining each other form a decentralized mesh.',
      createLead: 'Pick a connection mode, fill in its parameters, and create a one-time pairing link for other devices to paste.',
      joinLead: 'Enter a device name and paste the pairing link from the core device to join; Lingshu is detected and configured by default.',
      modeTitle: 'Connection mode',
      modeHint: 'Pick a connection mode first, then fill in its parameters.',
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
      generate: 'Create pairing link',
      regenerate: 'Regenerate',
      saveParams: 'Save parameters',
      saved: 'Parameters saved',
      pairingTitle: 'One-time pairing link',
      pairingHint: 'Paste it on another device under Connection & pairing → Enter connection; it becomes invalid after the first pairing.',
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
      colOnline: 'Online since',
      colMode: 'Mode',
      colStatus: 'Status',
      colLatency: 'Latency',
      colActions: '',
      alias: 'Alias',
      aliasEdit: 'Alias',
      aliasPlaceholder: 'e.g. Home PC',
      aliasEditHint: 'Name this device shows as a source',
      aliasHelp: 'Leave empty to use the device name',
      save: 'Save',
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
      noPeers: 'No peers joined yet',
      noPeersHint: 'Create a pairing link on a core device, then paste it here.',
      latency: 'Latency',
      syncRoot: 'Sync directory',
      lingshuRoot: 'Lingshu memory root',
      logsToggle: 'Runtime logs',
      noLogs: 'No logs yet.',
      idle: 'Not connected',
      connected: 'Connected',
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
      connectedSuccess: 'Connected; sync is starting',
      coreAddressIgnored:
        'A full pairing link is pasted; its built-in address is used and this input is ignored.',
      installableTitle: 'Missing plugins available to install',
      installableHint:
        'These plugins were published by other devices but are not installed here. Restart DSH after installing to load them.',
      installFromPeer: 'Install',
      installableDone: 'Installed {plugin}; restart DSH to load it',
      pendingRestartTitle: 'Restart pending',
      pendingRestartHint: 'These plugins were installed or updated; restart DSH to load them:',
      pendingRestartAck: 'I restarted — acknowledge',
      pendingRestartAckDone: 'Restart acknowledged',
      reconnected: 'Reconnected',
      disconnected: 'Disconnected',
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
      resetAll: 'Reset all choices',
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
      onboardInstallingWait: 'Installing Lingshu; detection resumes automatically when it finishes…',
      onboardInstallStale: 'The previous install did not finish in time; check again or retry the install.',
      onboardInstallRecovered: 'Lingshu was detected; the install is treated as successful.',
      onboardSkipInstall: 'Skip installation, just connect',
      onboardConnectTitle: 'Connect',
      onboardConnectHint: 'Choose whether this device is the core or joins another device.',
      onboardConnectedHint: 'Device connected; the first memory sync starts in the background.',
      onboardNotConnectedHint: 'No device connected yet — you can create a pairing link and join from another device later.',
      onboardCreate: 'As core',
      onboardJoin: 'Join device',
      onboardRestart: 'Reset setup',
      sectionConnect: 'Connection & pairing',
      createConnection: 'Create connection',
      joinConnection: 'Enter connection',
      sectionPlugins: 'Plugin sync',
      fieldsCount: '{n} field(s)',
      packageEnabled: 'Code package',
      show: 'Expand',
      hide: 'Collapse',
      edit: 'Edit settings',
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
        'Confirm each plugin one by one: unconfirmed plugins never sync. Plugins marked for sync expose per-field toggles; secret values are never synced.',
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
      pendingReason: 'Pending: {reason}',
      pendingHint: 'Confirm whether this plugin should sync across devices.',
      markSync: 'Mark as sync',
      markNoSync: 'Mark as no-sync',
      saveSyncSettings: 'Save sync settings',
      syncSaved: 'Sync settings saved',
      syncField: 'Sync this field',
      selectAllFields: 'Select all',
      clearAllFields: 'Clear all',
      useCurrentValue: 'Use current',
      clearSaved: 'Clear saved',
      savedValue: 'Saved value',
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
      credentialReady: 'Configured on this device; check to sync it',
      credentialMissing: 'Not configured here; check to receive it from another device',
      muteStateEmpty: 'No mute state yet',
      credentialSyncHint: 'Credentials and mute state are written to the plugin publish document and synced with Lingshu memory to the server; the UI only reports presence, never plaintext.',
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
      newPlugin: 'New plugin',
      updateFields: '{n} synced field(s)',
      updatePackage: 'Code package update',
      publishedAt: 'Updated',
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
      sectionSkills: 'Skill sync',
      skillSyncHint: 'Sync Skill declarations and content across devices: pick this device’s location, then apply or remove each item.',
      skillSite: 'This device',
      skillSiteServer: 'Server',
      skillSiteLocal: 'Local',
      skillRoot: 'Skill root',
      skillSummary: '{total} total · {applied} applied · {pendingApply} to apply · {pendingRemove} to remove · {conflicts} conflicts · {missing} missing',
      skillMode: 'Mode',
      skillModeNone: 'Undeclared',
      skillModeServer: 'Server only',
      skillModeLocal: 'Local only',
      skillModeBoth: 'Both',
      skillModeOff: 'Off',
      skillStatusApplied: 'Applied',
      skillStatusPendingApply: 'Pending apply',
      skillStatusPendingRemove: 'Pending remove',
      skillStatusConflict: 'Content conflict',
      skillStatusMissing: 'Missing content',
      skillStatusIdle: 'Undeclared',
      skillApply: 'Apply',
      skillRemove: 'Remove',
      skillConfirmRemove: 'Confirm removal',
      skillApplyAll: 'Apply all',
      skillRescan: 'Rescan',
      skillResetDecls: 'Reset declarations',
      skillConfirmReset: 'Confirm reset',
      skillNoRows: 'No Skill declarations yet.',
      skillNoRowsHint: 'Skills published by other devices will appear here.',
      skillPeers: 'Peer devices',
      skillNoPeers: 'No peer has published Skills yet.',
      skillPeerMeta: '{skills} Skills · {decls} declarations',
      skillSourceDevice: 'Source device',
      skillConflictHint: 'Sources disagree on content; pick a source device to force-apply.',
      skillApplyDone: 'Applied {n} Skill(s)',
      skillRemoveDone: 'Removed {n} Skill(s)',
      skillRemoveFailed: 'Removal failed',
      skillResetDone: 'Declarations reset',
      skillScanDone: 'Scan complete',

      identityUnnamed: 'Unnamed device',
      identityUnknownPlatform: 'Unknown platform',
      navLabel: 'dsh sync sections',
      connectAction: 'Connect device',
      pluginLoading: 'Loading plugin inventory…',
      pluginLoadingHint: 'Reading local plugins and sync settings.',
      pluginSearchPlaceholder: 'Search plugins by name, source, or version…',
      pluginSearchClear: 'Clear search',
      pluginFilterAll: 'All',
      pluginListEmpty: 'No matching plugins',
      pluginListEmptyHint: 'Try clearing the search or switching category.',
      pluginClearFilters: 'Clear filters',
      pluginSettingsError: 'Failed to read runtime plugin settings: {error}',
      pluginBusyHint: 'Working, please wait…',
      pluginFieldDisabledHint: 'Tick the checkbox at the top left before editing this value.',
      pluginCategoryLabel: 'Plugin category',
      pendingUpdatesTitle: 'Pending updates',
      pluginBuiltinEmpty: 'No built-in plugin exposes syncable settings.',
      pluginPackageToggle: 'Publish plugin code package',
      skillLoading: 'Loading Skill status…',
      skillSiteBadge: 'This device: {site}',
      skillModeStatsLabel: 'Mode stats',
      skillApplyHere: 'Apply here',
      skillInstalledHint: 'Installed on this device',
      skillNotEffectiveHint: 'The mode does not match this device location; nothing is applied.',
      skillMissingHint: 'Content is missing; cannot apply.',
      skillHashLabel: 'Content hash',
      skillDeclaredBy: 'Declared by',
      skillAppliedAt: 'applied {time}',
      skillToolbarLabel: 'Bulk actions',
      skillBusyWorking: 'Working…',
    }

    const STYLES = `

      .lsync-root {
        --lsync-radius: 10px;
        --lsync-radius-sm: 8px;
        --lsync-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
        display: grid;
        gap: 16px;
        width: 100%;
        max-width: 1120px;
        margin: 0 auto;
        padding: 4px 0 28px;
        color: var(--dsw-alias-label-primary);
        font-size: 13px;
        line-height: 1.5;
      }
      .lsync-root *,
      .lsync-root *::before,
      .lsync-root *::after { box-sizing: border-box; }
      .lsync-root [hidden] { display: none !important; }
      .lsync-root button,
      .lsync-root input,
      .lsync-root select,
      .lsync-root textarea { font: inherit; }
      .lsync-root button:focus-visible,
      .lsync-root input:focus-visible,
      .lsync-root select:focus-visible,
      .lsync-root textarea:focus-visible,
      .lsync-root a:focus-visible,
      .lsync-root summary:focus-visible,
      .lsync-root [tabindex]:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: 2px;
      }
      .lsync-sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
        border: 0;
      }

      /* ---------- 顶部身份栏与分段导航 ---------- */
      .lsync-identity {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
        padding: 14px 16px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1);
        box-shadow: var(--lsync-shadow);
      }
      .lsync-identity-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .lsync-identity-mark {
        width: 40px;
        height: 40px;
        flex: none;
        display: grid;
        place-items: center;
        border-radius: 12px;
        color: var(--dsw-alias-brand-primary);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 25%, transparent);
      }
      .lsync-identity-text { min-width: 0; display: grid; gap: 3px; }
      .lsync-identity-name { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: .1px; }
      .lsync-identity-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        min-width: 0;
      }
      .lsync-identity-meta > span { overflow-wrap: anywhere; }
      .lsync-identity-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .lsync-sep { opacity: .45; }

      .lsync-tabs {
        display: flex;
        gap: 4px;
        padding: 4px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1);
        overflow-x: auto;
        scrollbar-width: thin;
      }
      .lsync-tab {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 8px 12px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        font-weight: 550;
        white-space: nowrap;
        cursor: pointer;
        transition: background .15s ease, color .15s ease;
      }
      .lsync-tab:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .lsync-tab[data-active="true"] {
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-primary);
        box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
      }
      .lsync-tab-count {
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        display: inline-grid;
        place-items: center;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
        font-weight: 600;
      }
      .lsync-tab[data-active="true"] .lsync-tab-count {
        color: var(--dsw-alias-brand-primary);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
      }
      .lsync-views { display: grid; gap: 16px; }
      .lsync-view { display: grid; gap: 12px; min-width: 0; }

      /* ---------- 通用区块 / 卡片 ---------- */
      .lsync-section { display: grid; gap: 12px; min-width: 0; }
      .lsync-section-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .lsync-section-head-main { display: grid; gap: 3px; min-width: 0; }
      .lsync-section-title { font-size: 14.5px; font-weight: 650; margin: 0; }
      .lsync-section-note { color: var(--dsw-alias-label-secondary); font-size: 12px; margin: 0; }
      .lsync-panel { display: grid; gap: 16px; min-width: 0; }
      .lsync-card {
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        padding: 16px;
        background: var(--dsw-alias-bg-layer-1);
        display: grid;
        gap: 12px;
        min-width: 0;
        box-shadow: var(--lsync-shadow);
      }
      .lsync-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }
      .lsync-card-title { font-size: 14px; font-weight: 600; margin: 0; display: flex; align-items: center; gap: 8px; }
      .lsync-step {
        display: inline-grid;
        place-items: center;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        font-size: 11px;
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-secondary);
        flex: none;
      }
      .lsync-hint { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0; }
      .lsync-warn { color: var(--dsw-alias-state-warn-primary); font-size: 12.5px; margin: 0; }
      .lsync-error { color: var(--dsw-alias-state-error-primary); font-size: 12.5px; white-space: pre-wrap; margin: 0; overflow-wrap: anywhere; }
      .lsync-meta { color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; }
      .lsync-divider { height: 1px; background: var(--dsw-alias-border-l1); border: 0; margin: 2px 0; }

      /* ---------- 按钮 / 输入 ---------- */
      .lsync-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .lsync-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 30px;
        font-size: 12.5px;
        border-radius: var(--lsync-radius-sm);
        padding: 6px 12px;
        cursor: pointer;
        border: 1px solid var(--dsw-alias-border-l1);
        background: transparent;
        color: var(--dsw-alias-label-primary);
        white-space: nowrap;
        transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease;
      }
      .lsync-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .lsync-btn:disabled { opacity: .5; cursor: not-allowed; }
      .lsync-btn.primary {
        background: var(--dsw-alias-brand-primary);
        border-color: var(--dsw-alias-brand-primary);
        color: var(--dsw-alias-bg-base);
        font-weight: 600;
      }
      .lsync-btn.primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: .92; }
      .lsync-btn.subtle { color: var(--dsw-alias-label-secondary); }
      .lsync-btn.subtle:hover:not(:disabled) { color: var(--dsw-alias-label-primary); }
      .lsync-btn.danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent); }
      .lsync-btn.danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
      .lsync-btn.danger-text { color: var(--dsw-alias-state-error-primary); }
      .lsync-icon-btn {
        display: inline-grid;
        place-items: center;
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: var(--lsync-radius-sm);
        border: 1px solid transparent;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
      }
      .lsync-icon-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .lsync-icon-btn:disabled { opacity: .5; cursor: not-allowed; }
      .lsync-field { display: grid; gap: 4px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); min-width: 0; }
      .lsync-field input,
      .lsync-field select,
      .lsync-field textarea {
        font: inherit;
        width: 100%;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        padding: 7px 9px;
        outline: none;
      }
      .lsync-field input:focus,
      .lsync-field select:focus,
      .lsync-field textarea:focus { border-color: var(--dsw-alias-brand-primary); }
      .lsync-field input:disabled,
      .lsync-field select:disabled,
      .lsync-field textarea:disabled { opacity: .55; cursor: not-allowed; }
      .lsync-field input[type="checkbox"] { width: auto; accent-color: var(--dsw-alias-brand-primary); }
      .lsync-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .lsync-link { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .lsync-link input {
        flex: 1;
        min-width: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        padding: 8px 10px;
      }
      .lsync-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 18px; letter-spacing: 2px; color: var(--dsw-alias-brand-primary); }

      /* ---------- 分段控件 ---------- */
      .lsync-seg {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 9px;
        background: var(--dsw-alias-bg-base);
        max-width: 100%;
      }
      .lsync-seg-item {
        border: 0;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        padding: 5px 9px;
        border-radius: 7px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        transition: background .15s ease, color .15s ease;
      }
      .lsync-seg-item:hover:not(:disabled):not([aria-checked="true"]) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .lsync-seg-item[aria-checked="true"] {
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-primary);
        font-weight: 600;
        box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
      }
      .lsync-seg-item:disabled { opacity: .5; cursor: not-allowed; }
      .lsync-seg-count { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
      .lsync-seg-item[data-tone="sync"][aria-checked="true"] { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
      .lsync-seg-item[data-tone="pending"][aria-checked="true"] { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
      .lsync-seg-item[data-tone="no-sync"][aria-checked="true"] { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
      .lsync-seg-item[data-tone="builtin"][aria-checked="true"] { color: var(--dsw-alias-label-secondary); }
      .lsync-seg-item[data-tone="server"][aria-checked="true"] { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
      .lsync-seg-item[data-tone="local"][aria-checked="true"] { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }

      /* ---------- 统计 chip ---------- */
      .lsync-stat-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .lsync-stat {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 6px 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease;
      }
      .lsync-stat:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .lsync-stat[data-active="true"] { border-color: currentColor; background: color-mix(in srgb, currentColor 10%, transparent); color: var(--dsw-alias-label-primary); }
      .lsync-stat-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
      .lsync-stat-count { font-weight: 650; color: var(--dsw-alias-label-primary); }
      .lsync-stat[data-tone="sync"] .lsync-stat-dot { background: var(--dsw-alias-state-success-primary); }
      .lsync-stat[data-tone="pending"] .lsync-stat-dot { background: var(--dsw-alias-state-error-primary); }
      .lsync-stat[data-tone="no-sync"] .lsync-stat-dot { background: var(--dsw-alias-state-warn-primary); }
      .lsync-stat[data-tone="builtin"] .lsync-stat-dot { background: var(--dsw-alias-label-secondary); }
      .lsync-stat[data-tone="sync"][data-active="true"] { color: var(--dsw-alias-state-success-primary); }
      .lsync-stat[data-tone="pending"][data-active="true"] { color: var(--dsw-alias-state-error-primary); }
      .lsync-stat[data-tone="no-sync"][data-active="true"] { color: var(--dsw-alias-state-warn-primary); }

      /* ---------- 徽章 ---------- */
      .lsync-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--dsw-alias-border-l1);
        color: var(--dsw-alias-label-secondary);
        background: var(--dsw-alias-bg-base);
        white-space: nowrap;
        max-width: 100%;
      }
      .lsync-badge-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
      .lsync-badge.builtin { color: var(--dsw-alias-label-secondary); }
      .lsync-badge.no-sync { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
      .lsync-badge.sync { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
      .lsync-badge.pending { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
      .lsync-badge.skill-applied { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
      .lsync-badge.skill-pending { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
      .lsync-badge.skill-conflict { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
      .lsync-badge.skill-missing { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
      .lsync-badge.skill-idle { color: var(--dsw-alias-label-secondary); }

      .lsync-pill {
        font-size: 12px;
        padding: 3px 10px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-secondary);
        white-space: nowrap;
      }
      .lsync-pill.connected { color: var(--dsw-alias-state-success-primary); }
      .lsync-pill.configured { color: var(--dsw-alias-state-warn-primary); }
      .lsync-pill.error { color: var(--dsw-alias-state-error-primary); }
      .lsync-badges { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

      /* ---------- 提示条 ---------- */
      .lsync-notice {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 9px 12px;
        border-radius: var(--lsync-radius-sm);
        border: 1px solid var(--dsw-alias-border-l1);
        background: var(--dsw-alias-bg-layer-1);
        font-size: 12.5px;
        color: var(--dsw-alias-label-secondary);
      }
      .lsync-notice[data-tone="error"] {
        color: var(--dsw-alias-state-error-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
      }
      .lsync-notice[data-tone="warn"] {
        color: var(--dsw-alias-state-warn-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
      }
      .lsync-notice[data-tone="success"] {
        color: var(--dsw-alias-state-success-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, var(--dsw-alias-bg-layer-1));
      }
      .lsync-notice-icon { flex: none; margin-top: 1px; }
      .lsync-notice-text { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .lsync-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        padding: 9px 12px;
        background: var(--dsw-alias-bg-layer-1);
        font-size: 12.5px;
      }

      /* ---------- 工具栏 / 搜索 ---------- */
      .lsync-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .lsync-toolbar-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .lsync-search {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 8px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-secondary);
        flex: 1 1 240px;
        min-width: min(280px, 100%);
        transition: border-color .15s ease;
      }
      .lsync-search:focus-within { border-color: var(--dsw-alias-brand-primary); }
      .lsync-search input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: 0;
        background: transparent;
        color: var(--dsw-alias-label-primary);
        font-size: 12.5px;
        padding: 8px 0;
      }
      .lsync-search-clear {
        border: 0;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
        padding: 2px;
        border-radius: 4px;
        display: inline-grid;
        place-items: center;
      }
      .lsync-search-clear:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }

      /* ---------- 插件卡片 ---------- */
      .lsync-plugin-list { display: grid; gap: 10px; min-width: 0; }
      .lsync-plugin-card {
        position: relative;
        display: grid;
        grid-template-columns: 3px minmax(0, 1fr);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        background: var(--dsw-alias-bg-layer-1);
        box-shadow: var(--lsync-shadow);
        overflow: hidden;
        transition: border-color .15s ease;
      }
      .lsync-plugin-card:hover { border-color: var(--dsw-alias-border-l2); }
      .lsync-plugin-rail { background: var(--dsw-alias-label-secondary); }
      .lsync-plugin-card[data-category="sync"] .lsync-plugin-rail { background: var(--dsw-alias-state-success-primary); }
      .lsync-plugin-card[data-category="pending"] .lsync-plugin-rail { background: var(--dsw-alias-state-error-primary); }
      .lsync-plugin-card[data-category="no-sync"] .lsync-plugin-rail { background: var(--dsw-alias-state-warn-primary); }
      .lsync-plugin-card[data-category="builtin"] .lsync-plugin-rail { background: var(--dsw-alias-border-l2); }
      .lsync-plugin-card-main { padding: 12px 14px; display: grid; gap: 10px; min-width: 0; }
      .lsync-plugin-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .lsync-plugin-title-wrap { min-width: 0; display: grid; gap: 4px; flex: 1 1 260px; }
      .lsync-plugin-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .lsync-plugin-title { margin: 0; font-size: 13.5px; font-weight: 650; overflow-wrap: anywhere; }
      .lsync-version { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .lsync-source {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 7px;
        border-radius: 999px;
        border: 1px solid var(--dsw-alias-border-l1);
        font-size: 10.5px;
        color: var(--dsw-alias-label-secondary);
        background: var(--dsw-alias-bg-base);
        white-space: nowrap;
      }
      .lsync-source[data-source="npm"],
      .lsync-source[data-source="github"],
      .lsync-source[data-source="remote"] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent); }
      .lsync-source[data-source="local"] { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent); }
      .lsync-plugin-meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-plugin-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .lsync-plugin-body { display: grid; gap: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }
      .lsync-plugin-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-plugin.compact { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px; }
      .lsync-plugin-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .lsync-plugin-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
      .lsync-sync-item { display: grid; gap: 6px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--lsync-radius-sm); background: var(--dsw-alias-bg-base); }
      .lsync-sync-enable { font-size: 12.5px; color: var(--dsw-alias-label-primary); cursor: pointer; }
      .lsync-sync-value { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .lsync-sync-value .lsync-field { flex: 1; min-width: 140px; }
      .lsync-secret { color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
      .lsync-pending { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; color: var(--dsw-alias-state-warn-primary); font-size: 12.5px; }

      .lsync-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .lsync-field-card {
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        padding: 10px;
        display: grid;
        gap: 8px;
        background: var(--dsw-alias-bg-base);
        min-width: 0;
      }
      .lsync-field-card[data-enabled="true"] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, var(--dsw-alias-border-l1)); }
      .lsync-field-card[data-enabled="false"] .lsync-field-value { opacity: .62; }
      .lsync-field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .lsync-field-title { display: flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 550; min-width: 0; }
      .lsync-field-title > span:last-child { overflow: hidden; text-overflow: ellipsis; }
      .lsync-field-value { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .lsync-field-value .lsync-field { flex: 1; min-width: 120px; }
      .lsync-field-actions { display: flex; gap: 4px; flex-wrap: wrap; }

      .lsync-switch { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 12.5px; color: var(--dsw-alias-label-secondary); position: relative; }
      .lsync-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
      .lsync-switch-track {
        width: 32px;
        height: 18px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        border: 1px solid var(--dsw-alias-border-l1);
        position: relative;
        transition: background .15s ease, border-color .15s ease;
        flex: none;
      }
      .lsync-switch-thumb {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--dsw-alias-label-secondary);
        transition: transform .15s ease, background .15s ease;
      }
      .lsync-switch input:checked + .lsync-switch-track {
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent);
        border-color: var(--dsw-alias-brand-primary);
      }
      .lsync-switch input:checked + .lsync-switch-track .lsync-switch-thumb {
        transform: translateX(14px);
        background: var(--dsw-alias-brand-primary);
      }
      .lsync-switch input:focus-visible + .lsync-switch-track { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .lsync-switch input:disabled + .lsync-switch-track { opacity: .5; }
      .lsync-switch input:disabled ~ span { opacity: .5; }

      .lsync-subdetails { border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--lsync-radius-sm); padding: 8px 10px; background: var(--dsw-alias-bg-base); }
      .lsync-subdetails > summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-subdetails[open] > summary { margin-bottom: 8px; }

      /* ---------- 待确认更新 ---------- */
      .lsync-update-banner {
        border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1));
        border-radius: var(--lsync-radius);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
        padding: 12px 14px;
        display: grid;
        gap: 10px;
      }
      .lsync-update-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .lsync-update-title { display: flex; align-items: center; gap: 8px; font-weight: 650; font-size: 13px; color: var(--dsw-alias-state-warn-primary); }
      .lsync-installable-banner .lsync-update-title { color: var(--dsw-alias-brand-primary); }
      .lsync-restart-banner { border-color: var(--dsw-alias-state-warn-primary); }
      .lsync-update-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
      .lsync-update-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 9px 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        background: var(--dsw-alias-bg-layer-1);
      }
      .lsync-update-main { min-width: 0; display: grid; gap: 3px; }
      .lsync-update-name { font-weight: 600; font-size: 12.5px; overflow-wrap: anywhere; }
      .lsync-update-meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-update-actions { display: flex; gap: 6px; flex-wrap: wrap; }
      .lsync-update-badges { display: flex; gap: 4px; flex-wrap: wrap; }

      /* ---------- 分组 ---------- */
      .lsync-group { display: grid; gap: 8px; min-width: 0; }
      .lsync-group-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 4px 2px; }
      .lsync-group-title { font-size: 13px; font-weight: 650; margin: 0; display: flex; align-items: center; gap: 8px; }
      .lsync-group-body { display: grid; gap: 8px; min-width: 0; }
      .lsync-group-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border: 0;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        font-size: 11.5px;
        cursor: pointer;
        padding: 2px 4px;
        border-radius: 6px;
      }
      .lsync-group-toggle:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }

      /* ---------- 空 / 加载状态 ---------- */
      .lsync-empty {
        text-align: center;
        padding: 26px 16px;
        color: var(--dsw-alias-label-secondary);
        display: grid;
        gap: 6px;
        justify-items: center;
        border: 1px dashed var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        font-size: 12.5px;
      }
      .lsync-empty strong { color: var(--dsw-alias-label-primary); font-weight: 550; font-size: 13px; }
      .lsync-empty span { font-size: 12.5px; max-width: 460px; }
      .lsync-empty-icon { color: var(--dsw-alias-label-secondary); opacity: .7; }
      .lsync-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 28px 16px;
        border: 1px dashed var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        color: var(--dsw-alias-label-secondary);
        text-align: center;
        font-size: 12.5px;
      }
      .lsync-spinner {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid var(--dsw-alias-border-l2);
        border-top-color: var(--dsw-alias-brand-primary);
        animation: lsync-spin .8s linear infinite;
      }
      @keyframes lsync-spin { to { transform: rotate(360deg); } }

      /* ---------- 设备 / 对端 / 状态 ---------- */
      .lsync-table-wrap { overflow-x: auto; }
      .lsync-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .lsync-table th {
        text-align: left;
        font-weight: 500;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        padding: 6px 8px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        white-space: nowrap;
      }
      .lsync-table td { padding: 10px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: middle; white-space: nowrap; }
      .lsync-table tr:last-child td { border-bottom: none; }
      .lsync-cell-main { font-weight: 550; }
      .lsync-cell-sub { color: var(--dsw-alias-label-secondary); font-size: 11.5px; margin-top: 2px; }
      .lsync-alias-btn {
        margin-left: 6px;
        padding: 1px 6px;
        font-size: 11px;
        line-height: 1.5;
        vertical-align: baseline;
      }
      .lsync-alias-form { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
      .lsync-alias-input {
        width: 150px;
        max-width: 100%;
        padding: 3px 6px;
        font-size: 12px;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 6px;
      }
      .lsync-alias-input:focus { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }
      .lsync-peers { display: grid; gap: 8px; }
      .lsync-peer {
        display: flex;
        align-items: center;
        gap: 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        padding: 10px 12px;
        flex-wrap: wrap;
        background: var(--dsw-alias-bg-layer-1);
      }
      .lsync-peer-main { flex: 1; min-width: 160px; }
      .lsync-peer-name { font-size: 13px; font-weight: 550; overflow-wrap: anywhere; }
      .lsync-peer-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 2px; }
      .lsync-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; background: var(--dsw-alias-state-idle-primary); flex: none; }
      .lsync-dot.online { background: var(--dsw-alias-state-success-primary); }
      .lsync-status-online { color: var(--dsw-alias-state-success-primary); }
      .lsync-status-offline { color: var(--dsw-alias-label-secondary); }
      .lsync-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px 18px; margin: 0; }
      .lsync-facts div { display: grid; gap: 2px; min-width: 0; }
      .lsync-facts dt { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .lsync-facts dd { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
      .lsync-details { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }
      .lsync-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-logs {
        margin: 10px 0 0;
        padding: 10px 12px;
        background: var(--dsw-alias-bg-base);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius-sm);
        max-height: 220px;
        overflow: auto;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        white-space: pre-wrap;
        color: var(--dsw-alias-label-secondary);
      }
      .lsync-peer-doc { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; display: grid; gap: 6px; }
      .lsync-peer-doc:first-of-type { border-top: none; padding-top: 0; }
      .lsync-peer-plugin { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; padding: 4px 0; }
      .lsync-peer-plugin span { overflow-wrap: anywhere; }

      /* ---------- 连接与引导 ---------- */
      .lsync-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .lsync-mode {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        padding: 11px 12px;
        cursor: pointer;
        transition: border-color .15s ease, background .15s ease;
      }
      .lsync-mode:hover { background: var(--dsw-alias-bg-layer-2); }
      .lsync-mode[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
      .lsync-mode input { margin-top: 3px; accent-color: var(--dsw-alias-brand-primary); }
      .lsync-mode strong { display: block; font-size: 13.5px; }
      .lsync-mode small { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .lsync-connect-switch { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-connect-choice { min-width: 132px; }
      .lsync-connect-options { display: grid; gap: 6px; }
      .lsync-onboarding { display: grid; gap: 16px; }
      .lsync-wizard-steps { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-wizard-step {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 12.5px;
        color: var(--dsw-alias-label-secondary);
        padding: 5px 10px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
      }
      .lsync-wizard-step.active { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .lsync-wizard-step.done { color: var(--dsw-alias-state-success-primary); }
      .lsync-wizard-index { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--dsw-alias-bg-base); font-size: 11px; }
      .lsync-choices { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
      .lsync-choice {
        text-align: left;
        display: grid;
        gap: 4px;
        padding: 14px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        background: transparent;
        cursor: pointer;
        color: inherit;
        font: inherit;
      }
      .lsync-choice:hover { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
      .lsync-choice strong { font-size: 13.5px; }
      .lsync-choice span { color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .lsync-wizard-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
      .lsync-github { color: var(--dsw-alias-brand-primary); text-decoration: none; font-size: 12.5px; }
      .lsync-github:hover { text-decoration: underline; }
      .lsync-ok { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-state-success-primary); font-size: 13px; flex-wrap: wrap; }
      .lsync-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .lsync-title { font-size: 17px; font-weight: 650; margin: 0 0 4px; }
      .lsync-sub { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0; max-width: 620px; }

      /* ---------- 弹窗（保留兼容） ---------- */
      .lsync-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 60;
        display: grid;
        place-items: center;
        padding: 20px;
        background: color-mix(in srgb, var(--dsw-alias-bg-base) 65%, transparent);
        backdrop-filter: blur(2px);
      }
      .lsync-modal {
        width: min(560px, 100%);
        max-height: min(80vh, 620px);
        overflow: auto;
        display: grid;
        gap: 12px;
        padding: 18px;
        border-radius: 14px;
        border: 1px solid var(--dsw-alias-border-l2);
        background: var(--dsw-alias-bg-overlay);
      }
      .lsync-modal-title { margin: 0; font-size: 15px; font-weight: 650; }
      .lsync-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .lsync-modal-list { display: grid; gap: 8px; }
      .lsync-modal-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--lsync-radius); padding: 10px 12px; }
      .lsync-modal-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }

      /* ---------- Skill 同步 ---------- */
      .lsync-skill-overview { display: grid; gap: 12px; }
      .lsync-skill-overview-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .lsync-skill-overview-main { display: grid; gap: 6px; min-width: 0; }
      .lsync-site-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--dsw-alias-border-l1);
        font-size: 12px;
        color: var(--dsw-alias-label-secondary);
        background: var(--dsw-alias-bg-base);
        width: fit-content;
      }
      .lsync-site-badge[data-site="server"] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent); }
      .lsync-site-badge[data-site="local"] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, transparent); }
      .lsync-skill-overview-meta { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
      .lsync-mode-stats { display: flex; gap: 8px; flex-wrap: wrap; }
      .lsync-mode-stat {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        font-size: 11.5px;
        color: var(--dsw-alias-label-secondary);
      }
      .lsync-mode-stat strong { color: var(--dsw-alias-label-primary); font-weight: 650; }
      .lsync-mode-stat[data-mode="server"] { color: var(--dsw-alias-brand-primary); }
      .lsync-mode-stat[data-mode="local"] { color: var(--dsw-alias-state-success-primary); }
      .lsync-mode-stat[data-mode="both"] { color: var(--dsw-alias-state-warn-primary); }
      .lsync-mode-stat[data-mode="off"] { color: var(--dsw-alias-label-secondary); }
      .lsync-skill-list { display: grid; gap: 8px; }
      .lsync-skill-card {
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: var(--lsync-radius);
        background: var(--dsw-alias-bg-layer-1);
        padding: 12px 14px;
        display: grid;
        gap: 9px;
        box-shadow: var(--lsync-shadow);
        min-width: 0;
      }
      .lsync-skill-card[data-status="content-conflict"] { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, var(--dsw-alias-border-l1)); }
      .lsync-skill-card[data-status="pending-apply"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, var(--dsw-alias-border-l1)); }
      .lsync-skill-card[data-status="pending-remove"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1)); }
      .lsync-skill-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .lsync-skill-title-wrap { min-width: 0; display: grid; gap: 4px; flex: 1 1 260px; }
      .lsync-skill-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .lsync-skill-name { font-weight: 650; font-size: 13px; overflow-wrap: anywhere; }
      .lsync-hash {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-secondary);
      }
      .lsync-skill-meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .lsync-skill-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .lsync-skill-installed { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 11.5px; color: var(--dsw-alias-state-success-primary); }
      .lsync-skill-mode .lsync-seg-item { padding: 4px 8px; }

      /* ---------- 响应式 ---------- */
      @media (max-width: 720px) {
        .lsync-fields { grid-template-columns: 1fr; }
        .lsync-plugin-card-head { flex-direction: column; align-items: stretch; }
        .lsync-plugin-controls { justify-content: flex-start; }
        .lsync-skill-card-head { flex-direction: column; align-items: stretch; }
        .lsync-skill-controls { justify-content: flex-start; }
        .lsync-identity { align-items: flex-start; }
      }
      @media (max-width: 640px) {
        .lsync-root { gap: 12px; padding-bottom: 20px; }
        .lsync-identity { padding: 12px; }
        .lsync-identity-main { align-items: flex-start; }
        .lsync-tabs { padding: 3px; }
        .lsync-tab { padding: 7px 9px; font-size: 12px; }
        .lsync-tab-label { display: none; }
        .lsync-tab[data-active="true"] .lsync-tab-label { display: inline; }
        .lsync-card { padding: 12px; }
        .lsync-plugin-card-main { padding: 10px 12px; }
        .lsync-update-item { align-items: stretch; }
        .lsync-update-actions { justify-content: flex-start; }
        .lsync-peer { align-items: flex-start; }
        .lsync-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
        .lsync-table,
        .lsync-table tbody,
        .lsync-table tr,
        .lsync-table td { display: block; width: 100%; }
        .lsync-table tr {
          border: 1px solid var(--dsw-alias-border-l1);
          border-radius: var(--lsync-radius);
          margin-bottom: 8px;
          padding: 8px 10px;
          background: var(--dsw-alias-bg-layer-1);
        }
        .lsync-table td {
          border: none;
          padding: 4px 0;
          white-space: normal;
          display: flex;
          gap: 8px;
          justify-content: space-between;
          align-items: center;
        }
        .lsync-table td::before { content: attr(data-label); color: var(--dsw-alias-label-secondary); font-size: 12px; flex: none; }
      }

      @media (prefers-reduced-motion: reduce) {
        .lsync-root *,
        .lsync-root *::before,
        .lsync-root *::after {
          transition: none !important;
          animation: none !important;
          scroll-behavior: auto !important;
        }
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

    const REQUEST_TIMEOUT_MS = 15_000
    const INSTALL_TIMEOUT_MS = 300_000

    async function request(route, options = {}) {
      const { timeoutMs = REQUEST_TIMEOUT_MS, signal: callerSignal, headers: extraHeaders, ...fetchOptions } = options
      const controller = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, Math.max(1, Number(timeoutMs) || REQUEST_TIMEOUT_MS))
      const forwardAbort = () => controller.abort()
      if (callerSignal) {
        if (callerSignal.aborted) controller.abort()
        else callerSignal.addEventListener('abort', forwardAbort, { once: true })
      }
      try {
        let response
        try {
          response = await fetch(`${MOUNT}${route}`, {
            headers: { 'content-type': 'application/json', ...(extraHeaders ?? {}) },
            ...fetchOptions,
            signal: controller.signal,
          })
        } catch (error) {
          if (error?.name === 'AbortError') {
            const seconds = Math.round((Number(timeoutMs) || REQUEST_TIMEOUT_MS) / 1000)
            const failure = new Error(timedOut ? `请求超时（${seconds} 秒），请重试` : '请求已取消')
            failure.code = timedOut ? 'timeout' : 'aborted'
            failure.timedOut = timedOut
            throw failure
          }
          const failure = new Error(`无法连接到本地服务：${error?.message || error}`)
          failure.code = 'network'
          failure.cause = error
          throw failure
        }
        clearTimeout(timer)
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) {
          const error = new Error(payload.error || payload.result?.error || `请求失败（${response.status}）`)
          error.status = response.status
          error.payload = payload
          throw error
        }
        return payload
      } finally {
        clearTimeout(timer)
        if (callerSignal) callerSignal.removeEventListener('abort', forwardAbort)
      }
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


    const ICON_PATHS = {
      link: [
        ['path', { d: 'M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1' }],
        ['path', { d: 'M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1' }],
      ],
      package: [
        ['path', { d: 'M21 8 12 3 3 8v8l9 5 9-5V8Z' }],
        ['path', { d: 'm3 8 9 5 9-5' }],
        ['path', { d: 'M12 13v8' }],
      ],
      sparkles: [
        ['path', { d: 'm12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z' }],
        ['path', { d: 'M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z' }],
      ],
      activity: [
        ['polyline', { points: '22 12 18 12 15 21 9 3 6 12 2 12' }],
      ],
      server: [
        ['rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }],
        ['rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }],
        ['line', { x1: 7, y1: 7.5, x2: 7, y2: 7.5 }],
        ['line', { x1: 7, y1: 16.5, x2: 7, y2: 16.5 }],
      ],
      laptop: [
        ['rect', { x: 4, y: 5, width: 16, height: 11, rx: 2 }],
        ['path', { d: 'M2 19h20' }],
      ],
      search: [
        ['circle', { cx: 11, cy: 11, r: 7 }],
        ['path', { d: 'm20 20-3.5-3.5' }],
      ],
      close: [
        ['path', { d: 'm6 6 12 12' }],
        ['path', { d: 'm18 6-12 12' }],
      ],
      chevron: [
        ['path', { d: 'm6 9 6 6 6-6' }],
      ],
      check: [
        ['path', { d: 'm5 12 5 5 9-10' }],
      ],
      alert: [
        ['path', { d: 'M12 3 2 21h20L12 3Z' }],
        ['path', { d: 'M12 9v5' }],
        ['path', { d: 'M12 17.5h.01' }],
      ],
      refresh: [
        ['path', { d: 'M21 12a9 9 0 0 1-15.5 6.2' }],
        ['path', { d: 'M3 12a9 9 0 0 1 15.5-6.2' }],
        ['polyline', { points: '21 3 21 9 15 9' }],
        ['polyline', { points: '3 21 3 15 9 15' }],
      ],
      download: [
        ['path', { d: 'M12 3v12' }],
        ['path', { d: 'm7 10 5 5 5-5' }],
        ['path', { d: 'M4 19h16' }],
      ],
      dot: [
        ['circle', { cx: 12, cy: 12, r: 4 }],
      ],
    }

    function Icon({ name, size = 16 }) {
      const paths = ICON_PATHS[name] ?? ICON_PATHS.dot
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        paths.map(([tag, attrs], index) => h(tag, { key: index, ...attrs })),
      )
    }

    function SegmentedControl({ label, value, options, onChange, disabled = false, className = '' }) {
      const move = (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
        const group = event.currentTarget.parentElement
        if (!group) return
        const items = [...group.querySelectorAll('[role="radio"]:not([disabled])')]
        if (!items.length) return
        event.preventDefault()
        const current = items.indexOf(event.currentTarget)
        let next = current
        if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = items.length - 1
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length
        else next = (current + 1) % items.length
        items[next]?.focus()
      }
      return h(
        'div',
        { className: 'lsync-seg ' + className, role: 'radiogroup', 'aria-label': label },
        options.map((option) =>
          h(
            'button',
            {
              key: option.id,
              type: 'button',
              role: 'radio',
              'aria-checked': String(value === option.id),
              className: 'lsync-seg-item',
              'data-tone': option.tone,
              disabled: disabled || option.disabled,
              title: option.title,
              onClick: () => onChange(option.id),
              onKeyDown: move,
            },
            option.label,
            option.count == null ? null : h('span', { className: 'lsync-seg-count' }, String(option.count)),
          ),
        ),
      )
    }

    function StatChip({ label, count, tone, active = false, onClick }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'lsync-stat',
          'data-tone': tone,
          'data-active': String(Boolean(active)),
          'aria-pressed': String(Boolean(active)),
          onClick,
        },
        h('span', { className: 'lsync-stat-dot', 'aria-hidden': 'true' }),
        h('span', null, label),
        h('span', { className: 'lsync-stat-count' }, String(count)),
      )
    }

    function Notice({ tone = 'info', icon = null, children, actions = null }) {
      return h(
        'div',
        { className: 'lsync-notice', 'data-tone': tone, role: tone === 'error' ? 'alert' : 'status' },
        icon ? h('span', { className: 'lsync-notice-icon' }, h(Icon, { name: icon, size: 15 })) : null,
        h('span', { className: 'lsync-notice-text' }, children),
        actions,
      )
    }

    function LoadingState({ label, hint }) {
      return h(
        'div',
        { className: 'lsync-loading', role: 'status', 'aria-live': 'polite' },
        h('span', { className: 'lsync-spinner', 'aria-hidden': 'true' }),
        h('span', { className: 'lsync-plugin-name' }, label),
        hint ? h('span', { className: 'lsync-hint' }, hint) : null,
      )
    }

    function EmptyState({ title, hint, icon = 'package', action = null }) {
      return h(
        'div',
        { className: 'lsync-empty' },
        icon ? h('span', { className: 'lsync-empty-icon' }, h(Icon, { name: icon, size: 22 })) : null,
        h('strong', null, title),
        hint ? h('span', null, hint) : null,
        action,
      )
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

    function DeviceAliasCell({ t, device, onSaveAlias }) {
      const [editing, setEditing] = useState(false)
      const [draft, setDraft] = useState('')
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const [pending, setPending] = useState(null)
      const alias = pending ?? device.alias ?? ''

      useEffect(() => {
        if (pending !== null && (device.alias ?? '') === pending) setPending(null)
      }, [device.alias, pending])

      const startEdit = () => {
        setDraft(device.alias ?? '')
        setError('')
        setEditing(true)
      }

      const save = async () => {
        if (saving) return
        setSaving(true)
        setError('')
        try {
          const saved = await onSaveAlias(device.id, draft)
          setPending(saved?.alias ?? '')
          setEditing(false)
        } catch (failure) {
          setError(failure?.message || String(failure))
        } finally {
          setSaving(false)
        }
      }

      if (editing) {
        return h(
          'div',
          null,
          h(
            'div',
            { className: 'lsync-alias-form' },
            h('input', {
              className: 'lsync-alias-input',
              value: draft,
              maxLength: 40,
              placeholder: t('aliasPlaceholder'),
              'aria-label': t('alias'),
              title: t('aliasEditHint'),
              disabled: saving,
              onChange: (event) => setDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') save()
                else if (event.key === 'Escape') setEditing(false)
              },
            }),
            h(
              'button',
              { type: 'button', className: 'lsync-btn primary', disabled: saving, onClick: save },
              t('save'),
            ),
            h(
              'button',
              { type: 'button', className: 'lsync-btn subtle', disabled: saving, onClick: () => setEditing(false) },
              t('cancel'),
            ),
          ),
          h('div', { className: 'lsync-cell-sub' }, t('aliasHelp')),
          error ? h('div', { className: 'lsync-error' }, error) : null,
        )
      }

      return h(
        'div',
        null,
        h(
          'div',
          { className: 'lsync-cell-main' },
          alias || device.name,
          h(
            'button',
            {
              type: 'button',
              className: 'lsync-btn subtle lsync-alias-btn',
              title: t('aliasEditHint'),
              onClick: startEdit,
            },
            t('aliasEdit'),
          ),
        ),
        h(
          'div',
          { className: 'lsync-cell-sub' },
          alias ? `${device.name} · ${device.type}` : device.type,
        ),
      )
    }

    function DeviceTable({ t, devices, onRemove, onSaveAlias }) {
      if (!devices.length) {
        return h(EmptyState, { icon: 'server', title: t('noDevices'), hint: t('noDevicesHint') })
      }
      const columns = ['colName', 'colMode', 'colOnline', 'colStatus', 'colLatency', 'colActions']
      return h(
        'div',
        { className: 'lsync-table-wrap' },
        h(
          'table',
          { className: 'lsync-table' },
          h('thead', null, h('tr', null, columns.map((key) => h('th', { key }, t(key))))),
          h(
            'tbody',
            null,
            devices.map((device) =>
              h(
                'tr',
                { key: device.id },
                h(
                  'td',
                  { 'data-label': t('colName') },
                  h(DeviceAliasCell, { t, device, onSaveAlias }),
                ),
                h('td', { 'data-label': t('colMode') }, modeLabel(t, device.mode)),
                h('td', { className: 'lsync-mono', 'data-label': t('colOnline') }, device.connectedAtText),
                h(
                  'td',
                  { 'data-label': t('colStatus') },
                  h('span', { className: 'lsync-dot ' + (device.status === 'online' ? 'online' : '') }),
                  h(
                    'span',
                    { className: device.status === 'online' ? 'lsync-status-online' : 'lsync-status-offline' },
                    device.status === 'online' ? t('online') : t('offline'),
                  ),
                ),
                h(
                  'td',
                  { className: 'lsync-mono', 'data-label': t('colLatency') },
                  device.latencyMs == null ? '—' : device.latencyMs + ' ms',
                ),
                h(
                  'td',
                  { 'data-label': t('colActions') },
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
        // 只有存在有效配对链接时才需要每秒刷新倒计时。
        if (!pairing || pairing.used || pairing.expired) return undefined
        const code = pairing.code
        const timer = setInterval(() => {
          setTick((value) => value + 1)
          // 本地到期后立即停止秒表，不等下一次 5 秒轮询。
          if (pairing.expiresAt && Date.now() >= pairing.expiresAt) {
            setPairing((current) =>
              current && current.code === code && !current.expired
                ? { ...current, expired: true }
                : current,
            )
          }
        }, 1000)
        return () => clearInterval(timer)
      }, [pairing?.code, pairing?.used, pairing?.expired])

      useEffect(() => {
        if (!pairing || pairing.used || pairing.expired) return undefined
        const code = pairing.code
        const timer = setInterval(async () => {
          try {
            const payload = await request(`/api/pairing/${encodeURIComponent(code)}`)
            // 期间用户可能重新生成或清空了链接：只接受当前 code 的结果。
            setPairing((current) => {
              if (!current || current.code !== code) return current
              return { ...current, ...payload.pairing }
            })
          } catch (error) {
            // 410/404 表示链接已过期或被清理，本地到期也直接停掉轮询；
            // 其余按网络抖动忽略，下一轮继续。
            if (
              error?.status === 410 ||
              error?.status === 404 ||
              (pairing.expiresAt && Date.now() >= pairing.expiresAt)
            ) {
              setPairing((current) =>
                current && current.code === code ? { ...current, expired: true } : current,
              )
            }
          }
        }, 5000)
        return () => clearInterval(timer)
      }, [pairing?.code, pairing?.used, pairing?.expired])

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

      const saveAlias = async (deviceId, alias) => {
        const payload = await request(`/api/plugin/devices/${encodeURIComponent(deviceId)}/alias`, {
          method: 'PUT',
          body: JSON.stringify({ alias }),
        })
        return payload.device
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
          h(DeviceTable, { t, devices, onRemove: removeDevice, onSaveAlias: saveAlias }),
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

      const fullLink = /^lingshu-sync:\/\//i.test(link.trim())

      const connect = async () => {
        if (busy) return
        const trimmedName = name.trim()
        const trimmedLink = link.trim()
        const trimmedServer = serverUrl.trim()
        const linkIsFull = /^lingshu-sync:\/\//i.test(trimmedLink)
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
            // 连接可能需要先静默安装灵枢，因此给足超时；失败/超时会给出可读错误。
            timeoutMs: 360_000,
            body: JSON.stringify({
              deviceName: trimmedName,
              link: trimmedLink,
              // 完整配对链接自带 server，只有裸配对码才使用「核心地址」输入框。
              ...(trimmedServer && !linkIsFull ? { serverUrl: trimmedServer } : {}),
              ...(skipLingshu ? { skipLingshu: true } : {}),
            }),
          })
          setLink('')
          show(skipLingshu ? t('connectedWithoutLingshu') : t('connectedSuccess'))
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
              disabled: busy,
              placeholder: 'Studio PC',
              onChange: (event) => setName(event.target.value),
            }),
            h(Field, {
              label: t('pairingLink'),
              value: link,
              disabled: busy,
              placeholder: t('pairingLinkPlaceholder'),
              onChange: (event) => setLink(event.target.value),
            }),
            h(Field, {
              label: t('coreAddress'),
              hint: fullLink ? t('coreAddressIgnored') : t('coreAddressHint'),
              value: serverUrl,
              disabled: busy || fullLink,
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

    /** 首次打开的引导：是否同步灵枢 → 检查/安装 → 建立连接。草稿持久化在 onboarding 设置里，重载后可恢复。 */
    function OnboardingCard({ t, status, onFinish }) {
      const savedDraft = status.onboarding && typeof status.onboarding === 'object' ? status.onboarding : {}
      const savedSync = savedDraft.syncLingshu === true ? true : savedDraft.syncLingshu === false ? false : null
      const savedStep =
        savedDraft.step === 'connect' && savedSync !== null
          ? 'connect'
          : savedDraft.step === 'lingshu' && savedSync === true
            ? 'lingshu'
            : 'sync'
      const savedInstalling = Boolean(savedDraft.installing)
      const savedStartedAt = Number.isFinite(savedDraft.installStartedAt)
        ? savedDraft.installStartedAt
        : savedInstalling ? Date.now() : null
      const savedInstalled = Boolean(savedDraft.lingshuInstalled)
      const savedNeedsRestart = Boolean(savedDraft.needsRestart)
      const savedInstallError = typeof savedDraft.installError === 'string' ? savedDraft.installError : ''
      const savedSkipInstall = Boolean(savedDraft.skipInstall)

      const [step, setStep] = useState(savedStep)
      const [syncLingshu, setSyncLingshu] = useState(savedSync)
      const [lingshu, setLingshu] = useState(null)
      const [checking, setChecking] = useState(false)
      const [installing, setInstalling] = useState(savedInstalling)
      const [installStartedAt, setInstallStartedAt] = useState(savedStartedAt)
      const [lingshuInstalled, setLingshuInstalled] = useState(savedInstalled)
      const [needsRestart, setNeedsRestart] = useState(savedNeedsRestart)
      const [installError, setInstallError] = useState(savedInstallError)
      const [installResult, setInstallResult] = useState(
        savedInstallError
          ? { ok: false, error: savedInstallError, needsRestart: savedNeedsRestart, log: '' }
          : savedNeedsRestart
            ? { ok: true, needsRestart: true, log: '' }
            : null,
      )
      const [choice, setChoice] = useState(status.role === 'desktop' ? 'join' : 'create')
      const [skipInstall, setSkipInstall] = useState(savedSkipInstall)
      const [message, setMessage] = useState('')
      const [saving, setSaving] = useState(false)

      const draftRef = useRef(null)
      if (draftRef.current === null) {
        draftRef.current = {
          syncLingshu: savedSync,
          step: savedStep,
          skipInstall: savedSkipInstall,
          installing: savedInstalling,
          installStartedAt: savedStartedAt,
          lingshuInstalled: savedInstalled,
          needsRestart: savedNeedsRestart,
          installError: savedInstallError || null,
        }
      }
      const draftChain = useRef(Promise.resolve())
      const localInstallRef = useRef(false)

      const persistDraft = (patch = {}) => {
        draftRef.current = { ...draftRef.current, ...patch }
        const body = JSON.stringify({ completed: false, ...draftRef.current })
        // 串行化写入，避免旧请求后落盘把新步骤覆盖掉。
        const task = draftChain.current.then(() =>
          request('/api/plugin/onboarding', { method: 'PUT', body, timeoutMs: 10_000 }),
        )
        draftChain.current = task.catch(() => null)
        return task
      }
      const saveDraft = (patch = {}) => persistDraft(patch).catch(() => null)

      const detectLingshu = async () => {
        setChecking(true)
        try {
          const payload = await request('/api/plugin/lingshu', { timeoutMs: 30_000 })
          const detected = payload.lingshu ?? { installed: false }
          setLingshu(detected)
          setLingshuInstalled(Boolean(detected.installed))
          return detected
        } catch (error) {
          const failed = { installed: false, error: error.message }
          setLingshu(failed)
          return failed
        } finally {
          setChecking(false)
        }
      }

      // 重载/重启后若草稿停在灵枢步，自动重新检测；安装中的情形交给下面的轮询。
      useEffect(() => {
        if (savedStep === 'lingshu' && !savedInstalling) {
          detectLingshu().then((detected) => {
            if (detected?.installed) saveDraft({ lingshuInstalled: true })
          })
        }
      }, [])

      // 草稿里 installing=true（上次安装中途重载/重启）：轮询检测，完成后自动停在已安装态。
      useEffect(() => {
        if (!installing || localInstallRef.current) return undefined
        let cancelled = false
        let timer = null
        const check = async () => {
          let detected = null
          try {
            const payload = await request('/api/plugin/lingshu', { timeoutMs: 30_000 })
            detected = payload.lingshu ?? null
          } catch {
            detected = null
          }
          if (cancelled) return
          if (detected) {
            setLingshu(detected)
            if (detected.installed) {
              setInstalling(false)
              setLingshuInstalled(true)
              setInstallError('')
              setInstallResult((current) => current ?? { ok: true, needsRestart, recovered: true, log: '' })
              saveDraft({ installing: false, lingshuInstalled: true, installError: null })
              return
            }
          }
          if (installStartedAt && Date.now() - installStartedAt > 6 * 60 * 1000) {
            const stale = t('onboardInstallStale')
            setInstalling(false)
            setInstallError(stale)
            setInstallResult({ ok: false, error: stale, needsRestart: false, log: '' })
            saveDraft({ installing: false, installError: stale })
            return
          }
          timer = setTimeout(check, 2000)
        }
        check()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [installing])

      const busyInstall = installing || checking || saving
      const restartPending = needsRestart || Boolean(installResult?.ok && installResult?.needsRestart)
      const lingshuReady = Boolean(lingshu?.installed || restartPending)

      const chooseSync = (value) => {
        if (busyInstall) return
        setSyncLingshu(value)
        setInstallResult(null)
        setInstallError('')
        setSkipInstall(false)
        if (value) {
          setStep('lingshu')
          saveDraft({
            syncLingshu: true,
            step: 'lingshu',
            skipInstall: false,
            installing: false,
            installStartedAt: null,
            lingshuInstalled: Boolean(lingshu?.installed || lingshuInstalled),
            installError: null,
          })
          detectLingshu()
        } else {
          setNeedsRestart(false)
          setStep('connect')
          saveDraft({
            syncLingshu: false,
            step: 'connect',
            skipInstall: false,
            installing: false,
            installStartedAt: null,
            lingshuInstalled: Boolean(lingshu?.installed || lingshuInstalled),
            needsRestart: false,
            installError: null,
          })
        }
      }

      const install = async () => {
        if (installing || checking) return
        const startedAt = Date.now()
        localInstallRef.current = true
        setInstalling(true)
        setInstallStartedAt(startedAt)
        setInstallError('')
        setInstallResult(null)
        setNeedsRestart(false)
        setMessage('')
        // 开始安装前先落盘，保证安装触发重载后能恢复。
        await saveDraft({
          installing: true,
          installStartedAt: startedAt,
          installError: null,
          needsRestart: false,
          lingshuInstalled: Boolean(lingshu?.installed || lingshuInstalled),
        })
        try {
          const payload = await request('/api/plugin/lingshu', {
            method: 'POST',
            body: JSON.stringify({ action: 'install' }),
            timeoutMs: INSTALL_TIMEOUT_MS,
          })
          const raw = payload.result && typeof payload.result === 'object' ? payload.result : null
          const finished = raw
            ? {
                ...raw,
                ok: Boolean(raw.ok) && payload.ok !== false,
                needsRestart: Boolean(raw.needsRestart || raw.application === 'restart-required'),
                error: raw.error || (payload.ok === false ? payload.error : null) || null,
                log: raw.log || '',
              }
            : {
                ok: Boolean(payload.ok),
                needsRestart: false,
                error: payload.error || null,
                log: '',
              }
          setInstallResult(finished)
          const restart = Boolean(finished.ok && finished.needsRestart)
          setNeedsRestart(restart)
          const failure = finished.ok ? '' : (finished.error || t('onboardInstallFailed'))
          setInstallError(failure)
          const detected = await detectLingshu()
          setLingshuInstalled(Boolean(detected?.installed))
          saveDraft({
            installing: false,
            lingshuInstalled: Boolean(detected?.installed),
            needsRestart: restart,
            installError: finished.ok ? null : failure,
          })
        } catch (error) {
          const result = error.payload?.result
          // 请求中断/超时不能直接判定失败：先重新检测，可能安装其实已经完成。
          let detected = null
          try {
            const check = await request('/api/plugin/lingshu', { timeoutMs: 30_000 })
            detected = check.lingshu ?? null
            if (detected) setLingshu(detected)
          } catch {
            detected = null
          }
          if (detected?.installed) {
            setInstalling(false)
            setLingshuInstalled(true)
            setInstallError('')
            setInstallResult({ ok: true, needsRestart: false, recovered: true, error: null, log: result?.log || '' })
            saveDraft({ installing: false, lingshuInstalled: true, needsRestart: false, installError: null })
          } else {
            setLingshuInstalled(false)
            const failure = result && typeof result === 'object'
              ? {
                  ...result,
                  ok: false,
                  needsRestart: Boolean(result.needsRestart || result.application === 'restart-required'),
                  error: result.error || error.message,
                  log: result.log || '',
                }
              : { ok: false, needsRestart: false, error: error.message, log: '' }
            setInstallResult(failure)
            setNeedsRestart(false)
            setInstallError(failure.error)
            saveDraft({ installing: false, lingshuInstalled: false, needsRestart: false, installError: failure.error })
          }
        } finally {
          localInstallRef.current = false
          setInstalling(false)
        }
      }

      const finish = async (extra = {}) => {
        if (saving || installing || checking) return
        setSaving(true)
        setMessage('')
        try {
          await draftChain.current.catch(() => null)
          const payload = await request('/api/plugin/onboarding', {
            method: 'PUT',
            body: JSON.stringify({
              completed: true,
              syncLingshu: Boolean(syncLingshu),
              skipInstall: Boolean(skipInstall),
              step: `done`,
              installing: false,
              installStartedAt,
              lingshuInstalled: Boolean(lingshu?.installed || lingshuInstalled),
              needsRestart: Boolean(needsRestart),
              installError: installError || null,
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
        if (busyInstall) return
        setSkipInstall(false)
        setMessage('')
        let next = 'sync'
        if (step === 'connect') next = syncLingshu ? 'lingshu' : 'sync'
        setStep(next)
        saveDraft({ step: next, skipInstall: false })
      }

      const skipInstallAndContinue = () => {
        if (busyInstall) return
        setSkipInstall(true)
        setStep('connect')
        saveDraft({ step: 'connect', skipInstall: true, installing: false })
      }

      const finishInstallAndContinue = () => {
        if (!lingshuReady || busyInstall) return
        setSkipInstall(false)
        setStep('connect')
        saveDraft({ step: 'connect', skipInstall: false })
      }

      let body
      if (step === 'sync') {
        body = h(
          'div',
          { className: 'lsync-card' },
          h('h3', { className: 'lsync-card-title' }, t('onboardSyncQuestion')),
          h('div', { className: 'lsync-choices' },
            h('button', { className: 'lsync-choice', type: 'button', disabled: busyInstall, onClick: () => chooseSync(true) },
              h('strong', null, t('onboardSyncYes')), h('span', null, t('onboardSyncYesHint'))),
            h('button', { className: 'lsync-choice', type: 'button', disabled: busyInstall, onClick: () => chooseSync(false) },
              h('strong', null, t('onboardSyncNo')), h('span', null, t('onboardSyncNoHint'))),
          ),
          h('div', { className: 'lsync-wizard-actions' },
            h('span', { className: 'lsync-hint' }, ''),
            h('button', { className: 'lsync-btn', type: 'button', disabled: busyInstall, onClick: () => finish({ skipped: true, syncLingshu: false, needsRestart: false }) }, t('onboardSkip')),
          ),
        )
      } else if (step === 'lingshu') {
        const showInstalled = Boolean(lingshu?.installed)
        const showRestart = !showInstalled && restartPending
        const showInstalling = !showInstalled && !showRestart && installing
        body = h(
          'div',
          { className: 'lsync-card' },
          h('h3', { className: 'lsync-card-title' }, t('onboardLingshuTitle')),
          checking
            ? h('p', { className: 'lsync-hint', role: 'status' }, t('onboardChecking'))
            : showInstalled
              ? h('div', { className: 'lsync-ok' },
                  h('span', null, `✓ ${t('onboardInstalled')}`),
                  lingshu.detail ? h('span', { className: 'lsync-mono' }, lingshu.detail) : null)
              : showRestart
                ? h('div', { className: 'lsync-warn', role: 'alert' }, `! ${t('onboardInstalledRestart')}`)
                : showInstalling
                  ? h('p', { className: 'lsync-hint', role: 'status' }, t('onboardInstallingWait'))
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
                          ? h('button', { className: 'lsync-btn', type: 'button', disabled: busyInstall, onClick: () => { detectLingshu().then((detected) => { if (detected?.installed) saveDraft({ lingshuInstalled: true }) }) } }, t('retry'))
                          : null,
                        h('button', { className: 'lsync-btn primary', type: 'button', disabled: busyInstall, onClick: install },
                          installing ? t('onboardInstalling') : t('onboardInstall')),
                      ),
                    ),
          showInstalled && restartPending
            ? h('div', { className: 'lsync-warn', role: 'alert' }, `! ${t('onboardInstalledRestart')}`)
            : null,
          installResult?.recovered && showInstalled
            ? h('div', { className: 'lsync-hint', role: 'status' }, t('onboardInstallRecovered'))
            : null,
          installResult
            ? h('div', null,
                installResult.ok
                  ? (installResult.needsRestart && !showInstalled && !showRestart
                      ? h('div', { className: 'lsync-warn', role: 'status' }, `! ${t('onboardInstalledRestart')}`)
                      : null)
                  : h('div', { className: 'lsync-error', role: 'alert' }, `${t('onboardInstallFailed')}${installResult.error ? `：${installResult.error}` : ''}`),
                installResult.log || installResult.error
                  ? h('details', { className: 'lsync-details' },
                      h('summary', null, t('onboardInstallLog')),
                      h('pre', { className: 'lsync-logs' }, installResult.log || installResult.error || t('noLogs')),
                    )
                  : null,
              )
            : null,
          h('div', { className: 'lsync-wizard-actions' },
            h('button', { className: 'lsync-btn', type: 'button', disabled: busyInstall, onClick: back }, t('onboardBack')),
            h('div', { className: 'lsync-row' },
              h('button', { className: 'lsync-btn', type: 'button', disabled: busyInstall, onClick: skipInstallAndContinue }, t('onboardSkipInstall')),
              h('button', { className: 'lsync-btn primary', type: 'button', disabled: !lingshuReady || busyInstall, onClick: finishInstallAndContinue }, t('onboardNext')),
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
          restartPending ? h('div', { className: 'lsync-warn', role: 'status' }, `! ${t('onboardInstalledRestart')}`) : null,
          h('div', { className: 'lsync-connect-switch', role: 'group', 'aria-label': t('onboardConnectTitle') },
            [{ id: 'create', label: t('onboardCreate') }, { id: 'join', label: t('onboardJoin') }].map((option) =>
              h('button', {
                key: option.id,
                type: 'button',
                'aria-pressed': String(choice === option.id),
                disabled: busyInstall,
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
            h('button', { className: 'lsync-btn', type: 'button', disabled: busyInstall, onClick: back }, t('onboardBack')),
            h('button', { className: 'lsync-btn primary', type: 'button', disabled: busyInstall, onClick: () => finish() }, t('onboardFinish')),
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
          h(
            'div',
            { className: 'lsync-section-head-main' },
            h('h3', { className: 'lsync-section-title' }, t('sectionConnect')),
            h('p', { className: 'lsync-section-note' }, t('topologyHint')),
          ),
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
          defaultSkipLingshu: status.onboarding?.syncLingshu === false || status.onboarding?.skipInstall === true,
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
        return h(
          'label',
          { className: 'lsync-switch' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(value),
            disabled,
            'aria-label': hideLabel ? field.label : undefined,
            onChange: (event) => onChange(event.target.checked),
          }),
          h(
            'span',
            { className: 'lsync-switch-track', 'aria-hidden': 'true' },
            h('span', { className: 'lsync-switch-thumb' }),
          ),
          h('span', { className: 'lsync-switch-label' }, hideLabel ? (value ? t('valueOn') : t('valueOff')) : field.label),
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
            field.type === 'array' || field.type === 'object' ? 'JSON' : tPlaceholder(t, field),
          onChange: (event) => onChange(event.target.value),
        }),
      )
    }

    function tPlaceholder(t, field) {
      return field.placeholder ?? t('valuePlaceholder')
    }

    function pendingMeta(t, item) {
      const parts = [item.deviceName]
      if (!item.installed) parts.push(t('newPlugin'))
      if (item.version) parts.push(`v${item.version}`)
      if (item.fieldsPending) parts.push(t('updateFields').replace('{n}', String(item.fields.length)))
      if (item.packagePending) parts.push(t('updatePackage'))
      return parts.join(' · ')
    }


    function PluginSyncPanel({
      t,
      sync,
      onUpdate,
      onApply,
      onApplyPackage,
      onInstallMissing,
      onAckRestart,
      onReset,
    }) {
      const [draft, setDraft] = useState({})
      const [packageDraft, setPackageDraft] = useState({})
      const [busy, setBusy] = useState('')
      const [message, setMessage] = useState('')
      const [messageIsError, setMessageIsError] = useState(false)
      const [dismissed, setDismissed] = useState({})
      const [expanded, setExpanded] = useState({})
      const [closedGroups, setClosedGroups] = useState({ 'no-sync': true, builtin: true })
      const [query, setQuery] = useState('')
      const [filter, setFilter] = useState('all')

      // 对端推送来、尚未确认的更新；用户在本次页面里点了「稍后」就不再重复展示。
      const pendingItems = (sync?.pending ?? []).filter(
        (item) => !dismissed[item.deviceId + '|' + item.pluginId + '|' + item.fingerprint],
      )

      if (!sync) {
        return h(
          'div',
          { className: 'lsync-section' },
          h(
            'div',
            { className: 'lsync-section-head' },
            h(
              'div',
              { className: 'lsync-section-head-main' },
              h('h3', { className: 'lsync-section-title' }, t('sectionPlugins')),
              h('p', { className: 'lsync-section-note' }, t('pluginSyncHint')),
            ),
          ),
          h(LoadingState, { label: t('pluginLoading'), hint: t('pluginLoadingHint') }),
        )
      }

      // 新后端契约：可安装的缺失插件与待重启确认项；字段缺失或类型不符时按空数组容错。
      const installable = Array.isArray(sync.installable)
        ? sync.installable.filter((item) => item && item.pluginId)
        : []
      const pendingRestart = Array.isArray(sync.pendingRestart)
        ? sync.pendingRestart.filter((item) => item && item.pluginId)
        : []

      // DSH 自带插件默认不参与同步；实验性插件固定不同步，也不进入选择列表。
      const allPlugins = sync.plugins ?? []
      const visiblePlugins = allPlugins.filter(
        (plugin) => !plugin.builtin || plugin.category !== 'builtin',
      )
      const peers = sync.peers ?? []
      const pendingPlugins = visiblePlugins.filter((plugin) => plugin.category === 'pending')
      const syncPlugins = visiblePlugins.filter((plugin) => plugin.category === 'sync')
      const ignoredPlugins = visiblePlugins.filter((plugin) => plugin.category === 'no-sync')
      // 自带插件默认不可见；有可同步设置时提供入口，只能同步设置。
      const builtinPlugins = allPlugins.filter(
        (plugin) =>
          plugin.builtin &&
          plugin.category === 'builtin' &&
          plugin.settingsAvailable &&
          (plugin.fields ?? []).some((field) => field.editable !== false && (!field.secret || Boolean(field.credential))),
      )
      const counts = {
        pending: pendingPlugins.length,
        sync: syncPlugins.length,
        noSync: ignoredPlugins.length,
        builtin: builtinPlugins.length,
      }
      const summaryText = t('pluginSyncSummary')
        .replace('{total}', String(visiblePlugins.length))
        .replace('{sync}', String(counts.sync))
        .replace('{noSync}', String(counts.noSync))
        .replace('{pending}', String(counts.pending))
      const hiddenPending = (sync.pending ?? []).length - pendingItems.length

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
            if ((field.secret && !field.credential) || !field.syncable || field.editable === false) continue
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

      const installMissing = (item) =>
        run('missing:' + item.pluginId + ':' + item.deviceId, async () => {
          await onInstallMissing(item)
          show(t('installableDone').replace('{plugin}', item.pluginName || item.pluginId))
        })

      const ackRestart = (item) =>
        run('restart-ack:' + item.pluginId, async () => {
          await onAckRestart({ pluginId: item.pluginId })
          show(t('pendingRestartAckDone'))
        })

      const setCategory = (plugin, category) =>
        run('category:' + plugin.id, async () => {
          const next = await onUpdate({ pluginId: plugin.id, category, confirmed: true })
          if (next?.warning) show(next.warning, true)
        })

      const save = (plugin) =>
        run('save:' + plugin.id, async () => {
          const fields = {}
          for (const field of plugin.fields ?? []) {
            if ((field.secret && !field.credential) || !field.syncable || field.editable === false) continue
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
            if (!field.credential && field.state !== 'mute' && enabled && value !== undefined && value !== null) {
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
        run('reset:' + plugin.id, async () => {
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
        setExpanded((current) => ({ ...current, [pluginId]: current[pluginId] !== true }))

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
        run('package:' + plugin.id, async () => {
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
        run('install:' + pluginId + ':' + deviceId, async () => {
          const result = await onApplyPackage({ pluginId, fromDeviceId: deviceId })
          show(t('installDone').replace('{files}', String(result?.files ?? 0)))
        })

      const applyPeer = (pluginId, deviceId) =>
        run('apply:' + pluginId + ':' + deviceId, async () => {
          try {
            const result = await onApply({ pluginId, fromDeviceId: deviceId })
            show(t('applyDone').replace('{fields}', (result?.applied ?? []).join('、') || '0'))
          } catch (error) {
            throw new Error(t('applyFailed').replace('{error}', error.message))
          }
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
                failures.push(item.pluginName + ': ' + error.message)
              }
            }
            if (item.packagePending) {
              try {
                await onApplyPackage({ pluginId: item.pluginId, fromDeviceId: item.deviceId })
                applied += 1
                restart = true
              } catch (error) {
                failures.push(item.pluginName + ': ' + error.message)
              }
            }
          }
          const done = t('applyAllDone').replace('{n}', String(applied)) + (restart ? ' · ' + t('packageNeedsRestart') : '')
          if (failures.length) {
            throw new Error(
              done + ' · ' + t('applyAllFailed').replace('{n}', String(failures.length)) + ' · ' + failures.join(' · '),
            )
          }
          show(done)
        })

      const dismissAll = () =>
        setDismissed((current) => {
          const next = { ...current }
          for (const item of pendingItems) {
            next[item.deviceId + '|' + item.pluginId + '|' + item.fingerprint] = true
          }
          return next
        })

      const queryText = query.trim().toLowerCase()
      const matchesQuery = (plugin) => {
        if (!queryText) return true
        const text = [plugin.name, plugin.version, sourceLabel(t, plugin.source), plugin.categoryLabel]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return text.includes(queryText)
      }
      const groups = [
        { id: 'pending', title: t('categoryPending'), items: pendingPlugins, empty: t('nonePending'), icon: 'alert' },
        { id: 'sync', title: t('categorySync'), items: syncPlugins, empty: t('noneSync'), icon: 'package' },
        { id: 'no-sync', title: t('categoryNoSync'), items: ignoredPlugins, empty: t('ignoredHint'), icon: 'check' },
        { id: 'builtin', title: t('builtinGroup'), items: builtinPlugins, empty: t('pluginBuiltinEmpty'), icon: 'server' },
      ]
      const shownGroups = groups
        .filter((group) => {
          if (filter !== 'all' && filter !== group.id) return false
          if (queryText && !group.items.some(matchesQuery)) return false
          // 没有待确认项/自带可同步项时不占版面；筛选到该分组时仍显示空状态说明。
          if (filter === 'all' && !group.items.length && (group.id === 'builtin' || group.id === 'pending')) return false
          return true
        })
        .map((group) => ({ ...group, visibleItems: group.items.filter(matchesQuery) }))
      const noMatches = !shownGroups.some((group) => group.visibleItems.length)
      const isGroupOpen = (group) => (filter === group.id ? closedGroups[group.id] !== true : !closedGroups[group.id])
      const toggleGroup = (id) =>
        setClosedGroups((current) => ({ ...current, [id]: !current[id] }))

      const sourceBadge = (plugin) =>
        h(
          'span',
          { className: 'lsync-source', 'data-source': plugin.source?.kind ?? 'unknown' },
          sourceLabel(t, plugin.source),
        )

      const pluginMetaText = (plugin) =>
        ['v' + (plugin.version || '—'), sourceLabel(t, plugin.source)].join(' · ')

      const categorySegmented = (plugin) =>
        h(SegmentedControl, {
          label: t('pluginCategoryLabel') + ' · ' + plugin.name,
          value: plugin.category,
          disabled: Boolean(busy),
          className: 'lsync-category-seg',
          options: [
            { id: 'sync', label: t('categorySync'), tone: 'sync' },
            { id: 'pending', label: t('categoryPending'), tone: 'pending' },
            { id: 'no-sync', label: t('categoryNoSync'), tone: 'no-sync' },
            ...(plugin.builtin ? [{ id: 'builtin', label: t('categoryBuiltin'), tone: 'builtin' }] : []),
          ],
          onChange: (category) => setCategory(plugin, category),
        })

      const renderField = (plugin, field) => {
        const key = field.path.join('.')
        const enabled = enabledOf(plugin, field)
        const current = valueOf(plugin, field)
        const canUseCurrent =
          !field.credential &&
          field.state !== 'mute' &&
          field.saved && field.value !== null && JSON.stringify(field.value) !== JSON.stringify(current)
        return h(
          'div',
          { className: 'lsync-field-card', key, 'data-enabled': String(enabled) },
          h(
            'div',
            { className: 'lsync-field-head' },
            h(
              'label',
              { className: 'lsync-field-title' },
              h('input', {
                type: 'checkbox',
                checked: enabled,
                disabled: Boolean(busy),
                'aria-label': t('syncField') + ' · ' + field.label,
                onChange: (event) => setEnabled(plugin.id, key, event.target.checked),
              }),
              h('span', null, field.label),
            ),
            field.saved ? h('span', { className: 'lsync-badge' }, t('savedValue')) : null,
          ),
          h(
            'div',
            { className: 'lsync-field-value' },
            field.credential
              ? h('div', { className: 'lsync-hint' }, field.hasValue ? t('credentialReady') : t('credentialMissing'))
              : field.state === 'mute'
                ? h('div', { className: 'lsync-hint' }, field.summary || t('muteStateEmpty'))
                : h(FieldInput, {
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
                    onClick: () => setDraftField(plugin.id, key, { enabled: false, clear: true }),
                  },
                  t('clearSaved'),
                )
              : null,
          ),
        )
      }

      const renderPackage = (plugin) => {
        if (plugin.source?.kind !== 'local') return null
        return h(
          'details',
          { className: 'lsync-subdetails' },
          h('summary', null, t('codeSync')),
          h(
            'div',
            { className: 'lsync-plugin-body' },
            h(
              'label',
              { className: 'lsync-switch' },
              h('input', {
                type: 'checkbox',
                checked: packageValue(plugin, 'code'),
                disabled: Boolean(busy),
                onChange: (event) => setPackageValue(plugin.id, 'code', event.target.checked),
              }),
              h(
                'span',
                { className: 'lsync-switch-track', 'aria-hidden': 'true' },
                h('span', { className: 'lsync-switch-thumb' }),
              ),
              h('span', null, t('pluginPackageToggle')),
            ),
            h('div', { className: 'lsync-hint' }, t('codeSyncHint')),
            h(
              'div',
              { className: 'lsync-grid' },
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
            ),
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
      }

      const renderSyncCard = (plugin) => {
        // 默认折叠：先看摘要，点「展开设置」再编辑字段。
        const open = expanded[plugin.id] === true
        const fields = (plugin.fields ?? []).filter((field) => !field.secret || Boolean(field.credential))
        const editable = fields.filter((field) => field.editable !== false)
        const enabledCount = editable.filter((field) => enabledOf(plugin, field)).length
        const secretCount = (plugin.fields ?? []).length - fields.length
        return h(
          'article',
          { className: 'lsync-plugin-card', key: plugin.id, 'data-category': plugin.category },
          h('span', { className: 'lsync-plugin-rail', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'lsync-plugin-card-main' },
            h(
              'div',
              { className: 'lsync-plugin-card-head' },
              h(
                'div',
                { className: 'lsync-plugin-title-wrap' },
                h(
                  'div',
                  { className: 'lsync-plugin-title-line' },
                  h('h4', { className: 'lsync-plugin-title' }, plugin.name),
                  h('span', { className: 'lsync-version' }, 'v' + (plugin.version || '—')),
                  sourceBadge(plugin),
                ),
                h(
                  'div',
                  { className: 'lsync-plugin-meta' },
                  h(
                    'span',
                    null,
                    t('fieldsSelected')
                      .replace('{n}', String(enabledCount))
                      .replace('{total}', String(editable.length)),
                  ),
                  plugin.packageSync?.code ? h('span', null, t('packageEnabled')) : null,
                ),
              ),
              h(
                'div',
                { className: 'lsync-plugin-controls' },
                categorySegmented(plugin),
                h(
                  'button',
                  { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => toggle(plugin.id) },
                  open ? t('collapse') : t('edit'),
                ),
                h(ConfirmButton, {
                  t,
                  label: t('reset'),
                  confirmLabel: t('confirmReset'),
                  className: 'lsync-btn subtle',
                  disabled: Boolean(busy),
                  onConfirm: () => resetPlugin(plugin),
                }),
              ),
            ),
            open
              ? h(
                  'div',
                  { className: 'lsync-plugin-body' },
                  plugin.settingsAvailable
                    ? h(
                        'div',
                        { className: 'lsync-fields' },
                        editable.length
                          ? editable.map((field) => renderField(plugin, field))
                          : h('div', { className: 'lsync-hint' }, t('noSyncFields')),
                      )
                    : h('div', { className: 'lsync-warn' }, t('pluginSettingsUnavailable')),
                  secretCount
                    ? h('div', { className: 'lsync-secret' }, String(secretCount) + ' · ' + t('secretNotSynced'))
                    : null,
                  (plugin.fields ?? []).some((field) => field.credential || field.state === 'mute')
                    ? h('div', { className: 'lsync-hint' }, t('credentialSyncHint'))
                    : null,
                  editable.some((field) => !enabledOf(plugin, field))
                    ? h('div', { className: 'lsync-hint' }, t('pluginFieldDisabledHint'))
                    : null,
                  h(
                    'div',
                    { className: 'lsync-plugin-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'lsync-btn',
                        disabled: Boolean(busy) || !editable.length,
                        onClick: () => setAllFields(plugin, true),
                      },
                      t('selectAllFields'),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'lsync-btn',
                        disabled: Boolean(busy) || !editable.length,
                        onClick: () => setAllFields(plugin, false),
                      },
                      t('clearAllFields'),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'lsync-btn primary',
                        disabled: Boolean(busy) || !editable.length,
                        onClick: () => save(plugin),
                      },
                      t('saveSyncSettings'),
                    ),
                  ),
                  renderPackage(plugin),
                )
              : null,
          ),
        )
      }

      const renderPendingCard = (plugin) => {
        const editable = (plugin.fields ?? []).filter((field) => field.editable !== false && (!field.secret || Boolean(field.credential)))
        return h(
          'article',
          { className: 'lsync-plugin-card', key: plugin.id, 'data-category': 'pending' },
          h('span', { className: 'lsync-plugin-rail', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'lsync-plugin-card-main' },
            h(
              'div',
              { className: 'lsync-plugin-card-head' },
              h(
                'div',
                { className: 'lsync-plugin-title-wrap' },
                h(
                  'div',
                  { className: 'lsync-plugin-title-line' },
                  h('h4', { className: 'lsync-plugin-title' }, plugin.name),
                  h('span', { className: 'lsync-version' }, 'v' + (plugin.version || '—')),
                  sourceBadge(plugin),
                  h('span', { className: 'lsync-badge pending' }, t('categoryPending')),
                ),
                h('div', { className: 'lsync-plugin-meta' }, pluginMetaText(plugin)),
              ),
              h('div', { className: 'lsync-plugin-controls' }, categorySegmented(plugin)),
            ),
            h('div', { className: 'lsync-hint' }, plugin.reason ? t('pendingReason').replace('{reason}', plugin.reason) : t('pendingHint')),
            editable.length
              ? h('div', { className: 'lsync-hint' }, t('fieldsCount').replace('{n}', String(editable.length)))
              : h('div', { className: 'lsync-hint' }, t('pluginSettingsUnavailable')),
            h(
              'div',
              { className: 'lsync-plugin-actions' },
              h(
                'button',
                { type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy), onClick: () => setCategory(plugin, 'sync') },
                t('markSync'),
              ),
              h(
                'button',
                { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => setCategory(plugin, 'no-sync') },
                t('markNoSync'),
              ),
            ),
          ),
        )
      }

      const renderIgnoredCard = (plugin) =>
        h(
          'article',
          { className: 'lsync-plugin-card', key: plugin.id, 'data-category': 'no-sync' },
          h('span', { className: 'lsync-plugin-rail', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'lsync-plugin-card-main' },
            h(
              'div',
              { className: 'lsync-plugin-card-head' },
              h(
                'div',
                { className: 'lsync-plugin-title-wrap' },
                h(
                  'div',
                  { className: 'lsync-plugin-title-line' },
                  h('h4', { className: 'lsync-plugin-title' }, plugin.name),
                  h('span', { className: 'lsync-version' }, 'v' + (plugin.version || '—')),
                  sourceBadge(plugin),
                  plugin.experimental ? h('span', { className: 'lsync-badge' }, t('experimentalTag')) : null,
                ),
                h('div', { className: 'lsync-plugin-meta' }, pluginMetaText(plugin)),
                plugin.experimental ? h('div', { className: 'lsync-hint' }, t('experimentalHint')) : null,
              ),
              h(
                'div',
                { className: 'lsync-plugin-controls' },
                plugin.locked
                  ? h('span', { className: 'lsync-badge no-sync' }, t('experimentalTag'))
                  : categorySegmented(plugin),
                plugin.locked
                  ? null
                  : h(ConfirmButton, {
                      t,
                      label: t('restore'),
                      confirmLabel: t('confirmReset'),
                      className: 'lsync-btn subtle',
                      disabled: Boolean(busy),
                      onConfirm: () => resetPlugin(plugin),
                    }),
              ),
            ),
          ),
        )

      const renderBuiltinCard = (plugin) =>
        h(
          'article',
          { className: 'lsync-plugin-card', key: plugin.id, 'data-category': 'builtin' },
          h('span', { className: 'lsync-plugin-rail', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'lsync-plugin-card-main' },
            h(
              'div',
              { className: 'lsync-plugin-card-head' },
              h(
                'div',
                { className: 'lsync-plugin-title-wrap' },
                h(
                  'div',
                  { className: 'lsync-plugin-title-line' },
                  h('h4', { className: 'lsync-plugin-title' }, plugin.name),
                  h('span', { className: 'lsync-version' }, 'v' + (plugin.version || '—')),
                  sourceBadge(plugin),
                  h('span', { className: 'lsync-badge builtin' }, t('categoryBuiltin')),
                ),
                h('div', { className: 'lsync-plugin-meta' }, t('builtinGroupHint')),
              ),
              h(
                'div',
                { className: 'lsync-plugin-controls' },
                h(
                  'button',
                  { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: () => setCategory(plugin, 'sync') },
                  t('syncSettingsOnly'),
                ),
              ),
            ),
          ),
        )

      const renderItem = (plugin) => {
        if (plugin.category === 'pending') return renderPendingCard(plugin)
        if (plugin.category === 'no-sync') return renderIgnoredCard(plugin)
        if (plugin.category === 'builtin') return renderBuiltinCard(plugin)
        return renderSyncCard(plugin)
      }

      const renderUpdates = () =>
        pendingItems.length
          ? h(
              'div',
              { className: 'lsync-update-banner', role: 'region', 'aria-label': t('updateDialogTitle') },
              h(
                'div',
                { className: 'lsync-update-head' },
                h(
                  'div',
                  { className: 'lsync-update-title' },
                  h(Icon, { name: 'alert', size: 16 }),
                  t('pendingUpdatesTitle') + ' · ' + String(pendingItems.length),
                ),
                h('span', { className: 'lsync-hint' }, t('updateDialogHint')),
                h(
                  'div',
                  { className: 'lsync-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'lsync-btn primary', disabled: Boolean(busy), onClick: applyAll },
                    t('applyAll'),
                  ),
                  h('button', { type: 'button', className: 'lsync-btn subtle', onClick: dismissAll }, t('later')),
                ),
              ),
              h(
                'ul',
                { className: 'lsync-update-list' },
                pendingItems.map((item) =>
                  h(
                    'li',
                    { className: 'lsync-update-item', key: item.deviceId + '|' + item.pluginId + '|' + item.fingerprint },
                    h(
                      'div',
                      { className: 'lsync-update-main' },
                      h('div', { className: 'lsync-update-name' }, item.pluginName),
                      h('div', { className: 'lsync-update-meta' }, pendingMeta(t, item)),
                    ),
                    h(
                      'div',
                      { className: 'lsync-update-actions' },
                      item.fieldsPending
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'lsync-btn primary',
                              disabled: Boolean(busy),
                              onClick: () => applyPeer(item.pluginId, item.deviceId),
                            },
                            t('applyFromPeer'),
                          )
                        : null,
                      item.packagePending
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'lsync-btn',
                              disabled: Boolean(busy),
                              onClick: () => installPackage(item.pluginId, item.deviceId),
                            },
                            t('installPackage'),
                          )
                        : null,
                    ),
                  ),
                ),
              ),
            )
          : hiddenPending > 0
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
            : null

      const installableFieldCount = (item) => {
        if (Array.isArray(item.fields)) return item.fields.length
        if (item.fields && typeof item.fields === 'object') return Object.keys(item.fields).length
        const numeric = Number(item.fields)
        return Number.isFinite(numeric) && numeric > 0 ? numeric : 0
      }

      const renderInstallable = () =>
        installable.length
          ? h(
              'div',
              {
                className: 'lsync-update-banner lsync-installable-banner',
                role: 'region',
                'aria-label': t('installableTitle'),
              },
              h(
                'div',
                { className: 'lsync-update-head' },
                h(
                  'div',
                  { className: 'lsync-update-title' },
                  h(Icon, { name: 'download', size: 16 }),
                  t('installableTitle') + ' · ' + String(installable.length),
                ),
                h('span', { className: 'lsync-hint' }, t('installableHint')),
              ),
              h(
                'ul',
                { className: 'lsync-update-list' },
                installable.map((item, index) => {
                  const fieldCount = installableFieldCount(item)
                  const meta = [
                    item.deviceName,
                    item.version ? 'v' + item.version : '',
                    fieldCount ? t('updateFields').replace('{n}', String(fieldCount)) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return h(
                    'li',
                    { className: 'lsync-update-item', key: 'installable|' + item.pluginId + '|' + item.deviceId + '|' + index },
                    h(
                      'div',
                      { className: 'lsync-update-main' },
                      h('div', { className: 'lsync-update-name' }, item.pluginName || item.pluginId),
                      meta ? h('div', { className: 'lsync-update-meta' }, meta) : null,
                    ),
                    h(
                      'div',
                      { className: 'lsync-update-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'lsync-btn primary',
                          disabled: Boolean(busy),
                          onClick: () => installMissing(item),
                        },
                        t('installFromPeer'),
                      ),
                    ),
                  )
                }),
              ),
            )
          : null

      const renderPendingRestart = () =>
        pendingRestart.length
          ? h(
              'div',
              { className: 'lsync-update-banner lsync-restart-banner', role: 'status' },
              h(
                'div',
                { className: 'lsync-update-head' },
                h(
                  'div',
                  { className: 'lsync-update-title' },
                  h(Icon, { name: 'refresh', size: 16 }),
                  t('pendingRestartTitle') + ' · ' + String(pendingRestart.length),
                ),
                h('span', { className: 'lsync-hint' }, t('pendingRestartHint')),
              ),
              h(
                'ul',
                { className: 'lsync-update-list' },
                pendingRestart.map((item, index) => {
                  const meta = [
                    item.version ? 'v' + item.version : '',
                    item.reason || '',
                    item.at ? formatMinute(item.at) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return h(
                    'li',
                    { className: 'lsync-update-item', key: 'restart|' + item.pluginId + '|' + index },
                    h(
                      'div',
                      { className: 'lsync-update-main' },
                      h('div', { className: 'lsync-update-name' }, item.pluginName || item.pluginId),
                      meta ? h('div', { className: 'lsync-update-meta' }, meta) : null,
                    ),
                    h(
                      'div',
                      { className: 'lsync-update-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'lsync-btn',
                          disabled: Boolean(busy),
                          onClick: () => ackRestart(item),
                        },
                        t('pendingRestartAck'),
                      ),
                    ),
                  )
                }),
              ),
            )
          : null
      const renderGroup = (group) => {
        const open = isGroupOpen(group)
        return h(
          'div',
          { className: 'lsync-group', key: group.id },
          h(
            'div',
            { className: 'lsync-group-head' },
            h(
              'h4',
              { className: 'lsync-group-title' },
              h(Icon, { name: group.icon, size: 14 }),
              group.title,
              h('span', { className: 'lsync-pill' }, String(group.items.length)),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'lsync-group-toggle',
                'aria-expanded': String(open),
                onClick: () => toggleGroup(group.id),
              },
              h(Icon, { name: 'chevron', size: 13 }),
              open ? t('hide') : t('show'),
            ),
          ),
          open
            ? h(
                'div',
                { className: 'lsync-group-body' },
                group.visibleItems.length
                  ? group.visibleItems.map(renderItem)
                  : h('div', { className: 'lsync-hint' }, group.empty),
                group.id === 'pending' && pendingPlugins.length > 1
                  ? h(
                      'div',
                      { className: 'lsync-plugin-actions' },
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
              )
            : null,
        )
      }

      const renderPeers = () =>
        h(
          'details',
          { className: 'lsync-details' },
          h('summary', null, t('otherDevices') + '（' + String(peers.length) + '）'),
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
                        (peer.device.platform || '') + ' · ' + t('publishedAt') + ' ' + formatMinute(peer.device.updatedAt),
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
                            pluginId +
                              ' · ' +
                              t('fieldsCount').replace('{n}', String(Object.keys(published.fields ?? {}).length)) +
                              (published.package?.manifest?.length
                                ? ' · ' +
                                  t('packagePublished') +
                                  ' ' +
                                  String(published.package.files) +
                                  ' · ' +
                                  formatBytes(published.package.bytes)
                                : ''),
                          ),
                        ),
                      ),
                  ),
                ),
              ),
        )

      return h(
        'div',
        { className: 'lsync-section' },
        h(
          'div',
          { className: 'lsync-section-head' },
          h(
            'div',
            { className: 'lsync-section-head-main' },
            h('h3', { className: 'lsync-section-title' }, t('sectionPlugins')),
            h('p', { className: 'lsync-section-note' }, t('pluginSyncHint')),
          ),
          h(
            'div',
            { className: 'lsync-actions' },
            h(ConfirmButton, {
              t,
              label: t('resetAll'),
              confirmLabel: t('confirmReset'),
              className: 'lsync-btn subtle',
              disabled: Boolean(busy),
              onConfirm: resetAll,
            }),
          ),
        ),
        h(
          'div',
          { className: 'lsync-stat-row', role: 'group', 'aria-label': summaryText },
          h(StatChip, {
            label: t('pluginFilterAll'),
            count: visiblePlugins.length,
            tone: 'all',
            active: filter === 'all',
            onClick: () => setFilter('all'),
          }),
          h(StatChip, {
            label: t('categoryPending'),
            count: counts.pending,
            tone: 'pending',
            active: filter === 'pending',
            onClick: () => setFilter(filter === 'pending' ? 'all' : 'pending'),
          }),
          h(StatChip, {
            label: t('categorySync'),
            count: counts.sync,
            tone: 'sync',
            active: filter === 'sync',
            onClick: () => setFilter(filter === 'sync' ? 'all' : 'sync'),
          }),
          h(StatChip, {
            label: t('categoryNoSync'),
            count: counts.noSync,
            tone: 'no-sync',
            active: filter === 'no-sync',
            onClick: () => setFilter(filter === 'no-sync' ? 'all' : 'no-sync'),
          }),
          h(StatChip, {
            label: t('categoryBuiltin'),
            count: counts.builtin,
            tone: 'builtin',
            active: filter === 'builtin',
            onClick: () => setFilter(filter === 'builtin' ? 'all' : 'builtin'),
          }),
        ),
        sync.settingsAvailable ? null : h(Notice, { tone: 'warn', icon: 'alert' }, t('pluginSyncNoService')),
        sync.settingsError
          ? h(
              Notice,
              { tone: 'error', icon: 'alert' },
              t('pluginSettingsError').replace('{error}', sync.settingsError),
            )
          : null,
        renderInstallable(),
        renderPendingRestart(),
        renderUpdates(),
        h(
          'div',
          { className: 'lsync-toolbar' },
          h(
            'div',
            { className: 'lsync-toolbar-main' },
            h(
              'div',
              { className: 'lsync-search' },
              h(Icon, { name: 'search', size: 15 }),
              h('input', {
                type: 'search',
                value: query,
                placeholder: t('pluginSearchPlaceholder'),
                'aria-label': t('pluginSearchPlaceholder'),
                onChange: (event) => setQuery(event.target.value),
              }),
              query
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'lsync-search-clear',
                      'aria-label': t('pluginSearchClear'),
                      onClick: () => setQuery(''),
                    },
                    h(Icon, { name: 'close', size: 13 }),
                  )
                : null,
            ),
          ),
        ),
        message
          ? h(
              Notice,
              { tone: messageIsError ? 'error' : 'success', icon: messageIsError ? 'alert' : 'check' },
              message,
            )
          : null,
        busy ? h('div', { className: 'lsync-hint', role: 'status' }, t('pluginBusyHint')) : null,
        noMatches
          ? h(EmptyState, {
              icon: 'search',
              title: !allPlugins.length
                ? t('pluginSyncEmpty')
                : !visiblePlugins.length
                  ? t('pluginSyncEmptyThirdParty')
                  : t('pluginListEmpty'),
              hint: t('pluginListEmptyHint'),
              action:
                query || filter !== 'all'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'lsync-btn',
                        onClick: () => {
                          setQuery('')
                          setFilter('all')
                        },
                      },
                      t('pluginClearFilters'),
                    )
                  : null,
            })
          : shownGroups.map(renderGroup),
        renderPeers(),
      )
    }

    const SKILL_STATUS_META = {
      applied: ['skillStatusApplied', 'skill-applied'],
      'pending-apply': ['skillStatusPendingApply', 'skill-pending'],
      'pending-remove': ['skillStatusPendingRemove', 'skill-pending'],
      'content-conflict': ['skillStatusConflict', 'skill-conflict'],
      'missing-content': ['skillStatusMissing', 'skill-missing'],
      idle: ['skillStatusIdle', 'skill-idle'],
    }

    const SKILL_MODE_KEYS = {
      server: 'skillModeServer',
      local: 'skillModeLocal',
      both: 'skillModeBoth',
      off: 'skillModeOff',
    }

    function shortDeviceId(deviceId) {
      const text = String(deviceId ?? '')
      return text.length > 8 ? text.slice(0, 8) : text || '—'
    }

    function skillSiteLabel(t, site) {
      if (site === 'server') return t('skillSiteServer')
      if (site === 'local') return t('skillSiteLocal')
      return site || '—'
    }

    function skillStatusBadge(t, status) {
      const [key, className] = SKILL_STATUS_META[status] ?? SKILL_STATUS_META.idle
      return h('span', { className: `lsync-badge ${className}` }, t(key))
    }

    function replaceTokens(text, values) {
      let out = String(text ?? '')
      for (const [key, value] of Object.entries(values)) {
        out = out.split(`{${key}}`).join(String(value ?? 0))
      }
      return out
    }

    /** Skill 同步：本机位置、逐项声明/应用/移除、对端发布情况。 */

    function SkillSyncPanel({ t, skillSync, error, onLoad, onUpdate, onApply, onRemove, onReset, onScan }) {
      const [open, setOpen] = useState(true)
      const [busy, setBusy] = useState('')
      const [message, setMessage] = useState('')
      const [messageIsError, setMessageIsError] = useState(false)
      const [sourceChoice, setSourceChoice] = useState({})

      useEffect(() => {
        onLoad().catch(() => {})
        // 只在挂载时拉一次；后续由各操作返回的快照更新。
      }, [])

      const show = (text, isError = false) => {
        setMessage(text)
        setMessageIsError(isError)
      }

      const run = async (key, action, done) => {
        setBusy(key)
        show('')
        try {
          const result = await action()
          if (done) show(done(result))
        } catch (actionError) {
          show(actionError.message, true)
        } finally {
          setBusy('')
        }
      }

      const rows = skillSync?.rows ?? []
      const peers = skillSync?.peers ?? []
      const summary = skillSync?.summary ?? {}
      const modes = skillSync?.modes ?? ['server', 'local', 'both', 'off']
      const site = skillSync?.site ?? 'local'
      const summaryText = replaceTokens(t('skillSummary'), {
        total: summary.total ?? rows.length,
        applied: summary.applied ?? 0,
        pendingApply: summary.pendingApply ?? 0,
        pendingRemove: summary.pendingRemove ?? 0,
        conflicts: summary.conflicts ?? 0,
        missing: summary.missing ?? 0,
      })
      const modeCounts = { server: 0, local: 0, both: 0, off: 0, none: 0 }
      for (const row of rows) {
        const key = row.mode ?? 'none'
        modeCounts[key] = (modeCounts[key] ?? 0) + 1
      }

      const rowSources = (row) => {
        const seen = new Set()
        const list = []
        for (const source of row.sources ?? []) {
          const deviceId = source?.deviceId
          if (!deviceId || seen.has(deviceId)) continue
          seen.add(deviceId)
          list.push(deviceId)
        }
        if (!list.length && row.sourceDeviceId) list.push(row.sourceDeviceId)
        return list
      }

      const sourceFor = (row) => {
        const list = rowSources(row)
        const chosen = sourceChoice[row.id]
        if (chosen && list.includes(chosen)) return chosen
        if (row.sourceDeviceId && list.includes(row.sourceDeviceId)) return row.sourceDeviceId
        return list[0] ?? ''
      }

      const rowTotals = (row) =>
        (row.sources ?? []).reduce(
          (totals, source) => ({
            files: totals.files + (Number(source?.files) || 0),
            bytes: totals.bytes + (Number(source?.bytes) || 0),
          }),
          { files: 0, bytes: 0 },
        )

      const updateDone = (snapshot) => {
        if (snapshot?.warning) throw new Error(snapshot.warning)
        return t('syncSaved')
      }

      // 后端逐项返回 { id, ok, error }：成功的计数，失败的逐条列出，避免只显示「已完成」。
      const summarizeApply = (results) => {
        const list = Array.isArray(results) ? results : []
        const failed = list.filter((item) => item?.ok === false)
        const text = replaceTokens(t('skillApplyDone'), { n: list.length - failed.length })
        if (!failed.length) return text
        throw new Error(
          text + ' · ' + failed.map((item) => (item.id || '') + (item.error ? ': ' + item.error : '')).join(' · '),
        )
      }

      const summarizeRemove = (result) => {
        if (result?.ok === false) {
          throw new Error(result.error ? t('skillRemoveFailed') + ': ' + result.error : t('skillRemoveFailed'))
        }
        return replaceTokens(t('skillRemoveDone'), { n: result?.removed === false ? 0 : 1 })
      }

      const changeSite = (next) => run('site:' + next, () => onUpdate({ site: next }), updateDone)
      const changeMode = (row, mode) => run('mode:' + row.id, () => onUpdate({ skillId: row.id, mode }), updateDone)

      const applyRow = (row) =>
        run(
          'apply:' + row.id,
          () => {
            const sourceDeviceId = row.status === 'content-conflict' ? sourceFor(row) : ''
            return onApply({ skillId: row.id, ...(sourceDeviceId ? { sourceDeviceId, force: true } : {}) })
          },
          summarizeApply,
        )

      const removeRow = (row) =>
        run(
          'remove:' + row.id,
          () => onRemove({ skillId: row.id, ...(row.status === 'content-conflict' ? { force: true } : {}) }),
          summarizeRemove,
        )

      const applyAll = () => run('apply-all', () => onApply({ all: true }), summarizeApply)
      const scan = () => run('scan', () => onScan({}), () => t('skillScanDone'))
      const reset = () =>
        run('reset', () => onReset({}), (snapshot) => {
          if (snapshot?.warning) throw new Error(snapshot.warning)
          return t('skillResetDone')
        })

      const renderRow = (row) => {
        const totals = rowTotals(row)
        const sources = rowSources(row)
        const status = row.status ?? 'idle'
        const conflict = status === 'content-conflict'
        const hash = String(row.hash ?? row.installed?.hash ?? '')
        const sourceText = sources.length ? sources.map(shortDeviceId).join('、') : '—'
        const installed = Boolean(row.installed)
        const modeMatches = Boolean(row.effective)
        const showApply = modeMatches && status !== 'missing-content' && (!installed || status === 'pending-apply')
        const showRemove = installed
        return h(
          'article',
          { className: 'lsync-skill-card', key: row.id, 'data-status': status },
          h(
            'div',
            { className: 'lsync-skill-card-head' },
            h(
              'div',
              { className: 'lsync-skill-title-wrap' },
              h(
                'div',
                { className: 'lsync-skill-title-line' },
                h('span', { className: 'lsync-skill-name' }, row.id),
                h(
                  'span',
                  { className: 'lsync-hash', title: hash ? t('skillHashLabel') + ': ' + hash : undefined },
                  hash ? hash.slice(0, 8) : '—',
                ),
                skillStatusBadge(t, status),
              ),
              h(
                'div',
                { className: 'lsync-skill-meta' },
                h('span', null, t('skillSourceDevice') + '：' + sourceText),
                h('span', null, '·'),
                h(
                  'span',
                  null,
                  replaceTokens(t('packageEstimate'), {
                    files: totals.files,
                    size: formatBytes(totals.bytes),
                  }),
                ),
                row.declaredBy
                  ? h('span', null, '· ' + t('skillDeclaredBy') + ' ' + shortDeviceId(row.declaredBy))
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'lsync-skill-controls' },
              h(SegmentedControl, {
                label: t('skillMode') + ' · ' + row.id,
                value: row.mode ?? '',
                disabled: Boolean(busy),
                className: 'lsync-skill-mode',
                options: modes.map((mode) => ({
                  id: mode,
                  label: t(SKILL_MODE_KEYS[mode] ?? mode),
                  tone: mode === 'server' ? 'server' : mode === 'local' ? 'local' : undefined,
                })),
                onChange: (mode) => changeMode(row, mode),
              }),
              conflict
                ? h(
                    'label',
                    { className: 'lsync-field' },
                    h('span', null, t('skillSourceDevice')),
                    h(
                      'select',
                      {
                        value: sourceFor(row),
                        disabled: Boolean(busy),
                        onChange: (event) =>
                          setSourceChoice((current) => ({ ...current, [row.id]: event.target.value })),
                      },
                      sources.map((deviceId) =>
                        h('option', { key: deviceId, value: deviceId }, shortDeviceId(deviceId)),
                      ),
                    ),
                  )
                : null,
              showRemove
                ? h(ConfirmButton, {
                    t,
                    label: t('skillRemove'),
                    confirmLabel: t('skillConfirmRemove'),
                    className: 'lsync-btn subtle danger-text',
                    disabled: Boolean(busy),
                    onConfirm: () => removeRow(row),
                  })
                : null,
              showApply
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'lsync-btn primary',
                      disabled: Boolean(busy) || (conflict && !sourceFor(row)),
                      'aria-label': t('skillApply') + ' · ' + row.id,
                      onClick: () => applyRow(row),
                    },
                    t('skillApplyHere'),
                  )
                : null,
            ),
          ),
          conflict ? h('div', { className: 'lsync-warn' }, t('skillConflictHint')) : null,
          installed
            ? h(
                'div',
                { className: 'lsync-skill-installed' },
                h(Icon, { name: 'check', size: 13 }),
                h('span', null, t('skillInstalledHint')),
                row.installed?.appliedAt
                  ? h(
                      'span',
                      null,
                      '· ' + replaceTokens(t('skillAppliedAt'), { time: formatMinute(row.installed.appliedAt) }),
                    )
                  : null,
              )
            : null,
          !modeMatches && row.mode && row.mode !== 'off'
            ? h('div', { className: 'lsync-hint' }, t('skillNotEffectiveHint'))
            : null,
          status === 'missing-content' ? h('div', { className: 'lsync-warn' }, t('skillMissingHint')) : null,
        )
      }

      const body = !skillSync
        ? error
          ? h(
              Notice,
              {
                tone: 'error',
                icon: 'alert',
                actions: h(
                  'button',
                  {
                    type: 'button',
                    className: 'lsync-btn subtle',
                    onClick: () => onLoad().catch(() => {}),
                  },
                  t('retry'),
                ),
              },
              error,
            )
          : h(LoadingState, { label: t('skillLoading') })
        : h(
            'div',
            { className: 'lsync-panel' },
            h(
              'div',
              { className: 'lsync-card lsync-skill-overview' },
              h(
                'div',
                { className: 'lsync-skill-overview-head' },
                h(
                  'div',
                  { className: 'lsync-skill-overview-main' },
                  h('p', { className: 'lsync-hint' }, t('skillSyncHint')),
                ),
              ),
              h(
                'div',
                { className: 'lsync-skill-overview-meta' },
                h('span', { className: 'lsync-mono' }, t('skillRoot') + '：' + (skillSync.skillRoot || '—')),
                h('span', null, (skillSync.deviceName || '—') + ' · ' + shortDeviceId(skillSync.deviceId)),
              ),
              h(
                'div',
                { className: 'lsync-mode-stats', role: 'group', 'aria-label': t('skillModeStatsLabel') },
                modes.map((mode) =>
                  h(
                    'span',
                    { className: 'lsync-mode-stat', 'data-mode': mode, key: mode },
                    t(SKILL_MODE_KEYS[mode] ?? mode),
                    h('strong', null, String(modeCounts[mode] ?? 0)),
                  ),
                ),
                modeCounts.none
                  ? h(
                      'span',
                      { className: 'lsync-mode-stat', 'data-mode': 'none' },
                      t('skillModeNone'),
                      h('strong', null, String(modeCounts.none)),
                    )
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'lsync-toolbar', role: 'toolbar', 'aria-label': t('skillToolbarLabel') },
              h(
                'div',
                { className: 'lsync-toolbar-main' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'lsync-btn primary',
                    disabled: Boolean(busy) || !rows.length,
                    onClick: applyAll,
                  },
                  busy === 'apply-all' ? t('syncing') : t('skillApplyAll'),
                ),
                h(
                  'button',
                  { type: 'button', className: 'lsync-btn', disabled: Boolean(busy), onClick: scan },
                  busy === 'scan' ? t('loading') : t('skillRescan'),
                ),
                h(ConfirmButton, {
                  t,
                  label: t('skillResetDecls'),
                  confirmLabel: t('skillConfirmReset'),
                  className: 'lsync-btn subtle',
                  disabled: Boolean(busy),
                  onConfirm: reset,
                }),
              ),
              busy ? h('span', { className: 'lsync-hint', role: 'status' }, t('skillBusyWorking')) : null,
            ),
            message
              ? h(
                  Notice,
                  { tone: messageIsError ? 'error' : 'success', icon: messageIsError ? 'alert' : 'check' },
                  message,
                )
              : null,
            error ? h(Notice, { tone: 'error', icon: 'alert' }, error) : null,
            h(
              'div',
              { className: 'lsync-group' },
              h(
                'div',
                { className: 'lsync-group-head' },
                h(
                  'h4',
                  { className: 'lsync-group-title' },
                  h(Icon, { name: 'sparkles', size: 14 }),
                  t('sectionSkills'),
                  h('span', { className: 'lsync-pill' }, String(rows.length)),
                ),
              ),
              rows.length
                ? h('div', { className: 'lsync-skill-list' }, rows.map(renderRow))
                : h(EmptyState, { icon: 'sparkles', title: t('skillNoRows'), hint: t('skillNoRowsHint') }),
            ),
            h(
              'details',
              { className: 'lsync-details' },
              h('summary', null, t('skillPeers') + '（' + String(peers.length) + '）'),
              peers.length
                ? h(
                    'div',
                    { className: 'lsync-peers' },
                    peers.map((peer) =>
                      h(
                        'div',
                        { className: 'lsync-peer', key: peer.deviceId },
                        h('span', { className: 'lsync-dot' }),
                        h(
                          'div',
                          { className: 'lsync-peer-main' },
                          h('div', { className: 'lsync-peer-name' }, peer.name || shortDeviceId(peer.deviceId)),
                          h(
                            'div',
                            { className: 'lsync-peer-meta' },
                            [
                              skillSiteLabel(t, peer.site),
                              replaceTokens(t('skillPeerMeta'), { skills: peer.skills ?? 0, decls: peer.decls ?? 0 }),
                              peer.updatedAt ? t('publishedAt') + ' ' + formatMinute(peer.updatedAt) : null,
                            ]
                              .filter(Boolean)
                              .join(' · '),
                          ),
                        ),
                      ),
                    ),
                  )
                : h('div', { className: 'lsync-hint' }, t('skillNoPeers')),
            ),
          )

      return h(
        'div',
        { className: 'lsync-section' },
        h(
          'div',
          { className: 'lsync-section-head' },
          h(
            'div',
            { className: 'lsync-section-head-main' },
            h('h3', { className: 'lsync-section-title' }, t('sectionSkills')),
            h('p', { className: 'lsync-section-note' }, summaryText),
          ),
          h(
            'button',
            { type: 'button', className: 'lsync-btn subtle', onClick: () => setOpen((value) => !value) },
            open ? t('collapse') : t('show'),
          ),
        ),
        open ? body : null,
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
      const [skillSync, setSkillSync] = useState(null)
      const [skillSyncError, setSkillSyncError] = useState('')
      // 首次进入先落在「连接与配对」，拿到状态后若已有连接再切回插件同步。
      const [tab, setTab] = useState('connect')
      const tabChosen = useRef(false)
      const pollSeq = useRef(0)
      const localRev = useRef(0)

      useEffect(() => {
        let alive = true
        let inflight = false
        const load = async () => {
          // 上一次轮询还没回来就跳过这一轮，慢网络下不叠加请求。
          if (inflight) return
          inflight = true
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
          } finally {
            inflight = false
          }
        }
        load()
        // 页面隐藏时不轮询（后台标签页没必要拉完整状态）；回到前台/窗口重新聚焦立即补拉一次。
        // 间隔放宽到 5 秒：写操作会就地更新状态，主动作不依赖轮询。
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return
          load()
        }, 5000)
        const onVisible = () => {
          if (typeof document !== 'undefined' && !document.hidden) load()
        }
        const onFocus = () => load()
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisible)
        }
        if (typeof window !== 'undefined') {
          window.addEventListener('focus', onFocus)
        }
        return () => {
          alive = false
          pollSeq.current += 1
          clearInterval(timer)
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisible)
          }
          if (typeof window !== 'undefined') {
            window.removeEventListener('focus', onFocus)
          }
        }
      }, [refreshTick])

      // 只在状态首次到达时决定默认页签：已连接进「插件同步」，未连接留在「连接与配对」。
      // 之后即使用户停在该页发生新连接，也不抢切页签。
      const initialTabApplied = useRef(false)
      useEffect(() => {
        if (!status || initialTabApplied.current) return
        initialTabApplied.current = true
        if (tabChosen.current) return
        const hasConnection =
          (status.devices?.length ?? 0) + (status.agent?.peerCount ?? 0) > 0 ||
          status.agent?.status === 'connected'
        if (hasConnection) setTab('sync')
      }, [status])

      const selectTab = (next) => {
        tabChosen.current = true
        setTab(next)
      }

      const beginLocalChange = () => {
        localRev.current += 1
      }

      const updatePluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync', {
          method: 'PUT',
          body: JSON.stringify(body),
        })
        // 动作期间启动的轮询可能带回旧快照，响应落库后再推进一次版本号。
        beginLocalChange()
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.pluginSync
      }

      const applyPluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/apply', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        beginLocalChange()
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.result
      }

      const resetPluginSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/reset', {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        })
        beginLocalChange()
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.pluginSync
      }

      const applyPluginPackage = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/apply-package', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        beginLocalChange()
        setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        return payload.result
      }

      // 新契约：安装对端发布、本机缺失的 npm 插件。失败抛出，由面板就地显示错误；
      // 成功时优先合并响应里的快照，并立即补拉一次 status（老后端没有这些字段时也不崩溃）。
      const installMissingPlugin = async (item) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/install', {
          method: 'POST',
          body: JSON.stringify({ pluginId: item.pluginId, fromDeviceId: item.deviceId }),
          timeoutMs: 120_000,
        })
        beginLocalChange()
        if (payload?.ok === false) throw new Error(payload.error || '安装失败')
        if (payload?.pluginSync) {
          setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        }
        setRefreshTick((value) => value + 1)
        return payload
      }

      // 新契约：确认已重启，消费待重启条目。
      const ackPluginRestart = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/plugin-sync/restart-ack', {
          method: 'POST',
          body: JSON.stringify({ pluginId: body.pluginId }),
        })
        beginLocalChange()
        if (payload?.ok === false) throw new Error(payload.error || '确认重启失败')
        if (payload?.pluginSync) {
          setStatus((current) => (current ? { ...current, pluginSync: payload.pluginSync } : current))
        }
        setRefreshTick((value) => value + 1)
        return payload
      }

      const loadSkillSync = async () => {
        try {
          const payload = await request('/api/plugin/skill-sync')
          setSkillSync(payload.skillSync)
          setSkillSyncError('')
          return payload.skillSync
        } catch (loadError) {
          setSkillSyncError(loadError.message)
          throw loadError
        }
      }

      const updateSkillSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/skill-sync', {
          method: 'PUT',
          body: JSON.stringify(body),
        })
        setSkillSync(payload.skillSync)
        setSkillSyncError('')
        return payload.skillSync
      }

      const applySkillSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/skill-sync/apply', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        setSkillSync(payload.skillSync)
        setSkillSyncError('')
        return payload.result
      }

      const removeSkillSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/skill-sync/remove', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        setSkillSync(payload.skillSync)
        setSkillSyncError('')
        return payload.result
      }

      const resetSkillSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/skill-sync/reset', {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        })
        setSkillSync(payload.skillSync)
        setSkillSyncError('')
        return payload.skillSync
      }

      const scanSkillSync = async (body) => {
        beginLocalChange()
        const payload = await request('/api/plugin/skill-sync/scan', {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        })
        setSkillSync(payload.skillSync)
        setSkillSyncError('')
        return payload.skillSync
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
            refreshError ?? h(LoadingState, { label: t('loading') }),
          ),
        )
      }
      const agent = status.agent ?? {}
      const devices = status.devices ?? []
      const peerCount = agent.peerCount ?? 0
      const agentPeers = Array.isArray(agent.peers) ? agent.peers : []
      // 主状态圆点只看真实在线连接：出站对端已连接，或核心端有在线设备，
      // 都不能用「已配置但全部错误」的对端数点亮。
      const onlineDevices = devices.filter((device) => device?.status === 'online').length
      const connected = agentPeers.some((peer) => peer?.status === 'connected') || onlineDevices > 0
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
            body: JSON.stringify({
              completed: false,
              syncLingshu: null,
              step: 'sync',
              skipInstall: false,
              installing: false,
              installStartedAt: null,
              lingshuInstalled: false,
              needsRestart: false,
              installError: null,
            }),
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

      // Skill 徽标只提示待处理项，避免把已应用的全部条目算成待办。
      const skillSummary = skillSync?.summary ?? {}
      const skillActionable =
        (skillSummary.pendingApply ?? 0) +
        (skillSummary.pendingRemove ?? 0) +
        (skillSummary.conflicts ?? 0) +
        (skillSummary.missing ?? 0)
      const tabs = [
        { id: 'connect', label: t('sectionConnect'), icon: 'link', count: devices.length + peerCount },
        { id: 'sync', label: t('sectionPlugins'), icon: 'package', count: status.pluginSync?.pending?.length ?? 0 },
        { id: 'skills', label: t('sectionSkills'), icon: 'sparkles', count: skillActionable },
        { id: 'status', label: t('sectionStatus'), icon: 'activity', count: 0 },
      ]
      const onTabKeyDown = (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const buttons = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]')]
        const index = buttons.indexOf(event.currentTarget)
        let next = index
        if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = buttons.length - 1
        else if (event.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length
        else next = (index + 1) % buttons.length
        buttons[next]?.focus()
        if (tabs[next]) selectTab(tabs[next].id)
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
          h(
            'header',
            { className: 'lsync-identity' },
            h(
              'div',
              { className: 'lsync-identity-main' },
              h(
                'span',
                { className: 'lsync-identity-mark', 'aria-hidden': 'true' },
                h(Icon, { name: 'link', size: 20 }),
              ),
              h(
                'div',
                { className: 'lsync-identity-text' },
                h('h2', { className: 'lsync-identity-name' }, t('title')),
                h(
                  'div',
                  { className: 'lsync-identity-meta' },
                  h('span', null, agent.deviceName || t('identityUnnamed')),
                  h('span', { className: 'lsync-sep', 'aria-hidden': 'true' }, '·'),
                  h('span', null, agent.deviceType || t('identityUnknownPlatform')),
                  h('span', { className: 'lsync-sep', 'aria-hidden': 'true' }, '·'),
                  h(
                    'span',
                    {
                      className: statusPillClass(connected ? 'connected' : agent.status),
                      'aria-label': t('statusLabel') + '：' + (connected ? t('connected') : agent.statusLabel || t('idle')),
                    },
                    h('span', { className: 'lsync-dot ' + (connected ? 'online' : ''), 'aria-hidden': 'true' }),
                    connected ? t('connected') : agent.statusLabel || t('idle'),
                  ),
                ),
              ),
            ),
            h(
              'div',
              { className: 'lsync-identity-actions' },
              h('span', { className: 'lsync-pill' }, t('deviceCount').replace('{n}', String(devices.length))),
              h('span', { className: 'lsync-pill' }, t('peerCount').replace('{n}', String(peerCount))),
              h(
                'button',
                {
                  type: 'button',
                  className: 'lsync-btn primary',
                  onClick: () => {
                    selectTab('connect')
                    document.getElementById?.('lsync-tab-connect')?.focus()
                  },
                },
                h(Icon, { name: 'link', size: 14 }),
                t('connectAction'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'lsync-icon-btn',
                  'aria-label': t('onboardRestart'),
                  title: t('onboardRestart'),
                  onClick: restartOnboarding,
                },
                h(Icon, { name: 'refresh', size: 15 }),
              ),
            ),
          ),
          h(
            'div',
            { className: 'lsync-tabs', role: 'tablist', 'aria-label': t('navLabel') },
            tabs.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  role: 'tab',
                  id: 'lsync-tab-' + item.id,
                  'aria-selected': String(tab === item.id),
                  'aria-controls': 'lsync-panel-' + item.id,
                  'aria-label': item.label,
                  title: item.label,
                  tabIndex: tab === item.id ? 0 : -1,
                  className: 'lsync-tab',
                  'data-active': String(tab === item.id),
                  onClick: () => selectTab(item.id),
                  onKeyDown: onTabKeyDown,
                },
                h(Icon, { name: item.icon, size: 15 }),
                h('span', { className: 'lsync-tab-label' }, item.label),
                item.count ? h('span', { className: 'lsync-tab-count' }, String(item.count)) : null,
              ),
            ),
          ),
          h(
            'div',
            { className: 'lsync-views' },
            h(
              'section',
              {
                role: 'tabpanel',
                id: 'lsync-panel-sync',
                'aria-labelledby': 'lsync-tab-sync',
                hidden: tab !== 'sync',
                className: 'lsync-view',
              },
              h(PluginSyncPanel, {
                t,
                sync: status.pluginSync,
                onUpdate: updatePluginSync,
                onApply: applyPluginSync,
                onApplyPackage: applyPluginPackage,
                onInstallMissing: installMissingPlugin,
                onAckRestart: ackPluginRestart,
                onReset: resetPluginSync,
              }),
            ),
            h(
              'section',
              {
                role: 'tabpanel',
                id: 'lsync-panel-skills',
                'aria-labelledby': 'lsync-tab-skills',
                hidden: tab !== 'skills',
                className: 'lsync-view',
              },
              h(SkillSyncPanel, {
                t,
                skillSync,
                error: skillSyncError,
                onLoad: loadSkillSync,
                onUpdate: updateSkillSync,
                onApply: applySkillSync,
                onRemove: removeSkillSync,
                onReset: resetSkillSync,
                onScan: scanSkillSync,
              }),
            ),
            h(
              'section',
              {
                role: 'tabpanel',
                id: 'lsync-panel-connect',
                'aria-labelledby': 'lsync-tab-connect',
                hidden: tab !== 'connect',
                className: 'lsync-view',
              },
              h(ConnectPanel, { t, status }),
            ),
            h(
              'section',
              {
                role: 'tabpanel',
                id: 'lsync-panel-status',
                'aria-labelledby': 'lsync-tab-status',
                hidden: tab !== 'status',
                className: 'lsync-view',
              },
              h(StatusPanel, { t, status }),
            ),
          ),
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
