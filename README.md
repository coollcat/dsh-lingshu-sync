# dsh同步（dsh-lingshu-sync）

DSH 插件：设备之间通过**一次性配对链接**建立连接，自动检测 / 安装 / 配置灵枢（dsh-memory）记忆根，并实时管理已连接设备。

**双向**：每个实例同时具备「核心」（生成链接、提供记忆接口）与「接入」（使用链接、同步记忆）两种能力，可按需组成中心化或去中心化拓扑。


## 功能

- **首次引导**：第一次打开按「是否同步灵枢 → 检查/安装灵枢 → 建立连接」走一遍；安装会把灵枢装进当前 DSH profile 并启用，插件页可见，需要重启时会明确提示；选择「暂不同步」或「跳过安装，仅连接」后，连接默认不安装、不改写灵枢（之后可在接入面板勾选启用）。完成后可在插件页重新引导。
- **作为核心**：选择连接模式（SSH / 局域网 / 公网）→ 填写参数 → 生成一次性配对链接（24 小时有效，配对一次即失效）→ 设备列表实时更新。
- **接入其他设备**：填写唯一设备名称 + 粘贴配对链接（只粘贴配对码时填写核心地址，会自动识别 `/lingshu-sync` 挂载前缀）→ 默认先检测/安装灵枢并合并旧记忆根，再配对、建立通道、心跳与增量同步；关闭「连接时检测并配置灵枢」则只同步文件与插件；配对后失败会撤销设备登记，可同名重试；可同时接入多个核心。
- **插件同步**：逐个确认插件是否跨设备同步；实验性插件固定不同步，DSH 自带插件只能同步设置，需同步的插件逐项勾选同步项，本地开发的插件还能点对点同步代码包。另支持 Fairy 皮肤设置、地图/搜索/余额 API Key（白名单）与灵枢静音状态同步。
- **桌面兼容与连接修复**：自动识别 Desktop profile；完整配对链接优先于旧核心地址；重新生成配对码会吊销旧码；连接失败会恢复一次性配对码；SSH 隧道退出后自动清理并重连。
- **Skill 同步**：每台设备声明自己的位置（服务器 / 本地），每个 skill 选择「仅服务器 / 仅本地 / 两端 / 关闭」；声明跨设备收敛，内容逐文件校验后落地，旧副本先备份，不由本插件管理的同名目录必须确认后才替换。
- 设备列表字段：名称、备注名、类型（按 OS 自动识别）、上线时间 `YYYY-MM-DD HH:mm`、连接模式、在线状态、延迟；已接入设备可随时删除（二次确认）。
- **设备备注名**：设备列表中每台设备可点「备注」手动设置展示名（如「家里的电脑」，≤40 字符，留空恢复设备名称）。备注名不是配对名称，不影响唯一性校验；用于界面展示与记录来源标签。
- 设备名称重复会被拒绝并提示「名称已存在，请修改」；安装失败返回完整命令日志，状态标记为「错误」。

## 安装

要求 DSH `^0.3.0-rc.1 || ^0.4.0-alpha.1`（`engines.dsh`）。

```bash
git clone https://github.com/coollcat/dsh-lingshu-sync.git dshsync
```

然后在 DSH 中安装：插件管理器 → 添加插件 → 本地目录，或：

```bash
dsh plugin --profile web add /path/to/dshsync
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
3. 桌面端：**插件 → dsh同步 → 输入连接**，填写设备名称（必填、唯一），粘贴配对链接（或配对码 + 核心地址），点击「连接」。默认勾选「连接时检测并配置灵枢」；不想安装或改写灵枢时取消勾选。
4. 桌面端依次执行：检查并配置灵枢（取消勾选则跳过）→ 配对 → 建立通道（SSH 隧道 / 局域网直连 / 公网 HTTPS）→ 心跳与同步。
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
- 首次同步没有基线、两端都有不同内容时同样以远端为准并保留本地冲突副本，不凭 mtime 直接覆盖任一端。
- 冲突副本按内容去重，同一路径最多保留 3 份，避免追加型日志无限膨胀。
- `.conflict-*` 副本不参与新客户端的拉取与推送；锁文件与 `.git` 元数据同样不参与。
- 兼容旧客户端：服务端清单与协议保持不变，旧客户端仍按原行为工作；新客户端只是忽略冲突副本。
- 写入使用同目录临时文件 + rename，读端不会看到半个文件。

## 插件同步

插件页的「dsh同步」标签顶部是设备身份栏（设备名、平台、连接状态），下面用四个分段页签组织：
**连接与配对 / 插件同步 / Skill 同步 / 运行状态**。尚未连接任何设备时默认进入「连接与配对」，已有连接时默认进入「插件同步」。插件同步页签默认只列第三方插件；
「创建连接 / 输入连接」与已接入设备管理都在「连接与配对」页签。

插件同步清单默认只展开需要处理的内容，分三组：

- **待确认**：还没决定是否同步的插件，逐个给「设为需同步 / 设为不同步」；多个时可一键全部设为不同步。
- **需同步**：默认折叠成一行摘要（版本、来源、已选同步项数量、是否发布代码包），点「展开设置」才展开字段与代码同步设置；每个字段前有勾选框，只有勾选的项才会发布，另有「全选 / 全不选 / 用当前值」。
- **不同步**：默认收起，只显示数量；展开后可逐个「恢复」回待确认。实验性插件固定在这里，不能恢复。

自带插件默认不在清单里；有可同步设置时，清单下方会出现可折叠的
「DSH 自带插件（仅同步设置）」，选择后只同步设置项，永不同步代码。

插件按四类处理，**逐个确认，不猜测**：

| 分类 | 含义 | 界面行为 |
|---|---|---|
| `builtin` | DSH 自带插件（`@deepseek-ai/*`） | 默认不显示；可折叠分组里可改为仅同步设置 |
| `no-sync` | 明确不同步（如同步插件自身、实验性插件） | 只显示分类，不显示同步设置 |
| `sync` | 需要同步 | 显示并允许配置同步项 |
| `pending` | 无法确认 | 标注“待确认”，等待用户确认后才进入同步 |

需同步插件的配置项来自运行时插件配置（DSH `settings` 服务的 `describe`/`mutate` 与实际返回的
schemastery schema，含嵌套对象、联合选项、数值范围与密钥标记），逐项列出并由用户勾选；
未勾选的项不发布。DSH settings 里的普通密钥字段（token/secret/password/api key 等）仍不参与同步。
没有把配置/字段标记为可运行时编辑（volatile）的插件只显示说明，不显示可保存的字段。

插件自有设置与 Key 同步（需要当前 profile 能访问 DSH 主目录与凭据服务）：

- **Fairy 皮肤**：`~/.dsh/storages/fairy-skin/settings.json` 中的外观、地图、会话/输入框宽度、优化模型等设置按字段列出并发布；`hiddenPlugins` 不参与。
- **地图/搜索/余额 Key**：通过 DSH `credentials` 服务的白名单同步：Fairy 的 `AMAP_API_KEY`、`TENCENT_MAP_KEY`、`OPENCODE_GO_API_KEY`、`DEEPSEEK_API_KEY`，以及 `dsh-free-search` 的引擎 Key（Tavily、Exa、Firecrawl、SerpApi、SerpBase、DeepSeek 官方等 28 个）。界面只显示「本机已配置/未配置」，不返回明文；发布文档中的密钥值会在快照接口脱敏。
- **灵枢静音**：`lingshu-mute` 的 `mute.json`（会话级/工作区级静音）作为同步项发布，可被其他设备应用。

自有设置、Key 与静音状态由主机每 5 秒检测一次变化并自动重发，不依赖页面可见或手动重启。

页面每 5 秒拉一次状态（隐藏时暂停，回到前台或窗口聚焦立即补拉）；状态接口不等待配置刷新，
配置刷新在后台合流执行。DSH settings 的描述在 6 秒内复用、凭据与自有设置巡检在 3 秒内复用最近结果，
写操作后立即失效，避免轮询时反复向 settings 服务全量取 schema。
这些密钥与静音状态会写入 `_plugin_sync/devices/<deviceId>.json`，并随记忆同步到达核心服务器，
因此**只能在自有可信服务器上启用**；不再需要的 Key 请在凭据管理里删除并取消勾选。

每台设备把自己的分类与选定配置发布到**所有参与记忆同步的根目录**下的
`_plugin_sync/devices/<deviceId>.json`（Web 核心端是 `memoryRoot`，桌面端是
`syncRoot`），其他设备经既有记忆同步通道读取。每个文件只有一个写者，
因此多设备同时使用不会互相覆盖；读端按设备 id 合并，不会重复。

对端推送的更新与新插件**不会自动应用**：页面会弹窗列出待确认项，用户点击
「应用 / 全部应用」后才同步到本机；应用后会重新发布本机的值，让其他设备继续收敛；
已确认的更新按内容指纹记录，不会重复弹窗。

### 首次连接与同步范围

- 记忆根按「显式配置 > `$MDCG_ROOT` > 灵枢 `paths.json` > 默认位置」解析；连接后灵枢根被改写，记忆接口也会跟着切换。
- 改写灵枢记忆根前，旧根的记忆文档会合并进新根：只补缺失文件、不覆盖新根已有内容；`_*` 内部状态不迁移。运行中的灵枢需要重启后才会使用新根。
- 跨设备只同步记忆文档与 `_plugin_sync` 发布目录；索引、锁、审计日志、热数据等内部状态不参与同步。
- 首次同步没有基线时，本地版本一律保留为冲突副本，不会因为「单路径最多 3 份」被删掉。

本地开发、没有 GitHub 等远端来源的插件，可在确认后勾选“点对点同步插件代码”：

- 代码包发布到 `_plugin_sync/packages/<deviceId>/<插件名>/`，默认排除
  `node_modules`、`.git`、缓存与冲突副本；
- 其他设备安装前逐个文件校验 SHA-256；
- 安装会备份旧目录、写入 profile 的 `node_modules`，并把依赖改为 `file:` 指向该目录；
- **需要重启 DSH 才能加载新插件**。

## Skill 同步

DSH 的 skill 就是 `~/.dsh/skills/<name>/SKILL.md` 这样的普通目录（或平铺的 `<name>.md`），
不需要注册表。插件把每台设备的 skill 清单与选择发布到记忆根的 `_skill_sync`：

- `_skill_sync/devices/<deviceId>.json`：设备位置（`server` / `local`）、每个 skill 的模式
  （`server` 仅服务器 / `local` 仅本地 / `both` 两端 / `off` 关闭）以及内容清单。
- `_skill_sync/packages/<deviceId>/<skill>/`：skill 文件包，逐文件记录大小与 SHA-256。

同一 skill 的声明按时间戳收敛（新的胜出，平局按设备 id）；每台设备根据自己的位置判断是否应该落地。
应用时逐文件校验哈希、拒绝路径越界，目标已存在时先备份；不由本插件管理的同名内容、或本机已改过的副本，
必须显式确认（`force`）才会替换/删除。关闭某个 skill 只会移除本插件管理过的副本，并保留备份。

配置项：

```yaml
- id: lingshu-sync
  name: 'dsh-lingshu-sync'
  config:
    site: auto          # auto | server | local（auto 按 profile 目录判断）
    skillRoot: ~/.dsh/skills
```

默认排除 `.git`、`node_modules`、缓存、锁文件与冲突副本；包含密钥文件名或疑似密钥内容的 skill 不会发布。
落地到被监听的 skill 根目录后 DSH 会自动发现，无需重启。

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
| POST | `/pairings/:code/restore` | 连接失败回滚：设备 token 鉴权后把一次性配对码恢复为未使用 |
| POST | `/memory/lease` | `{action: acquire\|renew\|release}` |
| GET/POST | `/plugin/status`、`/plugin/connect`、`/plugin/disconnect` | 插件自身状态与桌面端连接 |
| GET/PUT | `/plugin/plugin-sync` | 读取 / 更新插件同步分类与同步项 |
| POST | `/plugin/plugin-sync/apply` | 把对端已发布的配置应用到本机（经 DSH settings / 凭据服务 / 插件自有存储） |
| POST | `/plugin/plugin-sync/apply-package` | 安装对端点对点发布的插件代码包（校验哈希、备份、需重启） |
| POST | `/plugin/plugin-sync/install` | 按对端发布的版本号安装缺失的 npm 插件 |
| POST | `/plugin/plugin-sync/restart-ack` | 确认已重启并消费待重启提示 |
| GET/PUT | `/plugin/skill-sync` | 读取 / 更新 skill 同步状态（本机位置、每个 skill 的模式） |
| POST | `/plugin/skill-sync/apply` | 应用 skill（单个或全部；冲突需 `force`） |
| POST | `/plugin/skill-sync/remove` | 移除本插件管理的 skill 副本（备份） |
| POST | `/plugin/skill-sync/reset` | 清空本机声明并重新发布 |
| POST | `/plugin/skill-sync/scan` | 重新扫描并发布本机 skill |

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

125 个测试覆盖：配对码与过期、一次性链接、设备类型与时间格式、名称唯一性、心跳在线/离线与错误恢复、核心地址挂载前缀识别与旧对端前缀恢复、重连退避、SSE、记忆同步与租约、冲突收敛与副本隔离、首次同步不丢任一端、插件分类与发布、真实 schemastery schema 字段展开、插件包安装、skill 扫描/发布/收敛/应用/备份/冲突/路径越界、路径越界、路由错误与鉴权、SSH 参数与进程失败、延迟验收、安装失败日志、端到端配对。

## 安全与限制

- 设备 token 只落盘哈希（sha256），明文仅返回一次；桌面端配置文件权限 `0600`。
- 配对接口按 IP 限流；配对码字母表去掉易混字符。
- SSH 子进程启动失败或提前退出会立即返回错误并停止等待端口，不会拖垮 DSH Host。
- 对端心跳连续失败约 30 秒后标记为错误，服务恢复后自动回到已连接；设备凭证失效会暂停同步并提示重新配对。
- 插件路由：配对码/设备 token 相关端点允许匿名访问（由配对码与 token 保护），其余界面接口要求 DSH 所有者会话。
- 同步不是实时块设备：租约防并发写，但网络盘上的文件锁不可靠，请保持单写者纪律。
