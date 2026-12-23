# workbuddy-global-checkin

DeepSeek Harness（DSH）插件：**WorkBuddy 国际版每日自动签到领积分**。

- 账号列表**只读**取自 [`dsh-connect-workbuddy`](https://www.npmjs.com/package/dsh-connect-workbuddy) 的国际版凭据库（`$DSH_HOME/workbuddy-vault/global/*.json`），不写入、不刷新、不切换登录态。
- 不需要逐个切换账号：一次运行对所有国际版账号统一签到。
- 请求头模拟 WorkBuddy 官方桌面客户端（`User-Agent: WorkBuddy/5.8.3`、`X-CodeBuddy-Request: 1` 等），直接调用官方 billing 签到接口。
- 自带设置页 UI、Agent 工具和命令行工具。

> 非官方插件，与 WorkBuddy / CodeBuddy 官方无关。使用的是官方客户端自身调用的接口，官方调整接口或规则后可能失效，详见文末「风险与限制」。

---

## 功能

| 能力 | 说明 |
| --- | --- |
| 自动签到 | 每天以本地时间 `checkinHour`（默认 08:00）为中心，在前后 30 分钟内随机取一个时间点自动执行一次；电脑当时关机/休眠则下次启动后补签 |
| 失败重试 | 有账号失败时每 `retryMinutes`（默认 30 分钟）重试一次；当天全部成功后不再重复调用领取接口 |
| 幂等安全 | 已签到账号只会查状态，不会重复领取；服务端本身也是每账号每日一次 |
| 已签即止 | 某账号当天确认已签到后，当天不再请求签到状态接口、不再尝试领取：保持「今日已签 +x」提示，只刷新可用积分（余额）；跨天后自动重新读取状态 |
| 手动签到 | 设置页「立即全部签到」或单个账号行内「签到」按钮 |
| 状态总览 | 今日已签 x/y、今日签到积分、可用积分合计（各账号真实可用额度之和）、下次自动签到时间、连续天数、本月累计天数、里程碑 |
| 账号范围 | 默认全部国际版账号；可在设置里用白名单 `includeAccountIds` / 黑名单 `excludeAccountIds` 限定 |
| Agent 工具 | 对话中可让 DSH 调用 `workbuddy_global_checkin`（`status` / `checkin`） |
| CLI | `workbuddy-global-checkin status\|checkin\|doctor [--json]` |
| 安全 | 状态文件不保存任何 token；文件权限 `0600`；路由仅回环可访问并校验 Host/Origin/Sec-Fetch-Site |

## 工作原理

1. **读取账号**：扫描 `$DSH_HOME/workbuddy-vault/global/*.json`（`DSH_HOME` 默认 `~/.dsh`），只取 `accountId`、`account.uid`、`account.nickname`、`account.enterpriseId`、`auth.accessToken`、`auth.expiresAt`、`auth.domain`；过滤非国际域名的条目；**不读取 `refreshToken`**。
2. **设备标识**：`X-Machine-ID` / `X-Session-ID` 由 `sha256("dsh-connect-workbuddy/device/v1\0" + salt + "\0" + purpose + "\0" + uid)` 派生（取前 36 位十六进制）。`salt` 存在 `$DSH_HOME/.workbuddy-device.json`（`0600`，首次自动生成）。真实设备令牌 `X-Device-Token` 只能由官方 SDK 生成，本插件**不伪造**。
3. **调用接口**（`codebuddy.ai` 域自动改用 `https://www.codebuddy.ai`）：
   - 签到状态：`POST /v2/billing/meter/checkin-activity-status`，body `{}`
   - 领取奖励：`POST /v2/billing/meter/daily-checkin`，body `{}`
   - 可用积分：`POST /v2/billing/meter/get-user-resource`，body `{PageNumber:1, PageSize:100, ProductCode:"p_tcaca", Status:[0,3], PackageEndTimeRangeBegin, PackageEndTimeRangeEnd}`（只读；企业账号在个人资源列表为空时回退 `POST /billing/meter/get-enterprise-user-usage`，按 `limitNum - credit` 计算剩余）
4. **积分口径**：
   - **可用积分合计** = 各账号 `get-user-resource` 返回的可用额度之和：月包（`CapacityType: 4`）取 `CycleCapacityRemain`，一次性包取 `CapacityRemain`；忽略空包、已过期一次性包和非 credit 单位的包；按官方客户端显示习惯四舍五入为整数（例如 78.76 → 79）。
   - **今日签到积分** = 签到接口的 `today_credit`（含当日基础奖励与里程碑奖励）。
   - 签到接口的 `total_credits` 是累计签到所得，不等于可用余额，仅保留在数据里，不再作为「可用积分」展示。
5. **本地判定**：`expiresAt` 已过期的账号直接标记为「登录态失效」，不发请求；需要在 `dsh-connect-workbuddy` 里重新登录以刷新凭据。
6. **串行与间隔**：账号逐个处理，间隔约 600ms（另加 0–199ms 按账号 id 抖动）；单个账号失败不影响其他账号。可用积分读取失败不会让签到失败，会保留上一次已知数值。
7. **已签即止（按本地日期）**：缓存中记录账号的签到日期 `checkedDay`。当天已确认签到的账号：
   - 自动调度：当天任务已成功（`done-today`）后不再触发；重启后同样不会重复执行。
   - 手动「立即全部签到」「刷新状态」、Agent 工具 `status`、CLI `status`：这些账号**不再请求** `checkin-activity-status`，也不调用 `daily-checkin`，只调用 `get-user-resource` 刷新可用积分，并保留原有「今日已签 +x」、连续天数、本月累计天数等签到结果。
   - 面板每 15 秒轮询 `/state` 只读本地缓存，不发任何上游请求。
   - 跨过本地零点后，缓存的「已签」不再算作今天：状态回到「今日待签/未检查」，下一次刷新或自动任务会重新读取签到状态。未签到或状态未知的账号照常读取状态。
8. **持久化与调度**：运行结果写入 `$DSH_HOME/workbuddy-global-checkin/state.json`（原子写、`0600`），其中 `dailyTarget` 记录当天随机触发时刻；`run.lock` 做跨进程互斥（10 分钟视为陈旧锁）。调度器为纯函数判定，重启 DSH 后依据 `lastRun` 决定是否补签，不会重复领取。

### 调度规则

`autoCheckin` 开启时，每次 tick（约每 30 秒）：

- 当天随机触发时刻之前：等待（`before-window`，`nextRunAtMs` 为该时刻）。
- 到达随机触发时刻后：
  - 上次结果全部成功且账号数量未变 → 当天结束，下次运行 = 次日的随机时刻（`done-today`）。
  - 全部成功但账号数量变化（新增/移除了账号）→ 立即对当前账号重跑（`accounts-changed`）。
  - 存在失败 → 距上次运行满 `retryMinutes` 后重试（`retry`），未满则等待（`retry-wait`）。
- 跨天（`lastRun.day` 不是今天）→ 重新执行。

**随机时间与跨日边界**：随机偏移由本地日期、`checkinHour` 与设备盐经 SHA-256 派生，范围为 `[-30, +30]` 分钟；同一天多次 tick 或重启 DSH 不会重抽。偏移结果裁剪到当天本地 `[00:00, 23:59:59.999]`：`checkinHour = 0` 时仅取当天 `00:00–00:30`，`checkinHour = 23` 时仅取 `23:30–23:59:59.999`，其余小时保持完整 ±30 分钟。每天仍严格只消费一次，不破坏「每日本地一次」语义。

## 安装

仓库：<https://github.com/byteat/workbuddy-global-checkin>

```bash
# Web 配置（dsh --profile web）
dsh plugin --profile web add github:byteat/workbuddy-global-checkin

# 桌面端配置（dsh --profile desktop，由 DSH 桌面应用管理，安装后需重启桌面端）
dsh plugin --profile desktop add github:byteat/workbuddy-global-checkin
```

前提：同一 profile 中已安装 `dsh-connect-workbuddy` 并至少登录过一个国际版账号。

- 更新：`dsh plugin --profile <web|desktop> update workbuddy-global-checkin`（或先 `remove` 再 `add`）。
- 本地开发也可以改用 `link:` 引用源码目录：`dsh plugin --profile web add "link:/绝对路径/workbuddy-global-checkin"`，改动后重启 DSH 即生效。

### 卸载

```bash
dsh plugin --profile web remove workbuddy-global-checkin
dsh plugin --profile desktop remove workbuddy-global-checkin
```

插件状态目录 `$DSH_HOME/workbuddy-global-checkin/` 不会自动删除，可手动移除。

## 使用

### 设置页

重启 DSH 后，在 **设置** 左侧导航出现「WorkBuddy Ai签到」，面板标题同为「WorkBuddy Ai签到」，包括：

- **头部**：图标、标题、自动签到开关。
- **汇总卡**：今日已签 x/y、今日签到积分、可用积分合计（真实可用额度，四舍五入为整数）、下次自动签到。
- **操作栏**：「立即全部签到」「刷新状态」「自动签到设置」。当天全部账号都已签到时，签到按钮变为不可点击的绿色「今日已全部签到」；单个已签账号的行内按钮也显示为禁用的「已签」。
- **设置面板**：签到时间（0–23 点）、失败重试间隔（10/30/60/120 分钟）、账号范围说明（默认全部；可用 `includeAccountIds`/`excludeAccountIds` 限定）。
- **账号卡片**：名称、来源（`plugin`/`desktop`/`import`）、状态徽章（今日已签 +x / 今日待签 / 登录态失效 / 签到异常 / 未检查 / 活动未开启）、行内「签到」按钮、可用积分 · 连续天数 · 本月累计天数 · 登录态有效日期、失败原因。
- **签到记录**：最近运行的时间、触发方式、新签/已签/失败数、本次积分（保留最近 60 次）。
- **底部**：安全说明。

面板每 15 秒轮询一次状态；签到或刷新操作会立即更新。

### Agent 工具

工具名 `workbuddy_global_checkin`：

```json
{ "action": "status" }
{ "action": "checkin" }
{ "action": "checkin", "accountId": "7618e3b22a7f6bf1b9d6f9b5" }
```

### CLI

```bash
node lib/bin.js status [--json]    # 刷新并打印今日状态（只调用状态接口，不领取）
node lib/bin.js checkin [--json]   # 立即签到全部国际版账号；有账号失败时退出码为 1
node lib/bin.js doctor [--json]    # 诊断：DSH_HOME、vault 路径、账号数、状态目录、设备盐是否存在（不含密钥）
```

环境变量：`DSH_HOME`（默认 `~/.dsh`）、`WORKBUDDY_GLOBAL_VAULT_DIR`、`WORKBUDDY_GLOBAL_CHECKIN_DIR`。

### HTTP 路由（宿主内部，仅回环 + 已登录会话）

前缀 `/plugins/workbuddy-global-checkin`：

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/health` | GET | `{ ok, plugin, version }` |
| `/state` | GET | 完整状态视图（账号缓存、汇总、调度、历史），不含 token/uid |
| `/checkin` | POST | body `{}` 或 `{ "accountId": "..." }`；并发时返回 409，账号不存在 404 |
| `/refresh` | POST | 只调用状态接口刷新所有账号 |
| `/settings` | POST | 更新设置（支持直接传设置对象或 `{ "settings": {...} }`），非法值返回 400 |

守卫：`Host` 必须是回环地址或等于连接本地地址；`Sec-Fetch-Site: cross-site` 直接 403；带 `Origin` 时必须是 http/https 且主机为回环/本地地址。

## 设置项

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `autoCheckin` | `true` | 是否启用每日自动签到 |
| `checkinHour` | `8` | 每天随机时间窗的中心小时（本地时间，0–23 整数；实际触发在该小时 `00` 分前后 30 分钟内，跨日部分裁剪到当天） |
| `retryMinutes` | `30` | 有失败时的重试间隔（分钟，5–720 整数） |
| `minSpacingMs` | `600` | 账号间最小请求间隔（毫秒，300–5000 整数，实际间隔再加 0–199ms 按账号 id 抖动） |
| `includeAccountIds` | `[]` | 仅签到这些账号（空 = 不限） |
| `excludeAccountIds` | `[]` | 排除这些账号 |

## 数据与文件

| 路径 | 用途 | 权限 |
| --- | --- | --- |
| `$DSH_HOME/workbuddy-vault/global/*.json` | `dsh-connect-workbuddy` 凭据库（**只读**） | 由 dsh-connect-workbuddy 管理 |
| `$DSH_HOME/.workbuddy-device.json` | 设备 ID 派生盐（与 dsh-connect-workbuddy 共用，不存在时创建） | `0600` |
| `$DSH_HOME/workbuddy-global-checkin/state.json` | 插件状态：设置、账号缓存、最近运行、历史 | `0600` |
| `$DSH_HOME/workbuddy-global-checkin/run.lock` | 跨进程互斥锁（运行期间存在） | `0600` |

`state.json` 只包含账号 id、昵称、状态缓存与设置，**不包含 accessToken、refreshToken、uid 或任何请求头**。

## 目录结构

```
workbuddy-global-checkin/
├── package.json          # DSH 插件清单（dsh.bundle.patch / dsh.client）
├── cordis.patch.yml      # 向 DSH 插入插件条目
├── icon.svg              # 设置页图标
├── icons/                # 插件市场图标（GitHub 托管的 PNG：icon-180.png / icon-64.png）
├── locale/               # 插件卡片元数据（en.json / zh.json 的 meta.title / meta.description）
├── lib/
│   ├── core.js           # 纯 Node 引擎：vault 读取、请求头、签到、调度、状态（无 Cordis 依赖）
│   ├── index.js          # 宿主插件：路由、Agent 工具、调度器生命周期
│   ├── client.js         # 设置页前端（React，经 __ModuleLoader__ 加载）
│   └── bin.js            # CLI
├── test/core.test.mjs    # node:test 单元测试
├── LICENSE               # MIT
└── README.md
```

## 测试

```bash
cd workbuddy-global-checkin
npm test        # 17 个用例：请求头、设备 ID、salt、vault 只读、错误分类与脱敏、可用积分解析、签到批量、调度、设置、持久化、锁、Agent 工具
npm run check   # 语法检查
```

## 风险与限制

- **非官方接口**：签到接口来自 WorkBuddy 官方桌面客户端（当前 `5.8.3`）。官方若调整路径、请求头、签名或风控策略，插件可能失败；`X-Device-Token` 为官方 SDK 私有能力，本插件使用派生的虚拟设备 ID，不保证与真实客户端行为完全一致。
- **不刷新登录态**：插件只读 `dsh-connect-workbuddy` 的凭据，不做 OAuth 刷新。凭据过期时账号显示「登录态失效」，请在 `dsh-connect-workbuddy` 中重新登录国际版账号。
- **仅国际版**：只处理 `workbuddy.ai` / `codebuddy.ai` 域的账号，不触碰 CN 凭据库（`workbuddy-vault/cn/`）。
- **合规使用**：请遵守 WorkBuddy 的服务条款，仅用于自己的账号。因使用本插件产生的账号风险由使用者自行承担。
- **调度依赖进程存活**：自动签到在 DSH 运行期间触发；关机/休眠错过的签到会在下次启动后补签（当天内仍有效）。
