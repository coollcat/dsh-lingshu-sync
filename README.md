# 灵枢同步（dsh-lingshu-sync）

DSH 插件：设备之间通过**一次性配对链接**建立连接，自动检测 / 安装 / 配置灵枢（dsh-memory）记忆根，并实时管理已连接设备。

**双向**：每个实例同时具备「核心」（生成链接、提供记忆接口）与「接入」（使用链接、同步记忆）两种能力，可按需组成中心化或去中心化拓扑。


## 功能

- **作为核心**：选择连接模式（SSH / 局域网 / 公网）→ 填写参数 → 生成一次性配对链接（24 小时有效，配对一次即失效）→ 设备列表实时更新。
- **接入其他设备**：填写唯一设备名称 + 粘贴配对链接 → 自动配对、建立通道、检测灵枢（缺失则静默安装）、写入记忆根、心跳与增量同步；可同时接入多个核心。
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

1. Web 端：**设置 → 灵枢同步**，选择连接模式并填写参数。
2. 点击「生成一次性配对链接」，得到 `lingshu-sync://pair?code=…&mode=…&server=…&path=…` 与配对码。
3. 桌面端：**设置 → 灵枢同步**，填写设备名称（必填、唯一），粘贴配对链接，点击「连接」。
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

## 记忆同步与写租约

- 桌面端每 5 秒拉取清单，按 `mtime/size` 增量下载 / 上传。
- 上传前必须取得**写租约**（60 秒 TTL），同一时间只有一台设备写入记忆库。
- 冲突时保留 `.conflict-<时间戳>` 副本；锁文件与 `.git` 元数据不参与同步。

## 数据位置

| 内容 | 位置 |
|---|---|
| 配对码 / 设备 / 模式参数 | `~/.lingshu-sync/<role>/registry.json` |
| Web 端记忆根 | `$MDCG_ROOT` 或 `~/.dsh/.dsh-memory/data/mdcg` |
| 对端列表 / token / 日志 | `~/.lingshu-sync/<role>/agent/{config.json,agent.log}` |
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

39 个测试覆盖：配对码与过期、一次性链接、设备类型与时间格式、名称唯一性、心跳在线/离线、SSE、记忆同步与租约、路径越界、SSH 参数、延迟验收、安装失败日志、端到端配对。

## 安全与限制

- 设备 token 只落盘哈希（sha256），明文仅返回一次；桌面端配置文件权限 `0600`。
- 配对接口按 IP 限流；配对码字母表去掉易混字符。
- 插件路由：配对码/设备 token 相关端点允许匿名访问（由配对码与 token 保护），其余界面接口要求 DSH 所有者会话。
- 同步不是实时块设备：租约防并发写，但网络盘上的文件锁不可靠，请保持单写者纪律。
