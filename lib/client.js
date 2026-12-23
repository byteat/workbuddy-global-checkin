window.__ModuleLoader__.load({
  id: "workbuddy-global-checkin",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useState } = React;

    const NS = "settings.workbuddy-checkin";
    const SECTION_ID = "workbuddy-global-checkin";
    const API = {
      state: "plugins/workbuddy-global-checkin/state",
      checkin: "plugins/workbuddy-global-checkin/checkin",
      refresh: "plugins/workbuddy-global-checkin/refresh",
      settings: "plugins/workbuddy-global-checkin/settings",
    };

    const C = {
      border: "var(--dsw-alias-border-l2, rgba(128,128,128,.22))",
      borderSoft: "var(--dsw-alias-border-l1, rgba(128,128,128,.14))",
      card: "var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))",
      cardStrong: "var(--dsw-alias-bg-layer-3, rgba(128,128,128,.1))",
      sub: "var(--dsw-alias-label-secondary, rgba(128,128,128,.95))",
      brand: "#2F7CF6",
      brandDark: "#1F63D6",
      green: "#12A150",
      amber: "#D97706",
      red: "#E5484D",
      gray: "#8A8F98",
    };

    const zh = {
      "nav.panel": "WorkBuddy Ai签到",
      "title": "WorkBuddy Ai签到",
      "subtitle": "配合 dsh-connect-workbuddy：读取国际版账号，每天统一签到领积分。无需切换账号，不改登录态。",
      "auto.on": "自动签到已开启",
      "auto.off": "自动签到已关闭",
      "auto.toggleHint": "点击切换自动签到",
      "summary.checked": "今日已签",
      "summary.checkedSub": "待签 {pending} · 异常 {failed}",
      "summary.todayCredits": "今日签到积分",
      "summary.todayCreditsSub": "今日全部账号签到所得",
      "summary.totalCredits": "可用积分合计",
      "summary.totalCreditsSub": "各账号当前可用积分之和",
      "summary.totalCreditsPartial": "已读取 {known}/{total} 个账号",
      "summary.totalCreditsUnknown": "暂未读取到可用积分",
      "summary.next": "下次自动签到",
      "summary.nextOff": "自动签到已关闭",
      "summary.nextSub": "每天 {hour}:00 前后 30 分钟随机执行",
      "action.checkinAll": "立即全部签到",
      "action.checkinAllBusy": "正在签到…",
      "action.checkinAllDone": "今日已全部签到",
      "action.refresh": "刷新状态",
      "action.refreshBusy": "刷新中…",
      "action.settings": "自动签到设置",
      "action.hideSettings": "收起设置",
      "accounts.title": "国际版账号",
      "accounts.source": "账号来自 dsh-connect-workbuddy 凭据库",
      "accounts.count": "{count} 个",
      "accounts.loading": "正在读取账号…",
      "accounts.empty": "没有找到国际版账号",
      "accounts.emptyHint": "请先在「设置 → WorkBuddy」中登录 WorkBuddy 国际版账号。登录成功后，本插件会自动读取账号列表。",
      "status.checked": "今日已签 +{credit}",
      "status.pending": "今日待签",
      "status.auth": "登录态失效",
      "status.error": "签到异常",
      "status.unknown": "未检查",
      "status.inactive": "活动未开启",
      "row.checkin": "签到",
      "row.checking": "签到中…",
      "row.checked": "已签",
      "row.relogin": "请重新登录",
      "row.meta": "可用 {total} 积分 · 连续 {streak} 天 · 本月累计 {cumulative} 天",
      "row.metaNoCredits": "连续 {streak} 天 · 本月累计 {cumulative} 天",
      "row.expires": "登录态有效至 {date}",
      "row.expired": "登录态已过期",
      "owner.plugin": "插件登录",
      "owner.desktop": "桌面端登录",
      "owner.import": "导入账号",
      "owner.unknown": "来源未知",
      "history.title": "签到记录",
      "history.empty": "还没有签到记录。首次自动签到会在所选时间前后 30 分钟内随机执行，也可以点击「立即全部签到」。",
      "history.line": "新签 {claimed} · 已签 {already} · 失败 {failed} · 本次 +{gained}",
      "history.trigger.auto": "自动",
      "history.trigger.auto-retry": "自动重试",
      "history.trigger.manual": "手动",
      "history.trigger.tool": "对话",
      "history.trigger.cli": "命令行",
      "history.trigger.refresh": "刷新",
      "settings.title": "自动签到设置",
      "settings.hour": "每日目标时间",
      "settings.hourHint": "在所选时间前后 30 分钟内随机取一个时间点，为全部国际版账号签到一次；如果当时电脑未开机，会在下次启动后补签。",
      "settings.retry": "失败重试间隔",
      "settings.retryHint": "有账号签到失败时，每隔这么久重试一次；全部成功后当天不再重复执行。",
      "settings.minutes": "{n} 分钟",
      "settings.scope": "账号范围",
      "settings.scopeValue": "全部国际版账号（{count} 个）",
      "settings.scopeHint": "账号列表和登录态完全由 dsh-connect-workbuddy 管理，本插件只读。",
      "notice.checkinDone": "签到完成：新签 {claimed} 个（+{gained} 积分），已签 {already} 个，失败 {failed} 个。",
      "notice.refreshDone": "状态已刷新：成功 {ok} 个，异常 {failed} 个。",
      "notice.settingsSaved": "设置已保存。",
      "notice.busy": "已有签到任务正在运行，请稍候。",
      "error.load": "读取状态失败：{msg}",
      "error.action": "操作失败：{msg}",
      "time.today": "今天 {time}",
      "time.tomorrow": "明天 {time}",
      "time.off": "已关闭",
      "time.now": "即将执行",
      "footer.note": "本插件只负责国际版签到：不切换账号、不写入登录态。若账号登录失效，请到 WorkBuddy 插件中重新登录。",
    };

    const en = {
      "nav.panel": "WorkBuddy Ai签到",
      "title": "WorkBuddy Ai签到",
      "subtitle": "Works with dsh-connect-workbuddy: reads your international accounts and checks in every day. No account switching, no login state changes.",
      "auto.on": "Auto check-in is on",
      "auto.off": "Auto check-in is off",
      "auto.toggleHint": "Click to toggle auto check-in",
      "summary.checked": "Checked in today",
      "summary.checkedSub": "Pending {pending} · Issues {failed}",
      "summary.todayCredits": "Credits earned today",
      "summary.todayCreditsSub": "From today's check-ins across accounts",
      "summary.totalCredits": "Total available credits",
      "summary.totalCreditsSub": "Sum of available credits on every account",
      "summary.totalCreditsPartial": "Read from {known}/{total} accounts",
      "summary.totalCreditsUnknown": "Available credits not read yet",
      "summary.next": "Next automatic run",
      "summary.nextOff": "Auto check-in is off",
      "summary.nextSub": "Daily random time within ±30 min of {hour}:00",
      "action.checkinAll": "Check in all now",
      "action.checkinAllBusy": "Checking in…",
      "action.checkinAllDone": "All checked in today",
      "action.refresh": "Refresh status",
      "action.refreshBusy": "Refreshing…",
      "action.settings": "Auto check-in settings",
      "action.hideSettings": "Hide settings",
      "accounts.title": "International accounts",
      "accounts.source": "Accounts come from the dsh-connect-workbuddy credential vault",
      "accounts.count": "{count} accounts",
      "accounts.loading": "Loading accounts…",
      "accounts.empty": "No international accounts found",
      "accounts.emptyHint": "Sign in to a WorkBuddy international account in Settings → WorkBuddy first. This plugin will pick up the account list automatically.",
      "status.checked": "Checked in +{credit}",
      "status.pending": "Pending today",
      "status.auth": "Session expired",
      "status.error": "Check-in failed",
      "status.unknown": "Not checked",
      "status.inactive": "Activity inactive",
      "row.checkin": "Check in",
      "row.checking": "Checking in…",
      "row.checked": "Done",
      "row.relogin": "Sign in again",
      "row.meta": "{total} credits available · {streak}-day streak · {cumulative} days this month",
      "row.metaNoCredits": "{streak}-day streak · {cumulative} days this month",
      "row.expires": "Session valid until {date}",
      "row.expired": "Session expired",
      "owner.plugin": "Plugin sign-in",
      "owner.desktop": "Desktop sign-in",
      "owner.import": "Imported",
      "owner.unknown": "Unknown source",
      "history.title": "Check-in history",
      "history.empty": "No check-in records yet. The first automatic run happens at a random time within ±30 min of the selected hour, or click “Check in all now”.",
      "history.line": "New {claimed} · Already {already} · Failed {failed} · +{gained} credits",
      "history.trigger.auto": "Auto",
      "history.trigger.auto-retry": "Auto retry",
      "history.trigger.manual": "Manual",
      "history.trigger.tool": "Agent",
      "history.trigger.cli": "CLI",
      "history.trigger.refresh": "Refresh",
      "settings.title": "Auto check-in settings",
      "settings.hour": "Daily target time",
      "settings.hourHint": "Runs once at a random time within ±30 min of the selected hour for every international account. If the computer was off, the run catches up on next launch.",
      "settings.retry": "Retry interval",
      "settings.retryHint": "When any account fails, retry after this interval; once all succeed, no more runs happen that day.",
      "settings.minutes": "{n} min",
      "settings.scope": "Account scope",
      "settings.scopeValue": "All international accounts ({count})",
      "settings.scopeHint": "The account list and login state are owned by dsh-connect-workbuddy. This plugin is read-only.",
      "notice.checkinDone": "Done: {claimed} newly checked in (+{gained} credits), {already} already done, {failed} failed.",
      "notice.refreshDone": "Status refreshed: {ok} succeeded, {failed} failed.",
      "notice.settingsSaved": "Settings saved.",
      "notice.busy": "A check-in task is already running. Please wait.",
      "error.load": "Failed to load state: {msg}",
      "error.action": "Action failed: {msg}",
      "time.today": "Today {time}",
      "time.tomorrow": "Tomorrow {time}",
      "time.off": "Off",
      "time.now": "Due now",
      "footer.note": "This plugin only does international check-in: it never switches accounts or writes login state. If a session expires, sign in again in the WorkBuddy plugin.",
    };

    function resolveUrl(path) {
      try {
        return new URL(String(path).replace(/^\/+/, ""), document.baseURI).toString();
      } catch {
        return `/${String(path).replace(/^\/+/, "")}`;
      }
    }

    async function request(path, options) {
      const opts = options || {};
      const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
      let response;
      try {
        response = await fetch(resolveUrl(path), Object.assign({ credentials: "same-origin" }, opts, { headers }));
      } catch (error) {
        throw new Error(`网络请求失败：${error && error.message ? error.message : "无法连接本地服务"}`);
      }
      const text = await response.text();
      let body = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      if (!response.ok || (body && body.ok === false)) {
        const message = body && typeof body.error === "string" && body.error !== "" ? body.error : `HTTP ${response.status}`;
        const error = new Error(message);
        error.status = response.status;
        error.body = body;
        throw error;
      }
      if (body === null) throw new Error("本地服务返回了无法解析的响应");
      return body;
    }

    function interpolate(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => {
        if (params && params[key] !== undefined && params[key] !== null) return String(params[key]);
        return match;
      });
    }

    function makeTranslator(provided) {
      let lang = "zh";
      try {
        lang = String((document.documentElement && document.documentElement.lang) || navigator.language || "zh").toLowerCase();
      } catch {
        lang = "zh";
      }
      const dict = lang.startsWith("zh") ? zh : en;
      return (key, params) => {
        if (typeof provided === "function") {
          try {
            const value = params === undefined ? provided(key) : provided(key, params);
            if (typeof value === "string" && value !== "" && value !== key) return value;
          } catch {
            // fall back to the local dictionary
          }
        }
        const template = dict[key] !== undefined ? dict[key] : zh[key] !== undefined ? zh[key] : key;
        return params === undefined ? template : interpolate(template, params);
      };
    }

    function formatNumber(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return "0";
      const rounded = Math.round(n * 100) / 100;
      return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0+$/, "").replace(/\.$/, "");
    }

    function pad2(n) {
      return String(n).padStart(2, "0");
    }

    function formatClock(ms) {
      const date = new Date(ms);
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    function formatDateTime(ms) {
      const date = new Date(ms);
      return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    function formatDate(ms) {
      const date = new Date(ms);
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    }

    function formatNext(ms, nowMs, t) {
      if (!ms || !Number.isFinite(Number(ms))) return t("time.off");
      const now = new Date(nowMs || Date.now());
      const target = new Date(ms);
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
      const dayDiff = Math.round((startOfTarget - startOfToday) / 86400000);
      if (ms <= (nowMs || Date.now()) + 1500) return t("time.now");
      const clock = formatClock(ms);
      if (dayDiff === 0) return t("time.today", { time: clock });
      if (dayDiff === 1) return t("time.tomorrow", { time: clock });
      return `${pad2(target.getMonth() + 1)}-${pad2(target.getDate())} ${clock}`;
    }

    function ownerLabel(owner, t) {
      if (owner === "plugin") return t("owner.plugin");
      if (owner === "desktop") return t("owner.desktop");
      if (owner === "import") return t("owner.import");
      return t("owner.unknown");
    }

    function triggerLabel(trigger, t) {
      const key = `history.trigger.${trigger || "manual"}`;
      const label = t(key);
      return label === key ? String(trigger || "") : label;
    }

    function badgeFor(account, t) {
      const cached = account.cached;
      if (account.needsRelogin || account.status === "auth") {
        return { label: t("status.auth"), color: C.red, bg: "rgba(229,72,77,.14)", border: "rgba(229,72,77,.28)" };
      }
      if (cached && cached.active === false && !cached.todayCheckedIn) {
        return { label: t("status.inactive"), color: C.gray, bg: "rgba(128,128,128,.14)", border: "rgba(128,128,128,.26)" };
      }
      if (cached && cached.todayCheckedIn) {
        return {
          label: t("status.checked", { credit: formatNumber(cached.todayCredit) }),
          color: C.green,
          bg: "rgba(18,161,80,.14)",
          border: "rgba(18,161,80,.28)",
        };
      }
      if (cached && cached.lastError) {
        return { label: t("status.error"), color: C.red, bg: "rgba(229,72,77,.14)", border: "rgba(229,72,77,.28)" };
      }
      if (cached && cached.checkedAtMs) {
        return { label: t("status.pending"), color: C.amber, bg: "rgba(217,119,6,.14)", border: "rgba(217,119,6,.28)" };
      }
      return { label: t("status.unknown"), color: C.gray, bg: "rgba(128,128,128,.14)", border: "rgba(128,128,128,.26)" };
    }

    function CheckGlyph(props) {
      const size = props && props.size ? props.size : 18;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("circle", { cx: 12, cy: 12, r: 9.2, stroke: "currentColor", strokeOpacity: 0.35, strokeWidth: 1.8 }),
        h("path", {
          d: "M7.8 12.4l2.8 2.8 5.7-6",
          stroke: "currentColor",
          strokeWidth: 2.2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
      );
    }

    function RefreshGlyph(props) {
      const size = props && props.size ? props.size : 15;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("path", {
          d: "M19 8.5A8 8 0 1 0 20 14",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
        }),
        h("path", { d: "M19.5 4.5v4.2h-4.2", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }),
      );
    }

    function BoltGlyph(props) {
      const size = props && props.size ? props.size : 15;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("path", {
          d: "M13.2 2.8L5.4 13h5.3l-.9 8.2L18.6 11h-5.3l-.1-8.2z",
          fill: "currentColor",
        }),
      );
    }

    function GearGlyph(props) {
      const size = props && props.size ? props.size : 15;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("circle", { cx: 12, cy: 12, r: 3.1, stroke: "currentColor", strokeWidth: 1.8 }),
        h("path", {
          d: "M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
        }),
      );
    }

    function LockGlyph(props) {
      const size = props && props.size ? props.size : 14;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("rect", { x: 5.5, y: 10.5, width: 13, height: 9.5, rx: 2.2, stroke: "currentColor", strokeWidth: 1.8 }),
        h("path", { d: "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" }),
      );
    }

    function CheckinPanel(props) {
      const t = makeTranslator(props && props.t);
      const [state, setState] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState("");
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");
      const [showSettings, setShowSettings] = useState(false);

      const load = useCallback(async (silent) => {
        if (!silent) setLoading(true);
        try {
          const body = await request(API.state, { method: "GET" });
          if (body && body.plugin) {
            setState(body);
            setError("");
          }
        } catch (err) {
          if (!silent) setError(t("error.load", { msg: err && err.message ? err.message : String(err) }));
        } finally {
          if (!silent) setLoading(false);
        }
      }, []);

      useEffect(() => {
        let alive = true;
        load(false);
        const timer = setInterval(() => {
          if (!document.hidden && alive) load(true);
        }, 15000);
        return () => {
          alive = false;
          clearInterval(timer);
        };
      }, [load]);

      const runAction = useCallback(
        async (kind, payload, busyKey) => {
          if (busy) return;
          setBusy(busyKey);
          setError("");
          setNotice("");
          const path = kind === "checkin" ? API.checkin : kind === "refresh" ? API.refresh : API.settings;
          try {
            const body = await request(path, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload || {}),
            });
            if (body && body.state) setState(body.state);
            if (kind === "checkin") {
              const s = (body && body.run && body.run.summary) || {};
              setNotice(
                t("notice.checkinDone", {
                  claimed: s.claimed || 0,
                  already: s.already || 0,
                  failed: s.failed || 0,
                  gained: formatNumber(s.creditsGained || 0),
                }),
              );
            } else if (kind === "refresh") {
              const s = (body && body.run && body.run.summary) || {};
              setNotice(t("notice.refreshDone", { ok: s.ok || 0, failed: s.failed || 0 }));
            } else {
              setNotice(t("notice.settingsSaved"));
            }
          } catch (err) {
            if (err && err.body && err.body.state) setState(err.body.state);
            if (err && err.status === 409) setNotice(t("notice.busy"));
            else setError(t("error.action", { msg: err && err.message ? err.message : String(err) }));
          } finally {
            setBusy("");
          }
        },
        [busy, t],
      );

      const summary = (state && state.summary) || {
        total: 0,
        checkedIn: 0,
        pending: 0,
        failed: 0,
        todayCredits: 0,
        totalCredits: 0,
        availableCredits: 0,
        availableCreditsKnown: 0,
      };
      const availableKnown = Number(summary.availableCreditsKnown) || 0;
      const hasAvailable = availableKnown > 0 && typeof summary.availableCredits === "number";
      const availableSub = hasAvailable
        ? availableKnown < summary.total
          ? t("summary.totalCreditsPartial", { known: availableKnown, total: summary.total })
          : t("summary.totalCreditsSub")
        : t("summary.totalCreditsUnknown");
      const settings = (state && state.settings) || { autoCheckin: true, checkinHour: 8, retryMinutes: 30 };
      const scheduler = (state && state.scheduler) || {};
      const accounts = (state && state.accounts) || [];
      const history = (state && state.history) || [];
      const nowMs = (state && state.serverNowMs) || Date.now();
      const auto = settings.autoCheckin === true;
      const source = (state && state.source) || { exists: false, readErrors: 0 };

      const cardStyle = {
        border: `1px solid ${C.border}`,
        borderRadius: 14,
        background: C.card,
        padding: "14px 16px",
      };
      const subStyle = { color: C.sub, fontSize: 12, lineHeight: 1.5 };
      const buttonBase = {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        border: "1px solid transparent",
        borderRadius: 10,
        padding: "8px 14px",
        fontSize: 13,
        fontWeight: 550,
        lineHeight: 1.2,
        cursor: "pointer",
        transition: "background .15s ease, border-color .15s ease, opacity .15s ease",
        whiteSpace: "nowrap",
        fontFamily: "inherit",
      };
      const primaryButton = Object.assign({}, buttonBase, {
        background: C.brand,
        color: "#FFFFFF",
      });
      const secondaryButton = Object.assign({}, buttonBase, {
        background: "transparent",
        color: "inherit",
        border: `1px solid ${C.border}`,
      });
      const disabledStyle = { opacity: 0.55, cursor: "not-allowed" };
      const selectStyle = {
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        background: C.cardStrong,
        color: "inherit",
        padding: "6px 8px",
        fontSize: 13,
        fontFamily: "inherit",
      };

      const summaryCards = [
        {
          key: "checked",
          label: t("summary.checked"),
          value: `${summary.checkedIn}/${summary.total}`,
          sub: t("summary.checkedSub", { pending: summary.pending, failed: summary.failed }),
          accent: summary.total > 0 && summary.checkedIn === summary.total ? C.green : C.brand,
        },
        {
          key: "today",
          label: t("summary.todayCredits"),
          value: `+${formatNumber(summary.todayCredits)}`,
          sub: t("summary.todayCreditsSub"),
          accent: C.amber,
        },
        {
          key: "total",
          label: t("summary.totalCredits"),
          value: hasAvailable ? formatNumber(summary.availableCredits) : "—",
          sub: availableSub,
          accent: C.green,
        },
        {
          key: "next",
          label: t("summary.next"),
          value: auto ? formatNext(scheduler.nextRunAtMs, nowMs, t) : t("time.off"),
          sub: auto ? t("summary.nextSub", { hour: pad2(settings.checkinHour) }) : t("summary.nextOff"),
          accent: auto ? C.brand : C.gray,
        },
      ];

      const header = h(
        "div",
        { style: { display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" } },
        h(
          "div",
          {
            style: {
              width: 44,
              height: 44,
              borderRadius: 13,
              flex: "0 0 auto",
              background: "linear-gradient(135deg, #2F7CF6 0%, #12B76A 100%)",
              color: "#FFFFFF",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 4px 14px rgba(47,124,246,.22)",
            },
          },
          h(CheckGlyph, { size: 27 }),
        ),
        h(
          "div",
          { style: { flex: "1 1 260px", minWidth: 0 } },
          h("div", { style: { fontSize: 18, fontWeight: 650, lineHeight: 1.35 } }, t("title")),
          h("div", { style: { color: C.sub, fontSize: 13, lineHeight: 1.55, marginTop: 3 } }, t("subtitle")),
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => runAction("settings", { autoCheckin: !auto }, "auto"),
            disabled: busy === "auto" || loading,
            title: t("auto.toggleHint"),
            style: Object.assign({}, buttonBase, {
              border: `1px solid ${auto ? "rgba(18,161,80,.35)" : C.border}`,
              background: auto ? "rgba(18,161,80,.12)" : "transparent",
              color: auto ? C.green : C.sub,
              padding: "7px 12px",
              fontSize: 12.5,
            }, busy === "auto" || loading ? disabledStyle : {}),
          },
          h("span", {
            style: {
              width: 8,
              height: 8,
              borderRadius: 999,
              background: auto ? C.green : C.gray,
              boxShadow: auto ? "0 0 0 3px rgba(18,161,80,.16)" : "none",
              display: "inline-block",
            },
          }),
          auto ? t("auto.on") : t("auto.off"),
        ),
      );

      const summaryGrid = h(
        "div",
        { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 } },
        summaryCards.map((card) =>
          h(
            "div",
            {
              key: card.key,
              style: {
                border: `1px solid ${C.border}`,
                borderRadius: 13,
                background: C.card,
                padding: "12px 14px",
                minWidth: 0,
              },
            },
            h("div", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.sub } },
              h("span", { style: { width: 6, height: 6, borderRadius: 999, background: card.accent, display: "inline-block", flex: "0 0 auto" } }),
              h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, card.label),
            ),
            h("div", { style: { fontSize: 23, fontWeight: 680, lineHeight: 1.3, marginTop: 5, letterSpacing: "-0.01em" } }, card.value),
            h("div", { style: Object.assign({}, subStyle, { marginTop: 2 }) }, card.sub),
          ),
        ),
      );

      const allChecked = summary.total > 0 && summary.checkedIn === summary.total;
      const checkinDisabled = Boolean(busy) || loading || summary.total === 0 || allChecked;
      const actionBar = h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
        h(
          "button",
          {
            type: "button",
            onClick: () => runAction("checkin", {}, "all"),
            disabled: checkinDisabled,
            title: allChecked ? t("action.checkinAllDone") : undefined,
            style: Object.assign(
              {},
              primaryButton,
              checkinDisabled ? disabledStyle : {},
              allChecked ? { background: "rgba(18,161,80,.14)", color: C.green, border: "1px solid rgba(18,161,80,.3)", opacity: 1, cursor: "default" } : {},
            ),
          },
          allChecked ? h(CheckGlyph, { size: 14 }) : h(BoltGlyph, { size: 14 }),
          busy === "all" ? t("action.checkinAllBusy") : allChecked ? t("action.checkinAllDone") : t("action.checkinAll"),
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => runAction("refresh", {}, "refresh"),
            disabled: Boolean(busy) || loading || summary.total === 0,
            style: Object.assign({}, secondaryButton, Boolean(busy) || loading || summary.total === 0 ? disabledStyle : {}),
          },
          h(RefreshGlyph, { size: 14 }),
          busy === "refresh" ? t("action.refreshBusy") : t("action.refresh"),
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => setShowSettings((value) => !value),
            style: Object.assign({}, secondaryButton, { marginLeft: "auto", color: C.sub }),
          },
          h(GearGlyph, { size: 14 }),
          showSettings ? t("action.hideSettings") : t("action.settings"),
        ),
      );

      const banner = error
        ? h(
            "div",
            {
              role: "alert",
              style: {
                border: "1px solid rgba(229,72,77,.3)",
                background: "rgba(229,72,77,.1)",
                color: C.red,
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 13,
                lineHeight: 1.5,
              },
            },
            error,
          )
        : notice
          ? h(
              "div",
              {
                role: "status",
                style: {
                  border: "1px solid rgba(18,161,80,.28)",
                  background: "rgba(18,161,80,.1)",
                  color: C.green,
                  borderRadius: 10,
                  padding: "9px 12px",
                  fontSize: 13,
                  lineHeight: 1.5,
                },
              },
              notice,
            )
          : null;

      const settingsPanel = showSettings
        ? h(
            "div",
            { style: Object.assign({}, cardStyle, { display: "flex", flexDirection: "column", gap: 12 }) },
            h("div", { style: { fontSize: 14, fontWeight: 600 } }, t("settings.title")),
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
              h("div", { style: { fontSize: 13, fontWeight: 550, minWidth: 96 } }, t("settings.hour")),
              h(
                "select",
                {
                  value: settings.checkinHour,
                  disabled: Boolean(busy) || loading,
                  onChange: (event) => runAction("settings", { checkinHour: Number(event.target.value) }, "hour"),
                  style: selectStyle,
                  "aria-label": t("settings.hour"),
                },
                Array.from({ length: 24 }, (_, hour) =>
                  h("option", { key: hour, value: hour }, `${pad2(hour)}:00`),
                ),
              ),
              h("div", { style: Object.assign({}, subStyle, { flex: "1 1 240px" }) }, t("settings.hourHint")),
            ),
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
              h("div", { style: { fontSize: 13, fontWeight: 550, minWidth: 96 } }, t("settings.retry")),
              h(
                "select",
                {
                  value: settings.retryMinutes,
                  disabled: Boolean(busy) || loading,
                  onChange: (event) => runAction("settings", { retryMinutes: Number(event.target.value) }, "retry"),
                  style: selectStyle,
                  "aria-label": t("settings.retry"),
                },
                [10, 30, 60, 120].map((minutes) =>
                  h("option", { key: minutes, value: minutes }, t("settings.minutes", { n: minutes })),
                ),
              ),
              h("div", { style: Object.assign({}, subStyle, { flex: "1 1 240px" }) }, t("settings.retryHint")),
            ),
            h(
              "div",
              { style: { display: "flex", alignItems: "flex-start", gap: 10, flexWrap: "wrap" } },
              h("div", { style: { fontSize: 13, fontWeight: 550, minWidth: 96 } }, t("settings.scope")),
              h(
                "div",
                { style: { flex: "1 1 260px", minWidth: 0 } },
                h("div", { style: { fontSize: 13 } }, t("settings.scopeValue", { count: summary.total })),
                h("div", { style: Object.assign({}, subStyle, { marginTop: 2 }) }, t("settings.scopeHint")),
              ),
            ),
          )
        : null;

      const accountRows = accounts.map((account, index) => {
        const cached = account.cached || {};
        const badge = badgeFor(account, t);
        const initial = String(account.name || "?").trim().slice(0, 1).toUpperCase() || "?";
        const checked = cached.todayCheckedIn === true;
        const isBusy = busy === account.id || busy === "all";
        const hasAvailableCredits = typeof cached.availableCredits === "number" && Number.isFinite(cached.availableCredits);
        const meta = hasAvailableCredits
          ? t("row.meta", {
              total: formatNumber(cached.availableCredits),
              streak: cached.streakDays || 0,
              cumulative: cached.cumulativeDays || 0,
            })
          : t("row.metaNoCredits", { streak: cached.streakDays || 0, cumulative: cached.cumulativeDays || 0 });
        const expiry =
          account.expiresAtMs > 0
            ? account.needsRelogin
              ? t("row.expired")
              : t("row.expires", { date: formatDate(account.expiresAtMs) })
            : "";
        const message = account.needsRelogin
          ? ""
          : cached.lastError && !checked
            ? String(cached.lastError)
            : "";
        return h(
          "div",
          {
            key: account.id,
            style: {
              display: "flex",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
              padding: "12px 14px",
              borderTop: index === 0 ? "none" : `1px solid ${C.borderSoft}`,
            },
          },
          h(
            "div",
            {
              style: {
                width: 36,
                height: 36,
                borderRadius: 11,
                flex: "0 0 auto",
                background: checked ? "rgba(18,161,80,.14)" : "rgba(47,124,246,.14)",
                color: checked ? C.green : C.brand,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
                fontWeight: 650,
              },
            },
            initial,
          ),
          h(
            "div",
            { style: { flex: "1 1 210px", minWidth: 0 } },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
              h(
                "div",
                {
                  style: {
                    fontSize: 14,
                    fontWeight: 600,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  },
                  title: account.name,
                },
                account.name,
              ),
              h(
                "span",
                {
                  style: {
                    fontSize: 11,
                    color: C.sub,
                    border: `1px solid ${C.borderSoft}`,
                    borderRadius: 999,
                    padding: "1px 7px",
                    lineHeight: 1.6,
                    whiteSpace: "nowrap",
                  },
                },
                ownerLabel(account.owner, t),
              ),
            ),
            h("div", { style: Object.assign({}, subStyle, { marginTop: 3 }) }, `${meta}${expiry ? ` · ${expiry}` : ""}`),
            message
              ? h("div", { style: { color: C.red, fontSize: 12, lineHeight: 1.5, marginTop: 3, wordBreak: "break-word" } }, message)
              : null,
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginLeft: "auto" } },
            h(
              "span",
              {
                style: {
                  fontSize: 12,
                  fontWeight: 550,
                  color: badge.color,
                  background: badge.bg,
                  border: `1px solid ${badge.border}`,
                  borderRadius: 999,
                  padding: "4px 10px",
                  lineHeight: 1.4,
                  whiteSpace: "nowrap",
                },
              },
              badge.label,
            ),
            account.needsRelogin
              ? null
              : h(
                  "button",
                  {
                    type: "button",
                    onClick: () => runAction("checkin", { accountId: account.id }, account.id),
                    disabled: Boolean(busy) || loading || checked || cached.active === false,
                    style: Object.assign(
                      {},
                      secondaryButton,
                      { padding: "6px 11px", fontSize: 12.5 },
                      Boolean(busy) || loading || checked || cached.active === false ? disabledStyle : {},
                    ),
                  },
                  isBusy ? t("row.checking") : checked ? t("row.checked") : t("row.checkin"),
                ),
          ),
        );
      });

      const accountsCard = h(
        "div",
        { style: Object.assign({}, cardStyle, { padding: 0, overflow: "hidden" }) },
        h(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              padding: "12px 14px",
            },
          },
          h(
            "div",
            null,
            h("div", { style: { fontSize: 14, fontWeight: 600 } }, `${t("accounts.title")} · ${t("accounts.count", { count: summary.total })}`),
            h("div", { style: Object.assign({}, subStyle, { marginTop: 2 }) }, t("accounts.source")),
          ),
          source.readErrors > 0
            ? h("span", { style: { fontSize: 12, color: C.amber } }, `读取异常 ${source.readErrors} 个文件`)
            : null,
        ),
        loading && !state
          ? h("div", { style: { padding: "20px 14px", color: C.sub, fontSize: 13, borderTop: `1px solid ${C.borderSoft}` } }, t("accounts.loading"))
          : accounts.length === 0
            ? h(
                "div",
                {
                  style: {
                    padding: "24px 18px",
                    borderTop: `1px solid ${C.borderSoft}`,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    textAlign: "center",
                    gap: 6,
                  },
                },
                h(
                  "div",
                  {
                    style: {
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      background: "rgba(47,124,246,.12)",
                      color: C.brand,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: 2,
                    },
                  },
                  h(CheckGlyph, { size: 22 }),
                ),
                h("div", { style: { fontSize: 14, fontWeight: 600 } }, t("accounts.empty")),
                h("div", { style: Object.assign({}, subStyle, { maxWidth: 460 }) }, t("accounts.emptyHint")),
              )
            : h("div", { style: { borderTop: `1px solid ${C.borderSoft}` } }, accountRows),
      );

      const historyCard = h(
        "div",
        { style: cardStyle },
        h("div", { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, t("history.title")),
        history.length === 0
          ? h("div", { style: subStyle }, t("history.empty"))
          : h(
              "div",
              { style: { display: "flex", flexDirection: "column" } },
              history.slice(0, 8).map((item, index) => {
                const s = item.summary || {};
                return h(
                  "div",
                  {
                    key: `${item.atMs || index}-${index}`,
                    style: {
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      padding: "7px 0",
                      borderTop: index === 0 ? "none" : `1px solid ${C.borderSoft}`,
                      fontSize: 12.5,
                    },
                  },
                  h("span", { style: { color: C.sub, minWidth: 84, fontVariantNumeric: "tabular-nums" } }, formatDateTime(item.atMs)),
                  h(
                    "span",
                    {
                      style: {
                        fontSize: 11,
                        color: C.brand,
                        background: "rgba(47,124,246,.12)",
                        borderRadius: 999,
                        padding: "2px 8px",
                        whiteSpace: "nowrap",
                      },
                    },
                    triggerLabel(item.trigger, t),
                  ),
                  h(
                    "span",
                    { style: { flex: "1 1 220px", minWidth: 0, color: s.failed > 0 ? C.red : "inherit" } },
                    t("history.line", {
                      claimed: s.claimed || 0,
                      already: s.already || 0,
                      failed: s.failed || 0,
                      gained: formatNumber(s.creditsGained || 0),
                    }),
                  ),
                );
              }),
            ),
      );

      const footer = h(
        "div",
        { style: { display: "flex", alignItems: "flex-start", gap: 7, color: C.sub, fontSize: 12, lineHeight: 1.55, padding: "0 2px" } },
        h("span", { style: { flex: "0 0 auto", marginTop: 2 } }, h(LockGlyph, { size: 13 })),
        h("span", null, t("footer.note")),
      );

      return h(
        "div",
        {
          className: "wbgc-panel",
          style: {
            display: "flex",
            flexDirection: "column",
            gap: 12,
            color: "inherit",
            width: "100%",
            boxSizing: "border-box",
            paddingBottom: 8,
          },
        },
        header,
        loading && !state
          ? h("div", { style: Object.assign({}, cardStyle, { color: C.sub, fontSize: 13 }) }, t("accounts.loading"))
          : null,
        state
          ? h(
              React.Fragment,
              null,
              summaryGrid,
              actionBar,
              banner,
              settingsPanel,
              accountsCard,
              historyCard,
              footer,
            )
          : error
            ? banner
            : null,
      );
    }

    const inject = ["slots", "locale"];
    const name = "workbuddy-global-checkin";

    function apply(ctx) {
      try {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), "workbuddy-global-checkin: locale");
        const t = ctx.locale.bind(NS);
        const register = () => {
          try {
            return ctx.slots.inject("settings.section", () => {
              const disposers = [];
              disposers.push(
                ctx.slots.register(
                  {
                    name: "settings.section",
                    id: SECTION_ID,
                    order: 36,
                    label: () => t("nav.panel"),
                    locale: NS,
                    inject: () => ({ t, surface: "settings" }),
                  },
                  CheckinPanel,
                ),
              );
              try {
                const iconInject = ctx.slots.inject("settings.section.icon", () => {
                  const iconDisposer = ctx.slots.register(
                    { name: "settings.section.icon", id: SECTION_ID, locale: NS },
                    (iconProps) => {
                      const size = iconProps && typeof iconProps.size === "number" ? iconProps.size : 16;
                      return h(
                        "span",
                        {
                          style: {
                            width: size,
                            height: size,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "currentColor",
                            opacity: iconProps && iconProps.active === false ? 0.72 : 1,
                          },
                        },
                        h(CheckGlyph, { size }),
                      );
                    },
                  );
                  disposers.push(iconDisposer);
                  return iconDisposer;
                });
                if (typeof iconInject === "function") disposers.push(iconInject);
              } catch (error) {
                console.error("[workbuddy-global-checkin] settings nav icon failed to register:", error);
              }
              return () => {
                for (const dispose of disposers) {
                  try {
                    dispose();
                  } catch {
                    // slot already disposed
                  }
                }
              };
            });
          } catch (error) {
            console.error("[workbuddy-global-checkin] settings section failed to register:", error);
            return undefined;
          }
        };
        register();
      } catch (error) {
        console.error("[workbuddy-global-checkin] client failed to load:", error);
      }
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.name = name;
    return module.exports;
  },
});
