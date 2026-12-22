/**
 * workbuddy-global-checkin — DeepSeek Harness host plugin.
 *
 * Mounts:
 *   - a daily scheduler that checks in every international WorkBuddy account
 *     found in dsh-connect-workbuddy's vault (no account switching);
 *   - loopback-only HTTP routes used by the settings panel;
 *   - one agent tool, `workbuddy_global_checkin`, for status / manual check-in.
 *
 * The plugin never writes the dsh-connect-workbuddy vault and never refreshes
 * or replaces a credential. Login persistence stays with dsh-connect-workbuddy.
 */

import {
  CheckinError,
  PLUGIN_ID,
  PLUGIN_VERSION,
  createEngine,
  redact,
} from "./core.js";

const name = PLUGIN_ID;
const BASE_PATH = `/plugins/${PLUGIN_ID}`;
const ROUTES = {
  state: `${BASE_PATH}/state`,
  checkin: `${BASE_PATH}/checkin`,
  refresh: `${BASE_PATH}/refresh`,
  settings: `${BASE_PATH}/settings`,
  health: `${BASE_PATH}/health`,
};
const BODY_LIMIT = 64 * 1024;

function json(res, status, body) {
  if (res.headersSent) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

async function readJsonBody(req, limit = BODY_LIMIT) {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declared) && declared > limit) throw new CheckinError("INVALID_ARGS", "请求体过大");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new CheckinError("INVALID_ARGS", "请求体过大");
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new CheckinError("INVALID_ARGS", "请求体不是合法的 JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new CheckinError("INVALID_ARGS", "请求体必须是 JSON 对象");
  }
  return parsed;
}

function hostnameOf(hostHeader) {
  const value = String(hostHeader ?? "").trim().toLowerCase();
  if (value === "") return "";
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end > 0 ? value.slice(1, end) : "";
  }
  const first = value.indexOf(":");
  const last = value.lastIndexOf(":");
  return first !== -1 && first === last ? value.slice(0, first) : value;
}

function isLoopbackHostname(hostname) {
  const host = String(hostname ?? "").replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  return /^127\.(?:[0-9]{1,3}\.){2}[0-9]{1,3}$/.test(host);
}

function normalizeAddress(address) {
  let value = String(address ?? "").trim().toLowerCase();
  if (value.startsWith("::ffff:")) value = value.slice(7);
  return value;
}

/**
 * Browser fence: only loopback Host / Origin may drive these routes, and
 * cross-site fetch metadata is always refused. Absent Origin is allowed
 * (same-origin GETs and non-browser local clients).
 */
function guardLoopback(req, res) {
  const hostHeader = String(req.headers.host ?? "").trim().toLowerCase();
  if (hostHeader === "") {
    json(res, 403, { error: "host-not-trusted" });
    return false;
  }
  const hostname = hostnameOf(hostHeader);
  const local = normalizeAddress(req.socket?.localAddress);
  const hostOk = isLoopbackHostname(hostname) || (local !== "" && normalizeAddress(hostname) === local);
  if (!hostOk) {
    json(res, 403, { error: "host-not-trusted" });
    return false;
  }
  if (String(req.headers["sec-fetch-site"] ?? "").toLowerCase() === "cross-site") {
    json(res, 403, { error: "cross-site-request-blocked" });
    return false;
  }
  const origin = req.headers.origin;
  if (origin !== undefined && String(origin).trim() !== "") {
    try {
      const parsed = new URL(String(origin));
      const originHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !isLoopbackHostname(originHost)) {
        json(res, 403, { error: "origin-not-trusted" });
        return false;
      }
    } catch {
      json(res, 403, { error: "origin-not-trusted" });
      return false;
    }
  }
  return true;
}

function errorText(error) {
  return redact(error?.message ?? error ?? "未知错误");
}

function accountForTool(account) {
  const cached = account.cached ?? {};
  const out = {
    id: account.id,
    name: account.name,
    status: account.status,
    todayCheckedIn: cached.todayCheckedIn === true,
    credit: Number(cached.lastClaimCredit) || 0,
    todayCredit: Number(cached.todayCredit) || 0,
    totalCredits: Number(cached.totalCredits) || 0,
    streakDays: Number(cached.streakDays) || 0,
    cumulativeDays: Number(cached.cumulativeDays) || 0,
    message: account.needsRelogin
      ? "登录态失效，请在 dsh-connect-workbuddy 插件中重新登录该账号"
      : typeof cached.lastError === "string"
        ? cached.lastError
        : "",
  };
  if (Number.isFinite(cached.availableCredits)) out.availableCredits = Number(cached.availableCredits);
  return out;
}

function rowForTool(row) {
  const checked = row.status === "claimed" || row.status === "already";
  const out = {
    id: row.accountId,
    name: row.accountName,
    status: row.status,
    todayCheckedIn: checked,
    credit: Number(row.credit) || 0,
    todayCredit: Number(row.todayCredit) || 0,
    totalCredits: Number(row.totalCredits) || 0,
    streakDays: Number(row.streakDays) || 0,
    cumulativeDays: Number(row.cumulativeDays) || 0,
    message: typeof row.message === "string" ? row.message : "",
  };
  if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) {
    out.availableCredits = row.availableCredits;
  }
  return out;
}

function creditsText(account) {
  return typeof account.availableCredits === "number" ? `，可用 ${account.availableCredits}` : "";
}

function describeAccounts(accounts) {
  const lines = [];
  for (const account of accounts) {
    if (account.status === "claimed") {
      lines.push(`- ${account.name}：新签成功 +${account.credit}（今日共 +${account.todayCredit}${creditsText(account)}）`);
    } else if (account.status === "already") {
      lines.push(`- ${account.name}：今日已签（今日 +${account.todayCredit}${creditsText(account)}）`);
    } else if (account.status === "skipped") {
      lines.push(`- ${account.name}：已跳过${account.message ? `（${account.message}）` : ""}`);
    } else if (account.status === "failed") {
      lines.push(`- ${account.name}：失败${account.message ? `（${account.message}）` : ""}`);
    } else if (account.status === "checked") {
      lines.push(`- ${account.name}：今日已签（今日 +${account.todayCredit}${creditsText(account)}）`);
    } else if (account.status === "pending") {
      lines.push(`- ${account.name}：今日待签到（可用 ${typeof account.availableCredits === "number" ? account.availableCredits : "未知"}）`);
    } else {
      lines.push(`- ${account.name}：${account.message || "状态未知"}`);
    }
  }
  return lines;
}

function createTool(engine, logger) {
  const accountSchema = {
    type: "object",
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      status: { type: "string" },
      todayCheckedIn: { type: "boolean" },
      credit: { type: "number" },
      todayCredit: { type: "number" },
      totalCredits: { type: "number" },
      availableCredits: { type: "number" },
      streakDays: { type: "number" },
      cumulativeDays: { type: "number" },
      message: { type: "string" },
    },
    required: [
      "id",
      "name",
      "status",
      "todayCheckedIn",
      "credit",
      "todayCredit",
      "totalCredits",
      "streakDays",
      "cumulativeDays",
      "message",
    ],
    additionalProperties: false,
  };
  return {
    name: "workbuddy_global_checkin",
    description:
      "WorkBuddy 国际版每日签到（配合 dsh-connect-workbuddy）。账号列表来自 dsh-connect-workbuddy 的国际版凭据库；本工具只做签到与状态查询，不切换账号、不修改登录态。" +
      "用户说「国际版签到」「领积分」「看看今天签了没」「查一下国际版账号积分」时使用。" +
      "action=status 只读刷新所有（或指定）账号的今日签到状态；action=checkin 会真实签到：未签的账号领取奖励，已签的账号不会重复领取（服务端幂等）。" +
      "不确定账号 ID 时先调用 action=status，从返回的 accounts[].id 里选；不传 accountId 表示全部国际版账号。",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["status", "checkin"],
          description: "status：只读查询今日签到状态与积分；checkin：立即为全部或指定账号签到。",
        },
        accountId: {
          type: "string",
          description: "可选。只处理这个账号（取自 status 返回的 accounts[].id）；省略则处理全部国际版账号。",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: "object",
        properties: {
          action: { type: "string" },
          message: { type: "string" },
          total: { type: "number" },
          checkedIn: { type: "number" },
          pending: { type: "number" },
          failed: { type: "number" },
          claimed: { type: "number" },
          already: { type: "number" },
          creditsGained: { type: "number" },
          accounts: { type: "array", items: accountSchema },
        },
        required: ["action", "message", "accounts"],
        additionalProperties: false,
      },
      render(_args, value) {
        const lines = [`**WorkBuddy 国际版签到**：${value.message}`];
        lines.push(...describeAccounts(Array.isArray(value.accounts) ? value.accounts : []));
        return [{ type: "text", text: lines.join("\n") }];
      },
    },
    timeoutMs: 120_000,
    async execute(args, _exec) {
      if (args === null || typeof args !== "object" || Array.isArray(args)) {
        throw new Error("workbuddy_global_checkin: 参数必须是对象");
      }
      const action = args.action;
      if (action !== "status" && action !== "checkin") {
        throw new Error("workbuddy_global_checkin: action 必须是 status 或 checkin");
      }
      if (args.accountId !== undefined && typeof args.accountId !== "string") {
        throw new Error("workbuddy_global_checkin: accountId 必须是字符串");
      }
      const accountId = typeof args.accountId === "string" && args.accountId.trim() !== "" ? args.accountId.trim() : undefined;

      if (action === "status") {
        const refreshed = await engine.refreshStatuses({ accountId });
        if (!refreshed.ok) throw new Error(`workbuddy_global_checkin: ${refreshed.error}`);
        const state = engine.getState();
        const summary = state.summary;
        const accounts = state.accounts.map(accountForTool);
        const creditsSummary =
          summary.availableCreditsKnown > 0
            ? `可用积分合计 ${summary.availableCredits}${summary.availableCreditsKnown < summary.total ? `（已读取 ${summary.availableCreditsKnown}/${summary.total} 个账号）` : ""}。`
            : "可用积分暂未读取。";
        const message =
          summary.total === 0
            ? "没有找到国际版账号。请先在 dsh-connect-workbuddy 插件中登录 WorkBuddy 国际版账号。"
            : `共 ${summary.total} 个国际版账号：今日已签 ${summary.checkedIn}，待签 ${summary.pending}，异常 ${summary.failed}；${creditsSummary}`;
        return {
          action,
          message,
          total: summary.total,
          checkedIn: summary.checkedIn,
          pending: summary.pending,
          failed: summary.failed,
          claimed: 0,
          already: summary.checkedIn,
          creditsGained: 0,
          accounts,
        };
      }

      const result = await engine.runCheckin({ accountId, trigger: "tool" });
      if (!result.ok) throw new Error(`workbuddy_global_checkin: ${result.error}`);
      const state = engine.getState();
      const run = result.run;
      const summary = state.summary;
      const accounts = run.rows.map(rowForTool);
      const message =
        run.scope === "account"
          ? `账号 ${run.rows[0]?.accountName ?? ""}：${run.summary.claimed > 0 ? `签到成功 +${run.summary.creditsGained}` : run.summary.already > 0 ? "今日已签" : "签到未完成"}。`
          : `本次新签 ${run.summary.claimed} 个（+${run.summary.creditsGained} 积分），已签 ${run.summary.already} 个，失败 ${run.summary.failed} 个，跳过 ${run.summary.skipped} 个。`;
      logger?.info?.(`${PLUGIN_ID}: tool check-in finished (${run.scope})`);
      return {
        action,
        message,
        total: summary.total,
        checkedIn: summary.checkedIn,
        pending: summary.pending,
        failed: summary.failed,
        claimed: run.summary.claimed,
        already: run.summary.already,
        creditsGained: run.summary.creditsGained,
        accounts,
      };
    },
  };
}

function apply(ctx, config) {
  const logger = ctx.logger ?? console;
  const engine = createEngine({ config: config ?? {}, logger });

  ctx.effect(() => {
    engine.startScheduler();
    return () => engine.stopScheduler();
  }, `${PLUGIN_ID}: scheduler`);

  ctx.inject(["webServer"], (webCtx) => {
    const routes = [
      {
        path: ROUTES.health,
        method: "GET",
        handler: async (_req, res) => json(res, 200, { ok: true, plugin: PLUGIN_ID, version: PLUGIN_VERSION }),
      },
      {
        path: ROUTES.state,
        method: "GET",
        handler: async (_req, res) => json(res, 200, engine.getState()),
      },
      {
        path: ROUTES.checkin,
        method: "POST",
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          if (body.accountId !== undefined && typeof body.accountId !== "string") {
            return json(res, 400, { ok: false, error: "accountId 必须是字符串" });
          }
          const accountId = typeof body.accountId === "string" && body.accountId.trim() !== "" ? body.accountId.trim() : undefined;
          const result = await engine.runCheckin({ accountId, trigger: "manual" });
          if (!result.ok) {
            return json(res, result.busy ? 409 : result.code === "NOT_FOUND" ? 404 : 400, {
              ...result,
              state: engine.getState(),
            });
          }
          return json(res, 200, { ...result, state: engine.getState() });
        },
      },
      {
        path: ROUTES.refresh,
        method: "POST",
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          if (body.accountId !== undefined && typeof body.accountId !== "string") {
            return json(res, 400, { ok: false, error: "accountId 必须是字符串" });
          }
          const accountId = typeof body.accountId === "string" && body.accountId.trim() !== "" ? body.accountId.trim() : undefined;
          const result = await engine.refreshStatuses({ accountId });
          if (!result.ok) {
            return json(res, result.busy ? 409 : result.code === "NOT_FOUND" ? 404 : 400, {
              ...result,
              state: engine.getState(),
            });
          }
          return json(res, 200, { ...result, state: engine.getState() });
        },
      },
      {
        path: ROUTES.settings,
        method: "POST",
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          const patch = body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? body.settings : body;
          try {
            engine.updateSettings(patch);
            return json(res, 200, { ok: true, state: engine.getState() });
          } catch (error) {
            if (error instanceof CheckinError) return json(res, 400, { ok: false, error: error.message });
            throw error;
          }
        },
      },
    ];

    for (const route of routes) {
      webCtx.effect(
        () =>
          webCtx.webServer.register({
            kind: "exact",
            path: route.path,
            handler: async (req, res) => {
              if (req.method !== route.method) {
                res.setHeader?.("Allow", route.method);
                return json(res, 405, { error: "method not allowed" });
              }
              if (!guardLoopback(req, res)) return;
              try {
                await route.handler(req, res);
              } catch (error) {
                logger.warn?.(`${PLUGIN_ID}: route ${route.path} failed: ${errorText(error)}`);
                json(res, 500, { ok: false, error: errorText(error) });
              }
            },
          }),
        `${PLUGIN_ID}: route ${route.path}`,
      );
    }
  });

  ctx.inject(["tools"], (toolsCtx) => {
    const tools = toolsCtx.tools;
    if (tools === undefined || typeof tools.register !== "function") return;
    toolsCtx.effect(() => {
      let dispose;
      try {
        dispose = tools.register(createTool(engine, logger));
      } catch (error) {
        logger.warn?.(`${PLUGIN_ID}: failed to register tool: ${errorText(error)}`);
      }
      return () => {
        if (typeof dispose === "function") {
          try {
            dispose();
          } catch {
            // host already disposed the tool registry
          }
        }
      };
    }, `${PLUGIN_ID}: tool`);
  });

  logger.info?.(`${PLUGIN_ID}: mounted (v${PLUGIN_VERSION}); accounts from ${engine.getVaultDir()}`);
}

export { ROUTES, apply, createTool, name };
export default { name, apply };
