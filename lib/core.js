/**
 * workbuddy-global-checkin — core engine.
 *
 * Scope: WorkBuddy INTERNATIONAL (workbuddy.ai / codebuddy.ai) daily check-in
 * only. Accounts are read, never written: dsh-connect-workbuddy owns the
 * credential vault (`$DSH_HOME/workbuddy-vault/global/*.json`), login,
 * refresh and account switching. This module only:
 *   1. reads the international accounts from that vault;
 *   2. asks the billing API for today's check-in status;
 *   3. claims the daily reward when it has not been claimed yet;
 *   4. persists secret-free check-in state (cache, history, settings);
 *   5. decides when the daily automatic run is due.
 *
 * Requests follow the official desktop client's billing header shape
 * (User-Agent, Origin/Referer, X-Product / X-IDE-*, per-account
 * X-Machine-ID / X-Session-ID). No token is ever logged, returned to the
 * browser, or written into this plugin's state directory.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

export const PLUGIN_ID = "workbuddy-global-checkin";
export const PLUGIN_VERSION = "1.3.1";

/** Same app identity dsh-connect-workbuddy uses for its desktop-shaped requests. */
export const APP_VERSION = "5.8.3";
export const PRODUCT_UA = `WorkBuddy/${APP_VERSION}`;
/** Namespace shared with dsh-connect-workbuddy so both plugins present one device identity. */
export const DEVICE_ID_NAMESPACE = "dsh-connect-workbuddy/device/v1";

export const CHECKIN_STATUS_PATH = "/v2/billing/meter/checkin-activity-status";
export const CHECKIN_CLAIM_PATH = "/v2/billing/meter/daily-checkin";
export const USER_RESOURCE_PATH = "/v2/billing/meter/get-user-resource";
export const ENTERPRISE_USAGE_PATH = "/billing/meter/get-enterprise-user-usage";

export const DEFAULT_SETTINGS = Object.freeze({
  autoCheckin: true,
  checkinHour: 8,
  retryMinutes: 30,
  minSpacingMs: 600,
  includeAccountIds: [],
  excludeAccountIds: [],
});

const STATE_VERSION = 1;
const HISTORY_LIMIT = 60;
export const CHECKIN_JITTER_MINUTES = 30;
const RUN_LOCK_STALE_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const TOKEN_EXPIRY_SKEW_MS = 60_000;
const GLOBAL_DOMAINS = ["workbuddy.ai", "codebuddy.ai"];

/** Error with a stable machine-readable code; messages are safe to show to users. */
export class CheckinError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "CheckinError";
    this.code = code;
    if (extra.status !== undefined) this.status = extra.status;
  }
}

export function resolveDshHome(env = process.env) {
  const explicit = typeof env.DSH_HOME === "string" ? env.DSH_HOME.trim() : "";
  return explicit !== "" ? path.resolve(explicit) : path.join(os.homedir(), ".dsh");
}

export function resolveVaultDir(dshHome, env = process.env) {
  const explicit = typeof env.WORKBUDDY_GLOBAL_VAULT_DIR === "string" ? env.WORKBUDDY_GLOBAL_VAULT_DIR.trim() : "";
  return explicit !== "" ? path.resolve(explicit) : path.join(dshHome, "workbuddy-vault", "global");
}

export function resolveStateDir(dshHome, env = process.env) {
  const explicit = typeof env.WORKBUDDY_GLOBAL_CHECKIN_DIR === "string" ? env.WORKBUDDY_GLOBAL_CHECKIN_DIR.trim() : "";
  return explicit !== "" ? path.resolve(explicit) : path.join(dshHome, "workbuddy-global-checkin");
}

export function isGlobalDomain(domain) {
  const value = String(domain ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (value === "") return false;
  return GLOBAL_DOMAINS.some((base) => value === base || value.endsWith(`.${base}`));
}

/** Billing host for an international credential; follows the credential's own brand domain. */
export function baseUrlFor(domain) {
  const value = String(domain ?? "").trim().toLowerCase();
  if (value === "codebuddy.ai" || value.endsWith(".codebuddy.ai")) return "https://www.codebuddy.ai";
  return "https://www.workbuddy.ai";
}

export function deriveDeviceId(uid, purpose, salt) {
  if (!uid || !salt) return "";
  return createHash("sha256")
    .update(`${DEVICE_ID_NAMESPACE}\0${salt}\0${purpose}\0${uid}`, "utf8")
    .digest("hex")
    .slice(0, 36);
}

/**
 * Read (or lazily create) the per-install device salt shared with
 * dsh-connect-workbuddy. Never throws.
 */
export function readDeviceSalt(dshHome, options = {}) {
  const create = options.create !== false;
  const file = path.join(dshHome, ".workbuddy-device.json");
  const read = () => {
    try {
      const doc = JSON.parse(readFileSync(file, "utf8"));
      const salt = typeof doc?.salt === "string" ? doc.salt : "";
      if (doc?.version !== 1 || !/^[0-9a-f]{64}$/.test(salt)) {
        return { state: "invalid", path: file };
      }
      return { state: "ok", path: file, salt };
    } catch (error) {
      if (error?.code === "ENOENT") return { state: "absent", path: file };
      return { state: "unreadable", path: file, reason: error?.code ?? "read-failed" };
    }
  };
  const first = read();
  if (first.state !== "absent" || !create) return first;
  try {
    mkdirSync(dshHome, { recursive: true, mode: 0o700 });
    const salt = randomBytes(32).toString("hex");
    const doc = { version: 1, salt, createdAt: new Date().toISOString() };
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    return { state: "ok", path: file, salt };
  } catch (error) {
    if (error?.code === "EEXIST") return read();
    return { state: "unwritable", path: file, reason: error?.code ?? "write-failed" };
  }
}

/** Convert a seconds-or-milliseconds timestamp to epoch milliseconds; 0 when absent. */
export function toEpochMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    const parsed = Number(value);
    return parsed > 1e12 ? parsed : parsed * 1000;
  }
  return 0;
}

/**
 * Read the international accounts from dsh-connect-workbuddy's vault.
 * Read-only. Returns only what check-in needs; the refresh token is never read.
 */
export function readVaultAccounts(vaultDir) {
  const result = { accounts: [], errors: [], dir: vaultDir, exists: false };
  let names;
  try {
    names = readdirSync(vaultDir);
  } catch (error) {
    if (error?.code !== "ENOENT") result.errors.push({ file: "", reason: error?.code ?? "read-failed" });
    return result;
  }
  result.exists = true;
  for (const file of names.filter((name) => name.endsWith(".json") && !name.startsWith(".")).sort()) {
    const fullPath = path.join(vaultDir, file);
    try {
      const doc = JSON.parse(readFileSync(fullPath, "utf8"));
      const auth = doc && typeof doc.auth === "object" && doc.auth !== null ? doc.auth : {};
      const profile = doc && typeof doc.account === "object" && doc.account !== null ? doc.account : {};
      const accessToken = typeof auth.accessToken === "string" ? auth.accessToken : "";
      if (accessToken === "") {
        result.errors.push({ file, reason: "missing-access-token" });
        continue;
      }
      const domain = String(auth.domain || profile.domain || "").trim();
      if (domain !== "" && !isGlobalDomain(domain)) continue;
      const rawId = String(doc.accountId || file.replace(/\.json$/i, "")).trim();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(rawId)) {
        result.errors.push({ file, reason: "invalid-account-id" });
        continue;
      }
      const uid = String(profile.uid ?? profile.Uid ?? "").trim();
      const name =
        String(profile.nickname ?? profile.displayName ?? profile.enterpriseUserName ?? "").trim() ||
        `账号 ${rawId.slice(0, 6)}`;
      result.accounts.push({
        id: rawId,
        name,
        uid,
        domain: domain || "www.workbuddy.ai",
        enterpriseId: String(profile.enterpriseId ?? profile.EnterpriseId ?? "").trim(),
        accessToken,
        expiresAtMs: toEpochMs(auth.expiresAt),
        owner: String(doc.owner ?? "unknown"),
        vaultFile: file,
      });
    } catch {
      result.errors.push({ file, reason: "invalid-json" });
    }
  }
  result.accounts.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
  return result;
}

/**
 * Headers shaped like the official desktop client's billing requests.
 * We deliberately do NOT invent an X-Device-Token: that token can only come
 * from the official SDK, so absent it we send the stable per-account device
 * ID pair instead (the same virtual-device mode dsh-connect-workbuddy uses).
 */
export function nativeHeaders(account, options = {}) {
  const salt = typeof options.salt === "string" ? options.salt : "";
  const appVersion = options.appVersion || APP_VERSION;
  const base = baseUrlFor(account.domain);
  const headers = {
    Authorization: `Bearer ${account.accessToken}`,
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": `WorkBuddy/${appVersion}`,
    "X-Requested-With": "XMLHttpRequest",
    "X-CodeBuddy-Request": "1",
    "Accept-Language": "en-US",
    Origin: base,
    Referer: `${base}/`,
    "X-Agent-Purpose": "conversation",
    "X-IDE-Name": "WorkBuddy",
    "X-IDE-Type": "WorkBuddy",
    "X-IDE-Version": appVersion,
    "X-Product": "WorkBuddy",
  };
  if (account.uid) headers["X-User-Id"] = account.uid;
  if (account.domain) headers["X-Domain"] = account.domain;
  if (account.enterpriseId) {
    headers["X-Enterprise-Id"] = account.enterpriseId;
    headers["X-Tenant-Id"] = account.enterpriseId;
  }
  if (salt && account.uid) {
    const machineId = deriveDeviceId(account.uid, "machine", salt);
    const sessionId = deriveDeviceId(account.uid, "session", salt);
    if (machineId) headers["X-Machine-ID"] = machineId;
    if (sessionId) headers["X-Session-ID"] = sessionId;
  }
  return headers;
}

/** Remove anything that looks like a credential before a message reaches logs/UI/state. */
export function redact(text, limit = 300) {
  return String(text ?? "")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, "[redacted-token]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, "Bearer [redacted]")
    .replace(/((?:access_token|refresh_token|token|authorization|state)=)[^&\s"']+/giu, "$1[redacted]")
    .replace(/[\r\n\t]+/gu, " ")
    .trim()
    .slice(0, limit);
}

function looksLikeAuthFailure(message) {
  return /unauthor|invalid[\s_-]*(access[\s_-]*)?token|token[\s_-]*(expired|invalid|missing)|session[\s_-]*(expired|invalid|dead)|not[\s_-]*logged|login[\s_-]*required|请重新登录|登录.{0,4}(失效|过期)|未登录/iu.test(
    message,
  );
}

function authFailureMessage() {
  return "登录态失效或已过期，请在 dsh-connect-workbuddy 插件中重新登录该国际版账号";
}

function dataObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function numberField(data, keys) {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}

async function postBilling(account, apiPath, options = {}, body = {}) {
  if (!isGlobalDomain(account.domain)) {
    throw new CheckinError("INVALID_ACCOUNT", "该账号不属于 WorkBuddy 国际版，已跳过");
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const url = `${baseUrlFor(account.domain)}${apiPath}`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: nativeHeaders(account, options),
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new CheckinError("NETWORK", `请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络后重试`);
    }
    throw new CheckinError("NETWORK", `网络请求失败：${redact(error?.message ?? error, 160)}`);
  }
  let text = "";
  try {
    text = await response.text();
  } catch {
    throw new CheckinError("NETWORK", "读取上游响应失败，请稍后重试");
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    if (response.status === 401 || response.status === 403) {
      throw new CheckinError("AUTH", authFailureMessage(), { status: response.status });
    }
    throw new CheckinError("UPSTREAM", `上游返回了非 JSON 响应（HTTP ${response.status}）`, { status: response.status });
  }
  const envelope = dataObject(document);
  const code = Number.isFinite(Number(envelope.code)) ? Number(envelope.code) : -1;
  const msg = typeof envelope.msg === "string" ? envelope.msg : typeof envelope.message === "string" ? envelope.message : "";
  if (response.status === 401 || response.status === 403 || (code !== 0 && looksLikeAuthFailure(msg))) {
    throw new CheckinError("AUTH", authFailureMessage(), { status: response.status });
  }
  if (!response.ok || code !== 0) {
    const detail = redact(msg || `HTTP ${response.status}`, 160);
    throw new CheckinError("UPSTREAM", `上游返回错误（HTTP ${response.status}${code >= 0 ? `，code ${code}` : ""}）：${detail}`, {
      status: response.status,
    });
  }
  return dataObject(envelope.data);
}

/** Read today's check-in state without changing anything on the account. */
export async function fetchCheckinStatus(account, options = {}) {
  const data = await postBilling(account, CHECKIN_STATUS_PATH, options);
  const todayCheckedIn = data.today_checked_in === true || data.todayCheckedIn === true;
  const milestones = Array.isArray(data.milestones)
    ? data.milestones
        .filter((item) => item && typeof item === "object")
        .map((item) => ({
          days: numberField(item, ["days"]),
          credit: numberField(item, ["credit"]),
          claimed: item.claimed === true,
        }))
        .slice(0, 10)
    : [];
  return {
    active: data.active === true,
    todayCheckedIn,
    dailyCredit: numberField(data, ["daily_credit", "dailyCredit"]),
    todayCredit: numberField(data, ["today_credit", "todayCredit"]),
    totalCredits: numberField(data, ["total_credits", "totalCredits"]),
    cumulativeDays: numberField(data, ["cumulative_days", "cumulativeDays"]),
    streakDays: numberField(data, ["streak_days", "streakDays"]),
    bonusCredit: numberField(data, ["bonus_credit", "bonusCredit"]),
    checkinDates: Array.isArray(data.checkin_dates)
      ? data.checkin_dates.filter((item) => typeof item === "string").slice(0, 40)
      : [],
    milestones,
    claimButtonText: typeof data.claim_button_text === "string" ? data.claim_button_text : "",
    startTime: typeof data.start_time === "string" ? data.start_time : "",
    endTime: typeof data.end_time === "string" ? data.end_time : "",
  };
}

/** Claim today's check-in reward. The caller must have checked today_checked_in first. */
export async function claimDailyCheckin(account, options = {}) {
  const data = await postBilling(account, CHECKIN_CLAIM_PATH, options);
  return {
    credit: numberField(data, ["credit", "today_credit", "todayCredit"]),
    streakDays: numberField(data, ["streak_days", "streakDays"]),
    isStreakDay: data.is_streak_day === true || data.isStreakDay === true,
    todayCredit: numberField(data, ["today_credit", "todayCredit"]),
    totalCredits: numberField(data, ["total_credits", "totalCredits"]),
  };
}

function formatLocalDateTime(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function preciseNumberField(account, key) {
  const rawPrecise = account[`${key}Precise`];
  if (typeof rawPrecise === "string" && rawPrecise !== "") {
    const parsed = Number.parseFloat(rawPrecise);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof rawPrecise === "number" && Number.isFinite(rawPrecise)) return rawPrecise;
  return typeof account[key] === "number" && Number.isFinite(account[key]) ? account[key] : 0;
}

function parseDateValue(raw) {
  if (typeof raw === "number" && raw > 0xe8d4a51000) return raw;
  if (typeof raw === "string" && raw !== "") {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return undefined;
}

/**
 * Sum spendable credits from a get-user-resource payload. Mirrors the official
 * desktop client's package accounting (same rules dsh-connect-workbuddy uses):
 * monthly packages (CapacityType 4) report their remaining allowance in
 * CycleCapacityRemain, one-off packages in CapacityRemain; empty or expired
 * one-off packages are ignored. Non-credit units are skipped.
 */
export function parseAvailableCredits(data, nowMs = Date.now()) {
  const wrapper = dataObject(data);
  const response = dataObject(wrapper.Response);
  const inner = dataObject(response.Data);
  const rawAccounts = Array.isArray(inner.Accounts) ? inner.Accounts : [];
  let total = 0;
  let packageCount = 0;
  for (const raw of rawAccounts) {
    if (!raw || typeof raw !== "object") continue;
    const unitRaw = raw.CapacityUnit;
    const hasUnit = typeof unitRaw === "string" && unitRaw.trim() !== "";
    const unit = hasUnit ? unitRaw.trim().toLowerCase() : "";
    const isCreditsUnit = unit === "credits" || unit === "credit";
    const subProduct = typeof raw.SubProductCode === "string" ? raw.SubProductCode.trim().toLowerCase() : "";
    if (hasUnit ? !isCreditsUnit : subProduct.includes("resource_points")) continue;
    const monthly = Number(raw.CapacityType) === 4;
    const hasCycleRemain = raw.CycleCapacityRemain !== undefined || raw.CycleCapacityRemainPrecise !== undefined;
    const remainRaw = hasCycleRemain ? preciseNumberField(raw, "CycleCapacityRemain") : preciseNumberField(raw, "CapacityRemain");
    const remain = remainRaw < 0 ? 0 : remainRaw;
    const cycleEndMs = parseDateValue(raw.CycleEndTime);
    const expiresAtMs = monthly ? undefined : parseDateValue(raw.ExpiredTime) ?? cycleEndMs;
    if (!monthly && (remain <= 0 || (expiresAtMs !== undefined && expiresAtMs <= nowMs))) continue;
    total += remain;
    packageCount += 1;
  }
  return { available: Math.round(total * 100) / 100, packageCount, rawAccountCount: rawAccounts.length };
}

/** Enterprise members keep credits on the enterprise account: remaining = limitNum - credit (credit is spent). */
export function parseEnterpriseAvailableCredits(data) {
  const wrapper = dataObject(data);
  if (wrapper.limitNum === undefined && wrapper.credit === undefined) return null;
  const limit = numberField(wrapper, ["limitNum"]);
  const spent = numberField(wrapper, ["credit"]);
  if (!(limit > 0)) return null;
  return Math.max(0, Math.round((limit - spent) * 100) / 100);
}

/** Read the account's real spendable credit balance (read-only, billing API). */
export async function fetchAvailableCredits(account, options = {}) {
  const nowMs = typeof options.now === "function" ? options.now() : Date.now();
  const data = await postBilling(account, USER_RESOURCE_PATH, options, {
    PageNumber: 1,
    PageSize: 100,
    ProductCode: "p_tcaca",
    Status: [0, 3],
    PackageEndTimeRangeBegin: formatLocalDateTime(new Date(nowMs)),
    PackageEndTimeRangeEnd: formatLocalDateTime(new Date(nowMs + 3185136e6)),
  });
  const parsed = parseAvailableCredits(data, nowMs);
  if (parsed.rawAccountCount === 0 && account.enterpriseId) {
    try {
      const usage = await postBilling(account, ENTERPRISE_USAGE_PATH, options, {});
      const enterpriseAvailable = parseEnterpriseAvailableCredits(usage);
      if (enterpriseAvailable !== null) {
        return { available: enterpriseAvailable, packageCount: 0, source: "enterprise" };
      }
    } catch {
      // Fall through to the (empty) personal resource result.
    }
  }
  return { available: parsed.available, packageCount: parsed.packageCount, source: "resource" };
}

export function defaultWait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function spacingFor(accountId, minSpacingMs) {
  const digest = createHash("sha256").update(String(accountId), "utf8").digest();
  const jitter = digest[0] % 200;
  return Math.max(0, minSpacingMs) + jitter;
}

export function summarizeRows(rows) {
  const summary = {
    total: rows.length,
    claimed: 0,
    already: 0,
    failed: 0,
    skipped: 0,
    creditsGained: 0,
    todayCredits: 0,
    totalCredits: 0,
    availableCredits: 0,
    availableCreditsKnown: 0,
  };
  for (const row of rows) {
    if (row.status === "claimed") {
      summary.claimed += 1;
      summary.creditsGained += Number(row.credit) || 0;
    } else if (row.status === "already") {
      summary.already += 1;
    } else if (row.status === "failed") {
      summary.failed += 1;
    } else if (row.status === "skipped") {
      summary.skipped += 1;
    }
    if (row.status === "claimed" || row.status === "already") {
      summary.todayCredits += Number(row.todayCredit) || 0;
      summary.totalCredits += Number(row.totalCredits) || 0;
    }
    if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) {
      summary.availableCredits += row.availableCredits;
      summary.availableCreditsKnown += 1;
    }
  }
  summary.creditsGained = Math.round(summary.creditsGained * 100) / 100;
  summary.todayCredits = Math.round(summary.todayCredits * 100) / 100;
  summary.totalCredits = Math.round(summary.totalCredits * 100) / 100;
  summary.availableCredits = Math.round(summary.availableCredits * 100) / 100;
  return summary;
}

function baseRow(account) {
  return { accountId: account.id, accountName: account.name };
}

/**
 * Best-effort balance read: a failing balance lookup must never turn a
 * successful check-in or status refresh into a failure.
 */
async function readBalance(account, deps) {
  try {
    const balance = await fetchAvailableCredits(account, deps);
    // The official UI shows whole credits; keep the same rounding so both views agree.
    return { availableCredits: Math.round(balance.available) };
  } catch {
    return {};
  }
}

/** True when the cache already proves this account checked in on `dayKey` (local date). */
function checkedOnDay(cached, dayKey) {
  if (!cached || cached.todayCheckedIn !== true) return false;
  if (typeof cached.checkedDay === "string" && cached.checkedDay !== "") return cached.checkedDay === dayKey;
  return localDayKey(Number(cached.checkedAtMs) || 0) === dayKey;
}

async function checkinOne(account, deps) {
  const atMs = deps.now();
  const base = baseRow(account);
  try {
    const cached = deps.getCached?.(account.id);
    if (checkedOnDay(cached, localDayKey(atMs))) {
      // Already checked in today: keep the checked-in result and only refresh the balance.
      // No further check-in status read or claim call is made for this account today.
      const balance = await readBalance(account, deps);
      return {
        ...base,
        status: "already",
        credit: 0,
        todayCredit: Number(cached.todayCredit) || 0,
        totalCredits: Number(cached.totalCredits) || 0,
        streakDays: Number(cached.streakDays) || 0,
        cumulativeDays: Number(cached.cumulativeDays) || 0,
        atMs: deps.now(),
        balanceOnly: true,
        ...balance,
      };
    }
    const status = await fetchCheckinStatus(account, deps);
    if (!status.active) {
      return {
        ...base,
        status: "skipped",
        code: "INACTIVE",
        message: "签到活动当前未开启",
        atMs: deps.now(),
        statusData: status,
        ...(await readBalance(account, deps)),
      };
    }
    if (status.todayCheckedIn) {
      return {
        ...base,
        status: "already",
        credit: 0,
        todayCredit: status.todayCredit,
        totalCredits: status.totalCredits,
        streakDays: status.streakDays,
        cumulativeDays: status.cumulativeDays,
        atMs: deps.now(),
        statusData: status,
        ...(await readBalance(account, deps)),
      };
    }
    const claim = await claimDailyCheckin(account, deps);
    let latest = null;
    try {
      latest = await fetchCheckinStatus(account, deps);
    } catch {
      // The claim already succeeded; a failed follow-up read must not turn it into a failure.
    }
    return {
      ...base,
      status: "claimed",
      credit: claim.credit,
      todayCredit: latest ? latest.todayCredit : claim.todayCredit || claim.credit,
      totalCredits: latest ? latest.totalCredits : claim.totalCredits,
      streakDays: latest ? latest.streakDays : claim.streakDays,
      cumulativeDays: latest ? latest.cumulativeDays : 0,
      atMs: deps.now(),
      statusData: {
        ...(latest ?? status),
        todayCheckedIn: true,
        todayCredit: latest ? latest.todayCredit : claim.todayCredit || claim.credit,
      },
      ...(await readBalance(account, deps)),
    };
  } catch (error) {
    const code = error instanceof CheckinError ? error.code : "UNKNOWN";
    return {
      ...base,
      status: "failed",
      code,
      message: redact(error?.message ?? error),
      atMs: deps.now(),
    };
  }
}

/**
 * Check in every account, serially, with spacing. Never throws for a single
 * account failure: every problem becomes that account's row.
 */
export async function runCheckinForAccounts(accounts, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const wait = deps.wait ?? defaultWait;
  const settings = { ...DEFAULT_SETTINGS, ...(deps.settings ?? {}) };
  const rows = [];
  let issued = 0;
  for (const account of accounts) {
    const base = baseRow(account);
    if (account.expiresAtMs > 0 && account.expiresAtMs <= now() + TOKEN_EXPIRY_SKEW_MS) {
      const row = { ...base, status: "failed", code: "AUTH", message: authFailureMessage(), atMs: now() };
      rows.push(row);
      deps.onRow?.(row);
      continue;
    }
    if (issued > 0) await wait(spacingFor(account.id, settings.minSpacingMs));
    issued += 1;
    const row = await checkinOne(account, { ...deps, now });
    rows.push(row);
    deps.onRow?.(row);
  }
  return { rows, summary: summarizeRows(rows) };
}

/** Read-only status refresh for every account. Never claims. */
export async function refreshStatusesForAccounts(accounts, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const wait = deps.wait ?? defaultWait;
  const settings = { ...DEFAULT_SETTINGS, ...(deps.settings ?? {}) };
  const rows = [];
  let issued = 0;
  for (const account of accounts) {
    const base = baseRow(account);
    if (account.expiresAtMs > 0 && account.expiresAtMs <= now() + TOKEN_EXPIRY_SKEW_MS) {
      const row = { ...base, status: "failed", code: "AUTH", message: authFailureMessage(), atMs: now() };
      rows.push(row);
      deps.onRow?.(row);
      continue;
    }
    if (issued > 0) await wait(spacingFor(account.id, settings.minSpacingMs));
    issued += 1;
    const cached = deps.getCached?.(account.id);
    if (checkedOnDay(cached, localDayKey(now()))) {
      // Already checked in today: keep the checked-in cache, only refresh the balance.
      const balance = await readBalance(account, deps);
      rows.push({ ...base, status: "ok", atMs: now(), balanceOnly: true, ...balance });
      deps.onRow?.(rows[rows.length - 1]);
      continue;
    }
    try {
      const status = await fetchCheckinStatus(account, deps);
      const balance = await readBalance(account, deps);
      rows.push({ ...base, status: "ok", atMs: now(), statusData: status, ...balance });
    } catch (error) {
      const code = error instanceof CheckinError ? error.code : "UNKNOWN";
      rows.push({ ...base, status: "failed", code, message: redact(error?.message ?? error), atMs: now() });
    }
    deps.onRow?.(rows[rows.length - 1]);
  }
  return {
    rows,
    summary: {
      total: rows.length,
      ok: rows.filter((row) => row.status === "ok").length,
      failed: rows.filter((row) => row.status === "failed").length,
    },
  };
}

export function sanitizeRow(row) {
  const clean = {
    accountId: String(row.accountId ?? ""),
    accountName: String(row.accountName ?? ""),
    status: String(row.status ?? "failed"),
    atMs: Number(row.atMs) || 0,
  };
  if (typeof row.credit === "number") clean.credit = row.credit;
  if (typeof row.todayCredit === "number") clean.todayCredit = row.todayCredit;
  if (typeof row.totalCredits === "number") clean.totalCredits = row.totalCredits;
  if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) clean.availableCredits = row.availableCredits;
  if (typeof row.streakDays === "number") clean.streakDays = row.streakDays;
  if (typeof row.cumulativeDays === "number") clean.cumulativeDays = row.cumulativeDays;
  if (row.code) clean.code = String(row.code);
  if (row.message) clean.message = redact(row.message);
  return clean;
}

export function localDayKey(ms) {
  const date = new Date(ms);
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic random trigger instant for the local day containing `ms`.
 * Centred on `hour:00` with a ±30 min offset derived from the local day key,
 * the configured hour and the install salt, so restarts and repeated ticks
 * never re-draw. The result is clamped to the local day [00:00, 23:59:59.999]
 * when ±30 min would cross midnight; therefore hours 0 and 23 use the
 * in-day half of the window only.
 */
export function randomCheckinTargetFor(ms, hour, salt = DEVICE_ID_NAMESPACE) {
  const date = new Date(ms);
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const dayStart = new Date(year, month, day, 0, 0, 0, 0).getTime();
  const nextDayStart = new Date(year, month, day + 1, 0, 0, 0, 0).getTime();
  const center = new Date(year, month, day, hour, 0, 0, 0).getTime();
  const key = `${PLUGIN_ID}/checkin-target/v1\0${String(salt)}\0${localDayKey(dayStart)}\0${hour}`;
  const digest = createHash("sha256").update(key).digest();
  const ratio = digest.readUInt32BE(0) / 0xFFFFFFFF;
  const offsetMs = Math.round((ratio * 2 - 1) * CHECKIN_JITTER_MINUTES * 60_000);
  return Math.min(Math.max(center + offsetMs, dayStart), nextDayStart - 1);
}

/**
 * Pure scheduler decision. Once per local day, at/after that day's random
 * trigger inside ±30 min of checkinHour:00, run a full check-in pass. A pass
 * with failures is retried every retryMinutes; a clean pass (or one where
 * every account is already checked in) ends the day.
 * `targetAtMs` is the persisted/deterministic daily instant when available.
 */
export function decideScheduler(nowMs, settings, lastRun, accountCount, targetAtMs = null) {
  const cfg = { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
  if (!cfg.autoCheckin) return { action: "idle", reason: "auto-off", nextRunAtMs: null };
  const target = Number.isFinite(targetAtMs) && targetAtMs > 0
    ? targetAtMs
    : randomCheckinTargetFor(nowMs, cfg.checkinHour);
  if (nowMs < target) return { action: "idle", reason: "before-window", nextRunAtMs: target };
  const date = new Date(nowMs);
  const nextDay = randomCheckinTargetFor(
    new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12, 0, 0, 0).getTime(),
    cfg.checkinHour,
  );
  if (accountCount === 0) return { action: "idle", reason: "no-accounts", nextRunAtMs: nextDay };
  const day = localDayKey(nowMs);
  if (lastRun && lastRun.day === day) {
    const clean = lastRun.summary && Number(lastRun.summary.failed) === 0;
    const sameRoster = Number(lastRun.accountCount) === accountCount;
    if (clean && sameRoster) {
      return { action: "idle", reason: "done-today", nextRunAtMs: nextDay };
    }
    if (clean && !sameRoster) {
      return { action: "run", reason: "accounts-changed", nextRunAtMs: nowMs };
    }
    const retryAt = (Number(lastRun.atMs) || 0) + Math.max(1, Number(cfg.retryMinutes) || 30) * 60_000;
    if (nowMs < retryAt) return { action: "idle", reason: "retry-wait", nextRunAtMs: retryAt };
    return { action: "run", reason: "retry", nextRunAtMs: nowMs };
  }
  return { action: "run", reason: "scheduled", nextRunAtMs: nowMs };
}

export function normalizeSettings(patch, base = DEFAULT_SETTINGS) {
  const errors = [];
  const current = { ...DEFAULT_SETTINGS, ...(base ?? {}) };
  const next = { ...current };
  if (patch === undefined || patch === null) return { ok: true, value: next, errors };
  if (typeof patch !== "object" || Array.isArray(patch)) return { ok: false, value: current, errors: ["设置必须是对象"] };
  const allowed = new Set(Object.keys(DEFAULT_SETTINGS));
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) errors.push(`未知设置项：${key}`);
  }
  if ("autoCheckin" in patch) {
    if (typeof patch.autoCheckin !== "boolean") errors.push("autoCheckin 必须是布尔值");
    else next.autoCheckin = patch.autoCheckin;
  }
  if ("checkinHour" in patch) {
    const value = Number(patch.checkinHour);
    if (!Number.isInteger(value) || value < 0 || value > 23) errors.push("checkinHour 必须是 0–23 的整数");
    else next.checkinHour = value;
  }
  if ("retryMinutes" in patch) {
    const value = Number(patch.retryMinutes);
    if (!Number.isInteger(value) || value < 5 || value > 720) errors.push("retryMinutes 必须是 5–720 的整数");
    else next.retryMinutes = value;
  }
  if ("minSpacingMs" in patch) {
    const value = Number(patch.minSpacingMs);
    if (!Number.isInteger(value) || value < 300 || value > 5000) errors.push("minSpacingMs 必须是 300–5000 的整数");
    else next.minSpacingMs = value;
  }
  for (const key of ["includeAccountIds", "excludeAccountIds"]) {
    if (!(key in patch)) continue;
    const raw = patch[key];
    if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(item))) {
      errors.push(`${key} 必须是账号 ID 字符串数组`);
      continue;
    }
    next[key] = [...new Set(raw)].slice(0, 200);
  }
  return { ok: errors.length === 0, value: errors.length === 0 ? next : current, errors };
}

export function selectAccounts(vault, settings) {
  const include = new Set(settings.includeAccountIds ?? []);
  const exclude = new Set(settings.excludeAccountIds ?? []);
  return vault.accounts.filter((account) => {
    if (include.size > 0 && !include.has(account.id)) return false;
    if (exclude.has(account.id)) return false;
    return true;
  });
}

function emptyState(config = {}) {
  const normalized = normalizeSettings(config, DEFAULT_SETTINGS);
  return {
    version: STATE_VERSION,
    settings: normalized.ok ? normalized.value : { ...DEFAULT_SETTINGS },
    cache: {},
    lastRun: null,
    dailyTarget: null,
    history: [],
  };
}

function loadState(stateDir, config) {
  const base = emptyState(config);
  try {
    const doc = JSON.parse(readFileSync(path.join(stateDir, "state.json"), "utf8"));
    if (!doc || doc.version !== STATE_VERSION) return base;
    const merged = normalizeSettings(doc.settings, base.settings);
    return {
      version: STATE_VERSION,
      settings: merged.ok ? merged.value : base.settings,
      cache: doc.cache && typeof doc.cache === "object" && !Array.isArray(doc.cache) ? doc.cache : {},
      lastRun: doc.lastRun && typeof doc.lastRun === "object" ? doc.lastRun : null,
      dailyTarget: doc.dailyTarget && typeof doc.dailyTarget === "object" ? doc.dailyTarget : null,
      history: Array.isArray(doc.history) ? doc.history.slice(-HISTORY_LIMIT) : [],
    };
  } catch {
    return base;
  }
}

function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

function acquireRunLock(stateDir, now) {
  const lockPath = path.join(stateDir, "run.lock");
  const release = () => {
    try {
      unlinkSync(lockPath);
    } catch {
      // already released or removed
    }
  };
  try {
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  } catch {
    return { acquired: true, release() {}, degraded: true };
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockPath, "wx", 0o600);
      try {
        writeFileSync(fd, JSON.stringify({ pid: process.pid, atMs: now() }));
      } finally {
        closeSync(fd);
      }
      return { acquired: true, release, degraded: false };
    } catch (error) {
      if (error?.code !== "EEXIST") return { acquired: true, release() {}, degraded: true };
      try {
        const stat = statSync(lockPath);
        if (now() - stat.mtimeMs > RUN_LOCK_STALE_MS) {
          unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      return { acquired: false, release() {} };
    }
  }
  return { acquired: false, release() {} };
}

function cacheFromStatus(status, atMs) {
  return {
    active: status.active === true,
    todayCheckedIn: status.todayCheckedIn === true,
    checkedDay: status.todayCheckedIn === true ? localDayKey(atMs) : "",
    dailyCredit: Number(status.dailyCredit) || 0,
    todayCredit: Number(status.todayCredit) || 0,
    totalCredits: Number(status.totalCredits) || 0,
    availableCredits: null,
    balanceAtMs: 0,
    cumulativeDays: Number(status.cumulativeDays) || 0,
    streakDays: Number(status.streakDays) || 0,
    bonusCredit: Number(status.bonusCredit) || 0,
    milestones: Array.isArray(status.milestones) ? status.milestones.slice(0, 6) : [],
    checkedAtMs: atMs,
    lastError: "",
    authExpired: false,
  };
}

function rowOutcomeOf(row) {
  const outcome = { accountId: row.accountId, accountName: row.accountName, status: row.status, atMs: row.atMs };
  if (typeof row.credit === "number") outcome.credit = row.credit;
  if (typeof row.todayCredit === "number") outcome.todayCredit = row.todayCredit;
  if (typeof row.totalCredits === "number") outcome.totalCredits = row.totalCredits;
  if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) outcome.availableCredits = row.availableCredits;
  if (typeof row.streakDays === "number") outcome.streakDays = row.streakDays;
  if (typeof row.cumulativeDays === "number") outcome.cumulativeDays = row.cumulativeDays;
  if (row.code) outcome.code = row.code;
  if (row.message) outcome.message = redact(row.message);
  return outcome;
}

/**
 * Create the check-in engine. Pure Node (no Cordis / DSH imports), so it can
 * be unit-tested and used by the CLI as well as the host plugin.
 */
export function createEngine(options = {}) {
  const env = options.env ?? process.env;
  const dshHome = options.dshHome ?? resolveDshHome(env);
  const vaultDir = options.vaultDir ?? resolveVaultDir(dshHome, env);
  const stateDir = options.stateDir ?? resolveStateDir(dshHome, env);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const wait = options.wait ?? defaultWait;
  const logger = options.logger ?? { info() {}, warn() {}, error() {} };
  const tickMs = Math.max(5_000, Number(options.tickMs) || 30_000);
  const startupDelayMs = Math.max(0, Number(options.startupDelayMs ?? 4_000));
  const statePath = path.join(stateDir, "state.json");
  let state = loadState(stateDir, options.config);
  let dailyTargetDirty = false;
  const saltInfo = readDeviceSalt(dshHome, { create: false });
  const scheduleSalt = saltInfo.state === "ok" ? saltInfo.salt : DEVICE_ID_NAMESPACE;
  let running = null;
  let timer = null;
  let tickInFlight = false;
  let lastTickAtMs = 0;
  let lastDecision = null;

  function saveState() {
    try {
      writeJsonAtomic(statePath, state);
      dailyTargetDirty = false;
    } catch (error) {
      logger.warn?.(`${PLUGIN_ID}: failed to persist state: ${error?.code ?? "write-failed"}`);
    }
  }

  function accountsNow() {
    const vault = readVaultAccounts(vaultDir);
    return { vault, accounts: selectAccounts(vault, state.settings) };
  }

  /** One stable random target per local day; persisted into state.json for inspection. */
  function dailyTargetFor(atMs, persist = false) {
    const day = localDayKey(atMs);
    const hour = state.settings.checkinHour;
    const existing = state.dailyTarget;
    if (existing && existing.day === day && existing.hour === hour && Number.isFinite(existing.atMs)) {
      if (persist && dailyTargetDirty) saveState();
      return existing;
    }
    const target = {
      day,
      hour,
      atMs: randomCheckinTargetFor(atMs, hour, scheduleSalt),
    };
    state.dailyTarget = target;
    dailyTargetDirty = true;
    if (persist) saveState();
    return target;
  }

  function applyRowToCache(row) {
    const id = row.accountId;
    const previous = state.cache[id] ?? {};
    if (row.statusData) {
      const next = cacheFromStatus(row.statusData, row.atMs);
      if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) {
        next.availableCredits = row.availableCredits;
        next.balanceAtMs = row.atMs;
      } else if (Number.isFinite(previous.availableCredits)) {
        // Balance lookup failed this round: keep the last known value instead of zeroing it.
        next.availableCredits = Number(previous.availableCredits);
        next.balanceAtMs = Number(previous.balanceAtMs) || 0;
      }
      if (row.status === "claimed") {
        next.todayCheckedIn = true;
        next.checkedDay = localDayKey(row.atMs);
        if (row.todayCredit !== undefined) next.todayCredit = row.todayCredit;
        if (row.totalCredits !== undefined) next.totalCredits = row.totalCredits;
        next.lastClaimAtMs = row.atMs;
        next.lastClaimCredit = row.credit ?? 0;
      }
      state.cache[id] = { ...previous, ...next, name: row.accountName };
      return;
    }
    if (row.status === "failed") {
      state.cache[id] = {
        ...previous,
        name: row.accountName,
        checkedAtMs: row.atMs,
        lastError: redact(row.message ?? "签到失败"),
        authExpired: row.code === "AUTH",
      };
      return;
    }
    if (row.status === "already" || row.balanceOnly === true) {
      // Checked in today: keep every check-in field as-is, only merge the freshly read balance.
      const next = { ...previous, name: row.accountName };
      if (!next.checkedDay && next.todayCheckedIn === true) {
        // Backfill the day key for caches written before checkedDay existed.
        next.checkedDay = localDayKey(Number(previous.checkedAtMs) || row.atMs);
      }
      if (typeof row.availableCredits === "number" && Number.isFinite(row.availableCredits)) {
        next.availableCredits = row.availableCredits;
        next.balanceAtMs = row.atMs;
      }
      state.cache[id] = next;
    }
  }

  function sanitizeAccount(account, atMs) {
    const cached = state.cache[account.id] ?? null;
    const todayKey = localDayKey(atMs);
    const checkedToday = checkedOnDay(cached, todayKey);
    const expired = account.expiresAtMs > 0 && account.expiresAtMs <= atMs + TOKEN_EXPIRY_SKEW_MS;
    const needsRelogin = expired || cached?.authExpired === true;
    let status = "unknown";
    if (checkedToday) status = "checked";
    else if (needsRelogin) status = "auth";
    else if (cached?.lastError) status = "error";
    else if (cached?.checkedAtMs) status = "pending";
    return {
      id: account.id,
      name: account.name,
      owner: account.owner,
      domain: account.domain,
      expiresAtMs: account.expiresAtMs,
      needsRelogin,
      status,
      cached: cached
        ? {
            active: cached.active === true,
            todayCheckedIn: checkedToday,
            dailyCredit: Number(cached.dailyCredit) || 0,
            todayCredit: checkedToday ? Number(cached.todayCredit) || 0 : 0,
            totalCredits: Number(cached.totalCredits) || 0,
            availableCredits: Number.isFinite(cached.availableCredits) ? Math.round(Number(cached.availableCredits)) : null,
            balanceAtMs: Number(cached.balanceAtMs) || 0,
            cumulativeDays: Number(cached.cumulativeDays) || 0,
            streakDays: Number(cached.streakDays) || 0,
            bonusCredit: Number(cached.bonusCredit) || 0,
            milestones: Array.isArray(cached.milestones) ? cached.milestones.slice(0, 6) : [],
            checkedAtMs: Number(cached.checkedAtMs) || 0,
            lastClaimAtMs: Number(cached.lastClaimAtMs) || 0,
            lastClaimCredit: Number(cached.lastClaimCredit) || 0,
            lastError: typeof cached.lastError === "string" ? cached.lastError : "",
            authExpired: cached.authExpired === true,
          }
        : null,
    };
  }

  function scheduleInfo(atMs, accountCount) {
    const target = dailyTargetFor(atMs);
    const decided = decideScheduler(atMs, state.settings, state.lastRun, accountCount, target.atMs);
    let nextRunAtMs = decided.nextRunAtMs;
    let reason = decided.reason;
    if (lastDecision && lastDecision.action === "idle" && lastTickAtMs > 0 && atMs - lastTickAtMs < tickMs * 2) {
      nextRunAtMs = lastDecision.nextRunAtMs;
      reason = lastDecision.reason;
    }
    return {
      autoCheckin: state.settings.autoCheckin === true,
      checkinHour: state.settings.checkinHour,
      retryMinutes: state.settings.retryMinutes,
      randomTargetAtMs: target.atMs,
      running: running !== null || tickInFlight,
      schedulerStarted: timer !== null,
      lastTickAtMs,
      nextRunAtMs: nextRunAtMs ?? null,
      reason,
    };
  }

  function getState() {
    const atMs = now();
    const { vault, accounts } = accountsNow();
    const sanitized = accounts.map((account) => sanitizeAccount(account, atMs));
    const checkedIn = sanitized.filter((account) => account.cached?.todayCheckedIn).length;
    const failed = sanitized.filter((account) => !account.cached?.todayCheckedIn && (account.needsRelogin || account.cached?.lastError)).length;
    const todayCredits = sanitized.reduce(
      (sum, account) => sum + (account.cached?.todayCheckedIn ? Number(account.cached.todayCredit) || 0 : 0),
      0,
    );
    const totalCredits = sanitized.reduce((sum, account) => sum + (Number(account.cached?.totalCredits) || 0), 0);
    const availableCredits = sanitized.reduce(
      (sum, account) => sum + (Number.isFinite(account.cached?.availableCredits) ? Number(account.cached.availableCredits) : 0),
      0,
    );
    const availableCreditsKnown = sanitized.filter((account) => Number.isFinite(account.cached?.availableCredits)).length;
    return {
      plugin: { id: PLUGIN_ID, version: PLUGIN_VERSION },
      source: {
        kind: "dsh-connect-workbuddy",
        vaultDir,
        exists: vault.exists,
        accountCount: accounts.length,
        vaultAccountCount: vault.accounts.length,
        readErrors: vault.errors.length,
      },
      settings: { ...state.settings },
      scheduler: scheduleInfo(atMs, accounts.length),
      summary: {
        total: accounts.length,
        checkedIn,
        pending: Math.max(0, accounts.length - checkedIn - failed),
        failed,
        todayCredits: Math.round(todayCredits * 100) / 100,
        totalCredits: Math.round(totalCredits * 100) / 100,
        availableCredits: Math.round(availableCredits * 100) / 100,
        availableCreditsKnown,
        lastRunAtMs: state.lastRun?.atMs ?? 0,
        lastRunDay: state.lastRun?.day ?? "",
      },
      accounts: sanitized,
      lastRun: state.lastRun,
      history: state.history.slice(-12).reverse(),
      serverNowMs: atMs,
    };
  }

  function updateSettings(patch) {
    const result = normalizeSettings(patch, state.settings);
    if (!result.ok) throw new CheckinError("INVALID_ARGS", result.errors.join("；"));
    state.settings = result.value;
    dailyTargetFor(now(), true);
    lastDecision = null;
    saveState();
    return { ...state.settings };
  }

  async function runCheckin(input = {}) {
    const trigger = typeof input.trigger === "string" && input.trigger !== "" ? input.trigger : "manual";
    const accountId = typeof input.accountId === "string" && input.accountId !== "" ? input.accountId : undefined;
    if (running !== null) return { ok: false, busy: true, error: "已有签到任务正在运行，请稍候" };
    const work = (async () => {
      const lock = acquireRunLock(stateDir, now);
      if (!lock.acquired) return { ok: false, busy: true, error: "另一个 DeepSeek Harness 进程正在执行签到，请稍候" };
      try {
        const { accounts } = accountsNow();
        let targets = accounts;
        if (accountId !== undefined) {
          targets = accounts.filter((account) => account.id === accountId);
          if (targets.length === 0) {
            return { ok: false, code: "NOT_FOUND", error: "未找到该国际版账号，它可能已从 dsh-connect-workbuddy 移除" };
          }
        }
        const saltInfo = readDeviceSalt(dshHome, { create: true });
        const deps = {
          fetchImpl,
          salt: saltInfo.state === "ok" ? saltInfo.salt : "",
          settings: state.settings,
          now,
          wait,
          onRow: (row) => applyRowToCache(row),
          getCached: (id) => state.cache[id] ?? null,
        };
        const { rows, summary } = await runCheckinForAccounts(targets, deps);
        const atMs = now();
        const record = {
          day: localDayKey(atMs),
          atMs,
          trigger,
          scope: accountId ? "account" : "all",
          accountCount: targets.length,
          summary,
          rows: rows.map(rowOutcomeOf),
        };
        state.lastRun = record;
        state.history = [...state.history, record].slice(-HISTORY_LIMIT);
        lastDecision = null;
        saveState();
        logger.info?.(
          `${PLUGIN_ID}: check-in ${trigger} done — claimed ${summary.claimed}, already ${summary.already}, failed ${summary.failed}`,
        );
        return { ok: true, run: record };
      } catch (error) {
        logger.warn?.(`${PLUGIN_ID}: check-in run failed: ${redact(error?.message ?? error, 120)}`);
        return { ok: false, error: redact(error?.message ?? "签到失败，请稍后重试") };
      } finally {
        lock.release();
      }
    })();
    running = work;
    try {
      return await work;
    } finally {
      running = null;
    }
  }

  async function refreshStatuses(input = {}) {
    const accountId = typeof input.accountId === "string" && input.accountId !== "" ? input.accountId : undefined;
    if (running !== null) return { ok: false, busy: true, error: "已有签到或刷新任务正在运行，请稍候" };
    const work = (async () => {
      const lock = acquireRunLock(stateDir, now);
      if (!lock.acquired) return { ok: false, busy: true, error: "另一个 DeepSeek Harness 进程正在执行签到，请稍候" };
      try {
        const { accounts } = accountsNow();
        let targets = accounts;
        if (accountId !== undefined) {
          targets = accounts.filter((account) => account.id === accountId);
          if (targets.length === 0) return { ok: false, code: "NOT_FOUND", error: "未找到该国际版账号" };
        }
        const saltInfo = readDeviceSalt(dshHome, { create: true });
        const deps = {
          fetchImpl,
          salt: saltInfo.state === "ok" ? saltInfo.salt : "",
          settings: state.settings,
          now,
          wait,
          onRow: (row) => applyRowToCache(row),
          getCached: (id) => state.cache[id] ?? null,
        };
        const { rows, summary } = await refreshStatusesForAccounts(targets, deps);
        const atMs = now();
        const record = {
          atMs,
          trigger: "refresh",
          scope: accountId ? "account" : "all",
          accountCount: targets.length,
          summary,
          rows: rows.map(rowOutcomeOf),
        };
        saveState();
        return { ok: true, run: record };
      } catch (error) {
        return { ok: false, error: redact(error?.message ?? "刷新失败，请稍后重试") };
      } finally {
        lock.release();
      }
    })();
    running = work;
    try {
      return await work;
    } finally {
      running = null;
    }
  }

  async function tick() {
    if (tickInFlight) return lastDecision;
    tickInFlight = true;
    try {
      const atMs = now();
      lastTickAtMs = atMs;
      const { accounts } = accountsNow();
      const target = dailyTargetFor(atMs, true);
      const decision = decideScheduler(atMs, state.settings, state.lastRun, accounts.length, target.atMs);
      lastDecision = decision;
      if (decision.action !== "run") return decision;
      const trigger = decision.reason === "retry" ? "auto-retry" : "auto";
      const result = await runCheckin({ trigger });
      if (result.busy) lastDecision = { ...decision, action: "idle", reason: "busy", nextRunAtMs: atMs + tickMs };
      return lastDecision;
    } catch (error) {
      logger.warn?.(`${PLUGIN_ID}: scheduler tick failed: ${redact(error?.message ?? error, 120)}`);
      return lastDecision;
    } finally {
      tickInFlight = false;
    }
  }

  function startScheduler() {
    if (timer !== null) return;
    const first = setTimeout(() => {
      void tick();
    }, startupDelayMs);
    const interval = setInterval(() => {
      void tick();
    }, tickMs);
    first.unref?.();
    interval.unref?.();
    timer = { first, interval };
  }

  function stopScheduler() {
    if (timer === null) return;
    clearTimeout(timer.first);
    clearInterval(timer.interval);
    timer = null;
  }

  function doctor() {
    const atMs = now();
    const { vault, accounts } = accountsNow();
    let stateWritable = false;
    try {
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      accessSync(stateDir, fsConstants.W_OK);
      stateWritable = true;
    } catch {
      stateWritable = false;
    }
    const saltInfo = readDeviceSalt(dshHome, { create: false });
    return {
      ok: vault.exists && accounts.length > 0 && stateWritable,
      plugin: { id: PLUGIN_ID, version: PLUGIN_VERSION },
      dshHome,
      vaultDir,
      vaultExists: vault.exists,
      vaultAccountCount: vault.accounts.length,
      selectedAccountCount: accounts.length,
      vaultReadErrors: vault.errors,
      stateDir,
      statePath,
      stateFileExists: existsSync(statePath),
      stateWritable,
      deviceSalt: { state: saltInfo.state, path: saltInfo.path },
      settings: { ...state.settings },
      checkedAtMs: atMs,
    };
  }

  return {
    getState,
    updateSettings,
    runCheckin,
    refreshStatuses,
    tick,
    startScheduler,
    stopScheduler,
    doctor,
    accountsNow,
    getStatePath: () => statePath,
    getVaultDir: () => vaultDir,
    getStateDir: () => stateDir,
    _state: () => state,
  };
}
