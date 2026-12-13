# dsh同步（dsh-lingshu-sync）

DSH 插件：设备之间通过**一次性配对链接**建立连接，自动检测 / 安装 / 配置灵枢（dsh-memory）记忆根，并实时管理已连接设备。

**双向**：每个实例同时具备「核心」（生成链接、提供记忆接口）与「接入」（使用链接、同步记忆）两种能力，可按需组成中心化或去中心化拓扑。


## 功能

- **首次引导**：第一次打开按「是否同步灵枢 → 检查/安装灵枢 → 建立连接」走一遍；完成后可在插件页重新引导。
- **作为核心**：选择连接模式（SSH / 局域网 / 公网）→ 填写参数 → 生成一次性配对链接（24 小时有效，配对一次即失效）→ 设备列表实时更新。
- **接入其他设备**：填写唯一设备名称 + 粘贴配对链接 → 自动配对、建立通道、检测灵枢（缺失则静默安装）、写入记忆根、心跳与增量同步；可同时接入多个核心。
- **插件同步**：逐个确认插件是否跨设备同步；DSH 自带插件不同步，需同步的插件可配置同步项，本地开发的插件还能点对点同步代码包。
- 设备列表字段：名称、类型（按 OS 自动识别）、上线时间 `YYYY-MM-DD HH:mm`、连接模式、在线状态、延迟；已接入设备可随时删除（二次确认）。
- 设备名称重复会被拒绝并提示「名称已存在，请修改」；安装失败返回完整命令日志，状态标记为「错误」。

## 安装

要求 DSH `^0.3.0-rc.1`（`engines.dsh`）。

```bash
git clone https://github.com/coollcat/dsh-lingshu-sync.git
```

然后在 DSH 中安装：插件管理器 → 添加插件 → 本地目录，或：

```bash
dsh plugin --profile web add /path/to/dsh-lingshu-sync
```

同一份插件按运行环境自动切换角色：

| 运行环境 | 角色 | 行为 |
|---|---|---|
| `web` profile（服务器） | Web 端 | 配对码、设备注册、SSE、记忆目录同步接口 |
| `desktop` profile（桌面） | 桌面端 | 配对、灵枢检测/安装/配置、心跳与同步 |

也可在插件配置里显式指定：

```yaml
- id: lingshu-sync
  name: 'dsh-lingshu-sync'
  config:
    role: web            # auto | web | desktop
    dataDir: ~/.lingshu-sync/web
    memoryRoot: ~/.dsh/.dsh-memory/data/mdcg
    syncRoot: ~/.lingshu-sync/memory
```

## 使用流程

1. Web 端：**插件 → dsh同步 → 创建连接**，选择连接模式并填写参数。
2. 点击「生成一次性配对链接」，得到 `lingshu-sync://pair?code=…&mode=…&server=…&path=…` 与配对码。
3. 桌面端：**插件 → dsh同步 → 输入连接**，填写设备名称（必填、唯一），粘贴配对链接，点击「连接」。
4. 桌面端依次执行：配对 → 建立通道（SSH 隧道 / 局域网直连 / 公网 HTTPS）→ 检测灵枢（缺失则静默安装）→ 写入记忆根 → 心跳与同步。
5. Web 端设备列表出现该设备，状态「在线」并显示延迟。


## 拓扑模式

| 模式 | 做法 | 适用 |
|---|---|---|
| 中心化 | 一台设备作为核心生成链接，其余设备都接入它 | 有一台常开的服务器/主机 |
| 去中心化 | 每台设备都生成链接，并互相接入对方的链接 | 无固定核心，设备间对等同步 |

两种模式不需要开关：谁生成链接、谁接入链接，拓扑就自然形成。同一台设备可以同时是多个核心的接入端，也可以同时被多个设备接入。

## 三种连接模式

| 模式 | 通道 | 适用场景 |
|---|---|---|
| SSH | 本机 `ssh -N -L` 隧道 → 同步服务端口 | 跨网段、公网，加密由 SSH 提供 |
| 局域网 (LAN) | 直接 HTTP 到局域网地址 | 同一局域网，延迟最低（验收 < 100ms） |
| 公网 (Public) | 直接 HTTPS 到公网地址 | 有公网域名与证书 |

> 灵枢本身只读写本地目录（MCP 走 stdio，没有网络模式）。三种模式配置的是**桌面端到 Web 端记忆目录的通道**：通道建立后，灵枢照常使用本地目录，由同步服务增量同步文件。

## 记忆同步、写租约与冲突

- 桌面端每 5 秒拉取清单，按 `mtime/size` 增量下载 / 上传。
- 上传前必须取得**写租约**（60 秒 TTL），同一时间只有一台设备写入记忆库。
- 每个对端维护独立的同步基线（`<状态目录>/sync/<对端 id>.json`），用来区分「只有一端改了」与「两端都改了」。
- 两端都改时：**远端版本为准**（多客户端最终收敛），本地版本保留为
  `<文件>.conflict-<设备短 id>-<毫秒时间戳>`，不会丢失。
- 冲突副本按内容去重，同一路径最多保留 3 份，避免追加型日志无限膨胀。
- `.conflict-*` 副本不参与新客户端的拉取与推送；锁文件与 `.git` 元数据同样不参与。
- 兼容旧客户端：服务端清单与协议保持不变，旧客户端仍按原行为工作；新客户端只是忽略冲突副本。
- 写入使用同目录临时文件 + rename，读端不会看到半个文件。

## 插件同步

插件页的「dsh同步」标签是**单页面**：最上方是插件同步清单（只列第三方插件），
往下是「创建连接 / 输入连接」两个按钮与对应面板，最后是运行状态。

插件按四类处理，**逐个确认，不猜测**：

| 分类 | 含义 | 界面行为 |
|---|---|---|
| `builtin` | DSH 自带插件（`@deepseek-ai/*`） | 不在列表中显示（只列第三方插件） |
| `no-sync` | 明确不同步（如同步插件自身） | 只显示分类，不显示同步设置 |
| `sync` | 需要同步 | 显示并允许配置同步项 |
| `pending` | 无法确认 | 标注“待确认”，等待用户确认后才进入同步 |

需同步插件的配置项来自运行时插件配置（DSH `settings` 服务）与插件自身 schema，逐项列出；
**密钥类字段（token/secret/password/api key 等）永远不参与同步**。

每台设备把自己的分类与选定配置发布到记忆根下的
`_plugin_sync/devices/<deviceId>.json`，其他设备经既有记忆同步通道读取。
每个文件只有一个写者，因此多设备同时使用不会互相覆盖。

对端推送的更新与新插件**不会自动应用**：页面会弹窗列出待确认项，用户点击
「应用 / 全部应用」后才同步到本机；已确认的更新按内容指纹记录，不会重复弹窗。

本地开发、没有 GitHub 等远端来源的插件，可在确认后勾选“点对点同步插件代码”：

- 代码包发布到 `_plugin_sync/packages/<deviceId>/<插件名>/`，默认排除
  `node_modules`、`.git`、缓存与冲突副本；
- 其他设备安装前逐个文件校验 SHA-256；
- 安装会备份旧目录、写入 profile 的 `node_modules`，并把依赖改为 `file:` 指向该目录；
- **需要重启 DSH 才能加载新插件**。

## 数据位置

| 内容 | 位置 |
|---|---|
| 配对码 / 设备 / 模式参数 | `~/.lingshu-sync/<role>/registry.json` |
| Web 端记忆根 | `$MDCG_ROOT` 或 `~/.dsh/.dsh-memory/data/mdcg` |
| 对端列表 / token / 日志 | `~/.lingshu-sync/<role>/agent/{config.json,agent.log}` |
| 插件同步策略 / 基线 | `~/.lingshu-sync/<role>/agent/{plugin-sync.json,sync/*.json}` |
| 插件代码包 / 备份 | 记忆根 `_plugin_sync/packages/`；`~/.lingshu-sync/<role>/agent/plugin-backup/` |
| 桌面端同步目录（= 灵枢记忆根） | `~/.lingshu-sync/memory` |
| 灵枢路径配置 | `$DSH_HOME/.dsh-memory/paths.json` 或 `~/.dsh/.dsh-memory/paths.json` |

## 独立运行（不经 DSH）

引擎与界面也可独立跑，便于调试：

```bash
node server/index.js --host 0.0.0.0 --port 7787   # Web 端 + 自带页面
node desktop/index.js ui --port 7788              # 桌面端设置页
```

## HTTP API

挂在 DSH Web 的 `/lingshu-sync/api` 前缀下（独立运行时为 `/api`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health`、`/ping` | 健康检查 / 延迟探测 |
| POST | `/pairing` | `{mode, profile}` → 生成配对码与链接 |
| GET | `/pairing/:code` | 配对码状态（过期、已使用、已配对数量、最近错误） |
| POST | `/pair` | `{code, deviceName, os}` → 设备与 token（一次性） |
| GET | `/devices` | 设备列表 |
| GET | `/events` | SSE 实时设备事件 |
| POST | `/devices/:id/heartbeat` | 心跳（Bearer token） |
| GET/PUT | `/profiles/:mode` | 读取 / 保存模式参数 |
| GET | `/info` | 当前地址与参数 |
| GET | `/memory/manifest` | 记忆文件清单（需设备凭证） |
| GET/PUT/DELETE | `/memory/file?path=` | 读写删除（写需租约） |
| POST | `/memory/lease` | `{action: acquire\|renew\|release}` |
| GET/POST | `/plugin/status`、`/plugin/connect`、`/plugin/disconnect` | 插件自身状态与桌面端连接 |
| GET/PUT | `/plugin/plugin-sync` | 读取 / 更新插件同步分类与同步项 |
| POST | `/plugin/plugin-sync/apply` | 把对端已发布的配置应用到本机（经 DSH settings） |
| POST | `/plugin/plugin-sync/apply-package` | 安装对端点对点发布的插件代码包（校验哈希、备份、需重启） |

## 验收标准对应

| 验收项 | 实现 / 测试 |
|---|---|
| 局域网配对后延迟 < 100ms | `test/latency.test.js`（真实局域网地址 20 次往返中位数）；插件实测 10.2ms |
| 安装失败弹出明确错误日志 | `lib/lingshu.js` 返回完整命令日志；`test/lingshu.test.js`、`test/agent.test.js` |
| 设备名称重复时阻止并提示「名称已存在，请修改」 | `lib/registry.js` 返回 409；`test/registry.test.js`、`test/server.test.js` |
| 配对码 24 小时有效、过期重新生成 | `CODE_TTL_MS`；`test/registry.test.js`、`test/server.test.js` 假时钟 |
| 多核心互连（去中心化） | `test/agent.test.js`「同一设备可同时接入两个核心」 |
| 配对链接一次性 | 配对成功后 `usedAt` 置位，再次使用返回 410「配对链接已被使用，请重新生成」 |

## 测试

```bash
node --test test/
```

54 个测试覆盖：配对码与过期、一次性链接、设备类型与时间格式、名称唯一性、心跳在线/离线、SSE、记忆同步与租约、冲突收敛与副本隔离、插件分类与发布、插件包安装、路径越界、SSH 参数、延迟验收、安装失败日志、端到端配对。

## 安全与限制

- 设备 token 只落盘哈希（sha256），明文仅返回一次；桌面端配置文件权限 `0600`。
- 配对接口按 IP 限流；配对码字母表去掉易混字符。
- 插件路由：配对码/设备 token 相关端点允许匿名访问（由配对码与 token 保护），其余界面接口要求 DSH 所有者会话。
- 同步不是实时块设备：租约防并发写，但网络盘上的文件锁不可靠，请保持单写者纪律。
