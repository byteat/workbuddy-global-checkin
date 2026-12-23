# Release Notes / 更新说明

## v1.3.1

### New Features / 新增功能

| # | English | 中文 |
| --- | --- | --- |
| 1 | The daily automatic check-in now picks one deterministic random time within ±30 min of the selected `checkinHour:00` instead of firing at a fixed hour; the chosen instant is persisted as `dailyTarget` in state.json. | 每日自动签到改为在所选 `checkinHour:00` 前后 30 分钟内取一个随机时间点触发，不再固定整点执行；当天时间点写入 state.json 的 `dailyTarget`。 |

### Fixes / 修复的 bug

| # | English | 中文 |
| --- | --- | --- |
| 1 | Midnight-crossing windows are clamped to the local day: hour 0 uses `00:00–00:30`, hour 23 uses `23:30–23:59:59.999`, preserving one run per local day. | 跨日时间窗裁剪到当天本地日期：0 点仅取 `00:00–00:30`，23 点仅取 `23:30–23:59:59.999`，保持每日本地一次。 |
| 2 | Settings, history and summary copy updated in both Chinese and English to describe the ±30 min random window. | 设置页、历史与总览的中英文文案同步改为「前后 30 分钟随机」。 |

## Older versions / 旧版本

| Version | English | 中文 |
| --- | --- | --- |
| v1.3.0 | Release preparation for the DSH plugin marketplace. | DSH 插件市场发布准备。 |
| v1.2.2 | Unified all titles to “WorkBuddy Ai签到”. | 所有标题统一改为「WorkBuddy Ai签到」。 |
| v1.2.1 | Disable the check-in-all button and show “今日已全部签到” when every account is done; sidebar title changed to “WorkBuddy国际版签到”. | 全部已签到时按钮禁用并显示「今日已全部签到」，侧栏标题改为「WorkBuddy国际版签到」。 |
| v1.2.0 | Accounts already checked in today no longer read check-in status; only available credits are refreshed. | 已签到账号当天不再读取签到状态，只刷新可用积分。 |
| v1.1.0 | Initial WorkBuddy international daily auto check-in plugin. | WorkBuddy 国际版每日自动签到插件首个版本。 |
