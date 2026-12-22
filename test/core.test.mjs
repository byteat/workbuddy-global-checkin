import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CheckinError,
  DEFAULT_SETTINGS,
  ENTERPRISE_USAGE_PATH,
  USER_RESOURCE_PATH,
  baseUrlFor,
  claimDailyCheckin,
  createEngine,
  decideScheduler,
  deriveDeviceId,
  fetchAvailableCredits,
  fetchCheckinStatus,
  localDayKey,
  nativeHeaders,
  normalizeSettings,
  parseAvailableCredits,
  parseEnterpriseAvailableCredits,
  readDeviceSalt,
  readVaultAccounts,
  redact,
  runCheckinForAccounts,
  selectAccounts,
} from "../lib/core.js";
import { createTool } from "../lib/index.js";

const SALT = "a".repeat(64);

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeVaultAccount(vaultDir, spec) {
  mkdirSync(vaultDir, { recursive: true, mode: 0o700 });
  const nowSec = Math.floor(Date.now() / 1000);
  const doc = {
    version: 1,
    accountId: spec.id,
    refreshedAtMs: Date.now(),
    owner: spec.owner ?? "desktop",
    auth: {
      accessToken: spec.accessToken,
      refreshToken: spec.refreshToken ?? `refresh-${spec.id}`,
      expiresAt: spec.expiresAt ?? nowSec + 86400,
      refreshExpiresAt: spec.refreshExpiresAt ?? nowSec + 86400 * 30,
      lastRefreshTime: nowSec,
      domain: spec.domain ?? "www.workbuddy.ai",
    },
    account: {
      uid: spec.uid ?? `uid-${spec.id}`,
      nickname: spec.name ?? spec.id,
      uin: spec.uin ?? "450704396849",
    },
  };
  const file = path.join(vaultDir, `${spec.id}.json`);
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  return file;
}

function makeAccount(overrides = {}) {
  return {
    id: "acct_alpha",
    name: "Alpha",
    uid: "uid-alpha",
    domain: "www.workbuddy.ai",
    enterpriseId: "",
    accessToken: "TOKEN_ALPHA",
    expiresAtMs: Date.now() + 86400_000,
    owner: "desktop",
    vaultFile: "acct_alpha.json",
    ...overrides,
  };
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

function ok(data) {
  return jsonResponse(200, { code: 0, msg: "OK", data });
}

function resourceData(accounts) {
  return { Response: { Data: { Accounts: accounts } } };
}

function resourcePayload(accounts) {
  return ok(resourceData(accounts));
}

function creditPackage(overrides = {}) {
  return {
    PackageName: "Buddy AI Check-in Bonus Credits",
    SubProductCode: "sp_tcaca_codebuddyide_bonus_pack",
    CapacityUnit: "credits",
    CapacityType: 1,
    CapacitySize: 25,
    CapacityRemain: 0,
    CycleCapacitySize: 25,
    CycleCapacityRemain: 0,
    CycleEndTime: "2026-12-31 23:59:59",
    ExpiredTime: "",
    Status: 0,
    ...overrides,
  };
}

function makeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    const auth = String(init.headers.Authorization ?? "").replace(/^Bearer\s+/u, "");
    const call = { url, pathname: parsed.pathname, method: init.method, headers: init.headers, body: init.body, auth };
    calls.push(call);
    const route = routes[`${init.method} ${parsed.pathname}`] ?? routes[parsed.pathname];
    if (route === undefined) throw new Error(`unexpected request: ${init.method} ${url}`);
    const result = typeof route === "function" ? await route(call) : route;
    return result;
  };
  return { fetchImpl, calls };
}

function statusPayload(overrides = {}) {
  return {
    active: true,
    today_checked_in: false,
    daily_credit: 25,
    today_credit: 0,
    total_credits: 100,
    cumulative_days: 2,
    streak_days: 2,
    bonus_credit: 0,
    milestones: [{ days: 3, type: "cumulative", credit: 50, claimed: false }],
    ...overrides,
  };
}

test("nativeHeaders mirrors the desktop client billing request shape", () => {
  const account = makeAccount({ enterpriseId: "ent-1" });
  const headers = nativeHeaders(account, { salt: SALT });
  assert.equal(headers.Authorization, "Bearer TOKEN_ALPHA");
  assert.equal(headers["User-Agent"], "WorkBuddy/5.8.3");
  assert.equal(headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(headers["X-CodeBuddy-Request"], "1");
  assert.equal(headers["Accept-Language"], "en-US");
  assert.equal(headers.Origin, "https://www.workbuddy.ai");
  assert.equal(headers.Referer, "https://www.workbuddy.ai/");
  assert.equal(headers["X-Product"], "WorkBuddy");
  assert.equal(headers["X-IDE-Name"], "WorkBuddy");
  assert.equal(headers["X-IDE-Type"], "WorkBuddy");
  assert.equal(headers["X-IDE-Version"], "5.8.3");
  assert.equal(headers["X-Agent-Purpose"], "conversation");
  assert.equal(headers["X-User-Id"], "uid-alpha");
  assert.equal(headers["X-Domain"], "www.workbuddy.ai");
  assert.equal(headers["X-Enterprise-Id"], "ent-1");
  assert.equal(headers["X-Tenant-Id"], "ent-1");
  assert.match(headers["X-Machine-ID"], /^[0-9a-f]{36}$/);
  assert.match(headers["X-Session-ID"], /^[0-9a-f]{36}$/);
  assert.notEqual(headers["X-Machine-ID"], headers["X-Session-ID"]);
  assert.equal("X-Device-Token" in headers, false, "must not forge the SDK-only device token");
  assert.equal(JSON.stringify(headers).includes("refresh-"), false);

  const cb = nativeHeaders(makeAccount({ domain: "www.codebuddy.ai" }), { salt: SALT });
  assert.equal(cb.Origin, "https://www.codebuddy.ai");
  assert.equal(cb.Referer, "https://www.codebuddy.ai/");
  assert.equal(baseUrlFor("www.codebuddy.ai"), "https://www.codebuddy.ai");
  assert.equal(baseUrlFor("www.workbuddy.ai"), "https://www.workbuddy.ai");
  assert.equal(baseUrlFor("evil.workbuddy.ai.example.com"), "https://www.workbuddy.ai");
});

test("device ids are stable, per-account, and purpose-separated", () => {
  const first = deriveDeviceId("uid-1", "machine", SALT);
  assert.equal(first, deriveDeviceId("uid-1", "machine", SALT));
  assert.notEqual(first, deriveDeviceId("uid-2", "machine", SALT));
  assert.notEqual(first, deriveDeviceId("uid-1", "session", SALT));
  assert.equal(first.length, 36);
  const expected = createHash("sha256")
    .update(`dsh-connect-workbuddy/device/v1\0${SALT}\0machine\0uid-1`, "utf8")
    .digest("hex")
    .slice(0, 36);
  assert.equal(first, expected);
  assert.equal(deriveDeviceId("", "machine", SALT), "");
  assert.equal(deriveDeviceId("uid-1", "machine", ""), "");
});

test("readDeviceSalt reads the shared salt and creates a missing one safely", () => {
  const home = tempDir("wbgc-salt-");
  try {
    const first = readDeviceSalt(home, { create: true });
    assert.equal(first.state, "ok");
    assert.match(first.salt, /^[0-9a-f]{64}$/);
    const second = readDeviceSalt(home, { create: false });
    assert.equal(second.state, "ok");
    assert.equal(second.salt, first.salt);
    assert.equal(statSync(path.join(home, ".workbuddy-device.json")).mode & 0o777, 0o600);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("readVaultAccounts reads only international accounts and never exposes refresh tokens", () => {
  const vaultDir = tempDir("wbgc-vault-");
  try {
    makeVaultAccount(vaultDir, { id: "acct_alpha", name: "Alpha", accessToken: "TOKEN_A", uid: "uid-a" });
    makeVaultAccount(vaultDir, {
      id: "acct_cn",
      name: "CN",
      accessToken: "TOKEN_CN",
      domain: "www.codebuddy.cn",
    });
    writeFileSync(path.join(vaultDir, "broken.json"), "{not json", { mode: 0o600 });
    writeFileSync(path.join(vaultDir, ".dismissed.json"), JSON.stringify({ items: [] }), { mode: 0o600 });

    const vault = readVaultAccounts(vaultDir);
    assert.equal(vault.exists, true);
    assert.equal(vault.accounts.length, 1);
    const account = vault.accounts[0];
    assert.equal(account.id, "acct_alpha");
    assert.equal(account.name, "Alpha");
    assert.equal(account.uid, "uid-a");
    assert.equal(account.accessToken, "TOKEN_A");
    assert.equal("refreshToken" in account, false);
    assert.equal(JSON.stringify(account).includes("refresh-acct_alpha"), false);
    // The CN entry is skipped by region, broken.json is the one reported read error.
    assert.equal(vault.errors.length, 1);
    assert.equal(vault.errors[0].file, "broken.json");

    const missing = readVaultAccounts(path.join(vaultDir, "nope"));
    assert.equal(missing.exists, false);
    assert.deepEqual(missing.accounts, []);
  } finally {
    rmSync(vaultDir, { recursive: true, force: true });
  }
});

test("fetchCheckinStatus parses the billing payload and sends native headers", async () => {
  const { fetchImpl, calls } = makeFetch({
    "POST /v2/billing/meter/checkin-activity-status": ok(
      statusPayload({ total_credits: 125, cumulative_days: 3, streak_days: 3, today_credit: 75, today_checked_in: true }),
    ),
  });
  const status = await fetchCheckinStatus(makeAccount(), { fetchImpl, salt: SALT });
  assert.equal(status.active, true);
  assert.equal(status.todayCheckedIn, true);
  assert.equal(status.todayCredit, 75);
  assert.equal(status.totalCredits, 125);
  assert.equal(status.cumulativeDays, 3);
  assert.equal(status.streakDays, 3);
  assert.equal(status.milestones.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.workbuddy.ai/v2/billing/meter/checkin-activity-status");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body, "{}");
  assert.equal(calls[0].headers["X-Product"], "WorkBuddy");
  assert.equal(calls[0].headers["X-Machine-ID"].length, 36);
});

test("billing errors are classified without leaking credentials", async () => {
  const cases = [
    [jsonResponse(401, { code: 401, msg: "unauthorized" }), "AUTH"],
    [jsonResponse(200, { code: 1001, msg: "token expired for Bearer SECRET_TOKEN_VALUE" }), "AUTH"],
    [jsonResponse(500, { code: 500, msg: "internal error" }), "UPSTREAM"],
    [jsonResponse(502, "<html>bad gateway</html>"), "UPSTREAM"],
  ];
  for (const [response, expectedCode] of cases) {
    const fetchImpl = async () => response;
    await assert.rejects(
      () => fetchCheckinStatus(makeAccount(), { fetchImpl, salt: SALT }),
      (error) => {
        assert.ok(error instanceof CheckinError);
        assert.equal(error.code, expectedCode);
        assert.equal(error.message.includes("SECRET_TOKEN_VALUE"), false);
        return true;
      },
    );
  }
  const network = async () => {
    throw new TypeError("fetch failed Bearer LEAK_ME");
  };
  await assert.rejects(
    () => fetchCheckinStatus(makeAccount(), { fetchImpl: network, salt: SALT }),
    (error) => error.code === "NETWORK" && !error.message.includes("LEAK_ME"),
  );
});

test("claimDailyCheckin parses credit and streak fields", async () => {
  const { fetchImpl, calls } = makeFetch({
    "POST /v2/billing/meter/daily-checkin": ok({ credit: 25, streak_days: 4, is_streak_day: true }),
  });
  const claim = await claimDailyCheckin(makeAccount(), { fetchImpl, salt: SALT });
  assert.deepEqual(claim, { credit: 25, streakDays: 4, isStreakDay: true, todayCredit: 0, totalCredits: 0 });
  assert.equal(calls[0].url, "https://www.workbuddy.ai/v2/billing/meter/daily-checkin");
});

test("available credits use get-user-resource package accounting, not check-in totals", async () => {
  const nowMs = Date.parse("2026-12-22T10:00:00+08:00");
  // Real payloads observed on 2026-12-22: ae pm = 4 (Bonus Pack) + 75 (check-in) = 79; bytehb = 75; total 154.
  const ae = parseAvailableCredits(
    resourceData([
      creditPackage({
        PackageName: "Bonus Pack",
        CapacityUnit: "credit",
        CapacitySize: 250,
        CapacityRemain: 4,
        CycleCapacitySize: 250,
        CycleCapacityRemain: 4,
        CycleEndTime: "2027-01-03 13:08:42",
      }),
      creditPackage({
        PackageName: "Free Plan Subscription",
        SubProductCode: "sp_tcaca_codebuddy_ide",
        CapacityType: 4,
        CapacitySize: 100,
        CapacityRemain: 100,
        CycleCapacitySize: 100,
        CycleCapacityRemain: 0,
        CycleEndTime: "2026-12-31 23:59:59",
      }),
      creditPackage({ CapacitySize: 25, CapacityRemain: 0, CycleCapacityRemain: 0, ExpiredTime: "2026-12-20 15:50:55", Status: 3 }),
      creditPackage({ CapacitySize: 75, CapacityRemain: 75, CycleCapacitySize: 75, CycleCapacityRemain: 75 }),
    ]),
    nowMs,
  );
  assert.equal(ae.available, 79);
  const bytehb = parseAvailableCredits(
    resourceData([
      creditPackage({
        PackageName: "Bonus Pack",
        CapacityUnit: "credit",
        CapacitySize: 250,
        CapacityRemain: 0,
        CycleCapacityRemain: 0,
        ExpiredTime: "2026-12-20 20:21:51",
        Status: 3,
      }),
      creditPackage({
        PackageName: "Free Plan Subscription",
        SubProductCode: "sp_tcaca_codebuddy_ide",
        CapacityType: 4,
        CapacitySize: 100,
        CapacityRemain: 100,
        CycleCapacitySize: 100,
        CycleCapacityRemain: 0,
        CycleEndTime: "2026-12-31 23:59:59",
      }),
      creditPackage({ CapacitySize: 75, CapacityRemain: 75, CycleCapacitySize: 75, CycleCapacityRemain: 75 }),
    ]),
    nowMs,
  );
  assert.equal(bytehb.available, 75);
  assert.equal(ae.available + bytehb.available, 154);

  // Non-credit units (e.g. resource points) and expired one-off packages are ignored.
  const mixed = parseAvailableCredits(
    resourceData([
      creditPackage({ CapacityUnit: "tokens", CapacityRemain: 999, CycleCapacityRemain: 999 }),
      creditPackage({ CapacityUnit: "", SubProductCode: "sp_resource_points", CapacityRemain: 500, CycleCapacityRemain: 500 }),
      creditPackage({ CapacityRemain: 30, CycleCapacityRemain: 30, ExpiredTime: "2026-12-01 00:00:00" }),
      creditPackage({ CapacityRemain: 12.5, CycleCapacityRemain: 12.5 }),
    ]),
    nowMs,
  );
  assert.equal(mixed.available, 12.5);

  // Enterprise accounts: credit is what was spent; remaining = limitNum - credit.
  assert.equal(parseEnterpriseAvailableCredits({ credit: 1234, limitNum: 5000 }), 3766);
  assert.equal(parseEnterpriseAvailableCredits({ credit: 6000, limitNum: 5000 }), 0);
  assert.equal(parseEnterpriseAvailableCredits({}), null);

  const { fetchImpl, calls } = makeFetch({
    [`POST ${USER_RESOURCE_PATH}`]: resourcePayload([creditPackage({ CapacityRemain: 40, CycleCapacityRemain: 40 })]),
  });
  const balance = await fetchAvailableCredits(makeAccount(), { fetchImpl, salt: SALT, now: () => nowMs });
  assert.equal(balance.available, 40);
  assert.equal(calls[0].url, `https://www.workbuddy.ai${USER_RESOURCE_PATH}`);
  const body = JSON.parse(calls[0].body);
  assert.equal(body.ProductCode, "p_tcaca");
  assert.equal(body.PageNumber, 1);
  assert.equal(body.PageSize, 100);
  assert.deepEqual(body.Status, [0, 3]);
  assert.match(body.PackageEndTimeRangeBegin, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(calls[0].headers["X-CodeBuddy-Request"], "1");

  // Enterprise fallback when the personal resource list comes back empty.
  const enterpriseAccount = makeAccount({ enterpriseId: "ent-1" });
  const ent = makeFetch({
    [`POST ${USER_RESOURCE_PATH}`]: resourcePayload([]),
    [`POST ${ENTERPRISE_USAGE_PATH}`]: ok({ credit: 100, limitNum: 500 }),
  });
  const entBalance = await fetchAvailableCredits(enterpriseAccount, { fetchImpl: ent.fetchImpl, salt: SALT, now: () => nowMs });
  assert.equal(entBalance.available, 400);
  assert.equal(entBalance.source, "enterprise");
});

test("a failing balance lookup never fails a check-in", async () => {
  const { fetchImpl } = makeFetch({
    "POST /v2/billing/meter/checkin-activity-status": ok(statusPayload({ today_checked_in: true, today_credit: 25, total_credits: 125 })),
    [`POST ${USER_RESOURCE_PATH}`]: jsonResponse(500, { code: 500, msg: "balance service down" }),
  });
  const result = await runCheckinForAccounts([makeAccount()], { fetchImpl, salt: SALT, now: () => Date.now(), wait: async () => {} });
  assert.equal(result.rows[0].status, "already");
  assert.equal("availableCredits" in result.rows[0], false);
  assert.equal(result.summary.availableCreditsKnown, 0);
  assert.equal(result.summary.failed, 0);
});

test("accounts already checked in today skip check-in status reads and only refresh the balance", async () => {
  const home = tempDir("wbgc-skip-");
  try {
    const vaultDir = path.join(home, "workbuddy-vault", "global");
    const nowSec = Math.floor(Date.now() / 1000);
    makeVaultAccount(vaultDir, {
      id: "acct_alpha",
      name: "Alpha",
      accessToken: "TOKEN_ALPHA",
      uid: "uid-a",
      expiresAt: nowSec + 86400 * 30,
    });
    let checkedToday = false;
    let balance = 50;
    const { fetchImpl, calls } = makeFetch({
      "POST /v2/billing/meter/checkin-activity-status": () =>
        ok(statusPayload({ today_checked_in: checkedToday, today_credit: checkedToday ? 25 : 0, total_credits: checkedToday ? 125 : 100 })),
      "POST /v2/billing/meter/daily-checkin": () => {
        checkedToday = true;
        return ok({ credit: 25, streak_days: 3, is_streak_day: true });
      },
      [`POST ${USER_RESOURCE_PATH}`]: () => resourcePayload([creditPackage({ CapacityRemain: balance, CycleCapacityRemain: balance })]),
    });
    let nowMs = new Date(2026, 11, 22, 9, 0, 0).getTime();
    const engine = createEngine({
      dshHome: home,
      fetchImpl,
      wait: async () => {},
      now: () => nowMs,
      logger: { info() {}, warn() {}, error() {} },
    });

    const first = await engine.runCheckin({ trigger: "test" });
    assert.equal(first.ok, true);
    assert.equal(first.run.rows[0].status, "claimed");
    assert.ok(calls.some((call) => call.pathname.endsWith("checkin-activity-status")));
    assert.ok(calls.some((call) => call.pathname.endsWith("daily-checkin")));
    assert.equal(engine.getState().summary.checkedIn, 1);
    assert.equal(engine.getState().summary.availableCredits, 50);

    // Second pass the same day: no status read, no claim, balance only, checked-in result kept.
    calls.length = 0;
    balance = 60;
    nowMs += 3600_000;
    const second = await engine.runCheckin({ trigger: "test" });
    assert.equal(second.ok, true);
    assert.equal(second.run.rows[0].status, "already");
    assert.equal(second.run.rows[0].todayCredit, 25);
    assert.equal(second.run.rows[0].availableCredits, 60);
    assert.equal(second.run.summary.already, 1);
    assert.equal(second.run.summary.todayCredits, 25);
    assert.deepEqual(
      calls.map((call) => call.pathname),
      [USER_RESOURCE_PATH],
      "only the balance endpoint may be called for an account already checked in today",
    );
    const viewAfterSecond = engine.getState();
    assert.equal(viewAfterSecond.summary.checkedIn, 1);
    assert.equal(viewAfterSecond.summary.availableCredits, 60);
    assert.equal(viewAfterSecond.accounts[0].cached.todayCheckedIn, true);
    assert.equal(viewAfterSecond.accounts[0].cached.todayCredit, 25);

    // Manual refresh the same day: still no status read, only balance, badge stays checked.
    calls.length = 0;
    balance = 65;
    nowMs += 3600_000;
    const refreshed = await engine.refreshStatuses({});
    assert.equal(refreshed.ok, true);
    assert.deepEqual(calls.map((call) => call.pathname), [USER_RESOURCE_PATH]);
    const viewAfterRefresh = engine.getState();
    assert.equal(viewAfterRefresh.summary.checkedIn, 1);
    assert.equal(viewAfterRefresh.summary.availableCredits, 65);
    assert.equal(viewAfterRefresh.accounts[0].status, "checked");
    assert.equal(viewAfterRefresh.accounts[0].cached.todayCredit, 25);

    // After midnight the cached "checked today" no longer counts and status is read again.
    nowMs = new Date(2026, 11, 23, 0, 30, 0).getTime();
    const overnight = engine.getState();
    assert.equal(overnight.summary.checkedIn, 0);
    assert.equal(overnight.accounts[0].status, "pending");
    assert.equal(overnight.accounts[0].cached.todayCheckedIn, false);
    assert.equal(overnight.accounts[0].cached.todayCredit, 0);
    checkedToday = false;
    calls.length = 0;
    await engine.refreshStatuses({});
    assert.ok(calls.some((call) => call.pathname.endsWith("checkin-activity-status")), "new day must read check-in status again");
    assert.equal(engine.getState().summary.checkedIn, 0);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("runCheckinForAccounts claims unchecked accounts, skips checked ones, and isolates failures", async () => {
  const nowMs = Date.now();
  const accounts = [
    makeAccount({ id: "acct_a", name: "A", accessToken: "TOKEN_A" }),
    makeAccount({ id: "acct_b", name: "B", accessToken: "TOKEN_B" }),
    makeAccount({ id: "acct_c", name: "C", accessToken: "TOKEN_C" }),
    makeAccount({ id: "acct_d", name: "D", accessToken: "TOKEN_D", expiresAtMs: nowMs - 1000 }),
  ];
  const { fetchImpl, calls } = makeFetch({
    "POST /v2/billing/meter/checkin-activity-status": (call) => {
      if (call.auth === "TOKEN_A") {
        const claimed = calls.filter((c) => c.auth === "TOKEN_A" && c.pathname.endsWith("daily-checkin")).length > 0;
        return ok(
          claimed
            ? statusPayload({ today_checked_in: true, today_credit: 25, total_credits: 125, cumulative_days: 3, streak_days: 3 })
            : statusPayload({ total_credits: 100 }),
        );
      }
      if (call.auth === "TOKEN_B") {
        return ok(statusPayload({ today_checked_in: true, today_credit: 75, total_credits: 200, cumulative_days: 3, streak_days: 3 }));
      }
      if (call.auth === "TOKEN_C") return jsonResponse(401, { code: 401, msg: "unauthorized" });
      throw new Error("expired account must not reach the network");
    },
    "POST /v2/billing/meter/daily-checkin": (call) => {
      assert.equal(call.auth, "TOKEN_A");
      return ok({ credit: 25, streak_days: 3, is_streak_day: true });
    },
    [`POST ${USER_RESOURCE_PATH}`]: (call) => {
      if (call.auth === "TOKEN_A") return resourcePayload([creditPackage({ CapacityRemain: 50, CycleCapacityRemain: 50 })]);
      if (call.auth === "TOKEN_B") return resourcePayload([creditPackage({ CapacityRemain: 20, CycleCapacityRemain: 20 })]);
      throw new Error("unexpected balance request");
    },
  });
  const waits = [];
  const result = await runCheckinForAccounts(accounts, {
    fetchImpl,
    salt: SALT,
    settings: { minSpacingMs: 600 },
    now: () => nowMs,
    wait: async (ms) => {
      waits.push(ms);
    },
  });
  assert.deepEqual(
    result.rows.map((row) => row.status),
    ["claimed", "already", "failed", "failed"],
  );
  assert.equal(result.rows[0].credit, 25);
  assert.equal(result.rows[0].todayCredit, 25);
  assert.equal(result.rows[0].totalCredits, 125);
  assert.equal(result.rows[1].todayCredit, 75);
  assert.equal(result.rows[2].code, "AUTH");
  assert.equal(result.rows[3].code, "AUTH");
  assert.equal(result.summary.claimed, 1);
  assert.equal(result.summary.already, 1);
  assert.equal(result.summary.failed, 2);
  assert.equal(result.summary.creditsGained, 25);
  assert.equal(result.summary.todayCredits, 100);
  assert.equal(result.rows[0].availableCredits, 50);
  assert.equal(result.rows[1].availableCredits, 20);
  assert.equal(result.summary.availableCredits, 70);
  assert.equal(result.summary.availableCreditsKnown, 2);
  // A -> B and B -> C are spaced; D is skipped locally before any spacing/network.
  assert.equal(waits.length, 2);
  assert.ok(waits.every((ms) => ms >= 600 && ms < 800));
  const claimCalls = calls.filter((call) => call.pathname.endsWith("daily-checkin"));
  assert.equal(claimCalls.length, 1);
  assert.equal(calls.some((call) => call.auth === "TOKEN_D"), false);
  // Only status + claim endpoints are ever touched: no logout/switch calls.
  assert.ok(calls.every((call) => call.pathname.startsWith("/v2/billing/meter/")));
});

test("scheduler runs once per day after the configured hour and retries failures", () => {
  const at = (hour, minute) => new Date(2026, 11, 22, hour, minute, 0, 0).getTime();
  const day = localDayKey(at(12, 0));
  const settings = { ...DEFAULT_SETTINGS, autoCheckin: true, checkinHour: 8, retryMinutes: 30 };

  const before = decideScheduler(at(7, 59), settings, null, 2);
  assert.equal(before.action, "idle");
  assert.equal(before.reason, "before-window");
  assert.equal(before.nextRunAtMs, at(8, 0));

  const due = decideScheduler(at(8, 0), settings, null, 2);
  assert.equal(due.action, "run");
  assert.equal(due.reason, "scheduled");

  const clean = { day, atMs: at(8, 0), accountCount: 2, summary: { failed: 0 } };
  const done = decideScheduler(at(9, 0), settings, clean, 2);
  assert.equal(done.action, "idle");
  assert.equal(done.reason, "done-today");
  assert.equal(done.nextRunAtMs, new Date(2026, 11, 23, 8, 0, 0, 0).getTime());

  const failed = { day, atMs: at(8, 0), accountCount: 2, summary: { failed: 1 } };
  const waiting = decideScheduler(at(8, 10), settings, failed, 2);
  assert.equal(waiting.action, "idle");
  assert.equal(waiting.reason, "retry-wait");
  assert.equal(waiting.nextRunAtMs, at(8, 30));
  const retry = decideScheduler(at(8, 31), settings, failed, 2);
  assert.equal(retry.action, "run");
  assert.equal(retry.reason, "retry");

  const changed = decideScheduler(at(8, 5), settings, clean, 3);
  assert.equal(changed.action, "run");
  assert.equal(changed.reason, "accounts-changed");

  assert.equal(decideScheduler(at(9, 0), { ...settings, autoCheckin: false }, null, 2).reason, "auto-off");
  assert.equal(decideScheduler(at(9, 0), settings, null, 0).reason, "no-accounts");
  assert.equal(decideScheduler(at(23, 0), settings, null, 2).action, "run", "late launch catches up the same day");
});

test("settings validation and account selection", () => {
  const good = normalizeSettings({ autoCheckin: false, checkinHour: 0, retryMinutes: 720, includeAccountIds: ["acct_alpha"] });
  assert.equal(good.ok, true);
  assert.equal(good.value.autoCheckin, false);
  assert.equal(good.value.checkinHour, 0);
  assert.deepEqual(good.value.includeAccountIds, ["acct_alpha"]);

  for (const bad of [
    { checkinHour: 24 },
    { checkinHour: 8.5 },
    { retryMinutes: 1 },
    { minSpacingMs: 10 },
    { unknownKey: true },
    { includeAccountIds: "acct_alpha" },
    { autoCheckin: "yes" },
  ]) {
    const result = normalizeSettings(bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.ok(result.errors.length > 0);
  }

  const vault = {
    accounts: [makeAccount({ id: "acct_alpha" }), makeAccount({ id: "acct_beta" }), makeAccount({ id: "acct_gamma" })],
  };
  assert.equal(selectAccounts(vault, { includeAccountIds: [], excludeAccountIds: [] }).length, 3);
  assert.deepEqual(
    selectAccounts(vault, { includeAccountIds: ["acct_alpha", "acct_beta"], excludeAccountIds: ["acct_beta"] }).map((a) => a.id),
    ["acct_alpha"],
  );
  assert.deepEqual(
    selectAccounts(vault, { includeAccountIds: [], excludeAccountIds: ["acct_gamma"] }).map((a) => a.id),
    ["acct_alpha", "acct_beta"],
  );
});

test("engine persists secret-free state, leaves the vault untouched, and sanitizes its view", async () => {
  const home = tempDir("wbgc-home-");
  try {
    const vaultDir = path.join(home, "workbuddy-vault", "global");
    const fileA = makeVaultAccount(vaultDir, { id: "acct_alpha", name: "Alpha", accessToken: "TOKEN_ALPHA_SECRET", uid: "uid-a" });
    const fileB = makeVaultAccount(vaultDir, { id: "acct_beta", name: "Beta", accessToken: "TOKEN_BETA_SECRET", uid: "uid-b" });
    const beforeA = readFileSync(fileA, "utf8");
    const beforeB = readFileSync(fileB, "utf8");

    const { fetchImpl, calls } = makeFetch({
      "POST /v2/billing/meter/checkin-activity-status": (call) => {
        if (call.auth === "TOKEN_ALPHA_SECRET") {
          const claimed = calls.some((c) => c.auth === "TOKEN_ALPHA_SECRET" && c.pathname.endsWith("daily-checkin"));
          return ok(
            claimed
              ? statusPayload({ today_checked_in: true, today_credit: 25, total_credits: 125, cumulative_days: 3, streak_days: 3 })
              : statusPayload({ total_credits: 100 }),
          );
        }
        return ok(statusPayload({ today_checked_in: true, today_credit: 75, total_credits: 200, cumulative_days: 3, streak_days: 3 }));
      },
      "POST /v2/billing/meter/daily-checkin": ok({ credit: 25, streak_days: 3, is_streak_day: true }),
      [`POST ${USER_RESOURCE_PATH}`]: (call) =>
        call.auth === "TOKEN_ALPHA_SECRET"
          ? resourcePayload([creditPackage({ CapacityRemain: 79, CycleCapacityRemain: 79 })])
          : resourcePayload([creditPackage({ CapacityRemain: 75, CycleCapacityRemain: 75 })]),
    });

    const engine = createEngine({ dshHome: home, fetchImpl, wait: async () => {}, logger: { info() {}, warn() {}, error() {} } });
    const result = await engine.runCheckin({ trigger: "test" });
    assert.equal(result.ok, true);
    assert.equal(result.run.summary.claimed, 1);
    assert.equal(result.run.summary.already, 1);
    assert.equal(result.run.summary.failed, 0);
    assert.equal(result.run.summary.creditsGained, 25);

    const statePath = path.join(home, "workbuddy-global-checkin", "state.json");
    assert.equal(existsSync(statePath), true);
    assert.equal(statSync(statePath).mode & 0o777, 0o600);
    const rawState = readFileSync(statePath, "utf8");
    assert.equal(rawState.includes("TOKEN_ALPHA_SECRET"), false);
    assert.equal(rawState.includes("TOKEN_BETA_SECRET"), false);
    assert.equal(rawState.includes("refresh-acct_"), false);

    const view = engine.getState();
    const viewJson = JSON.stringify(view);
    assert.equal(viewJson.includes("TOKEN_ALPHA_SECRET"), false);
    assert.equal(viewJson.includes("TOKEN_BETA_SECRET"), false);
    assert.equal(viewJson.includes("uid-a"), false);
    assert.equal(viewJson.includes("refresh-acct_"), false);
    assert.equal(view.summary.total, 2);
    assert.equal(view.summary.checkedIn, 2);
    assert.equal(view.summary.pending, 0);
    assert.equal(view.summary.todayCredits, 100);
    assert.equal(view.summary.totalCredits, 325);
    assert.equal(view.summary.availableCredits, 154);
    assert.equal(view.summary.availableCreditsKnown, 2);
    assert.equal(view.accounts.find((account) => account.id === "acct_alpha").cached.availableCredits, 79);
    assert.equal(view.accounts.find((account) => account.id === "acct_beta").cached.availableCredits, 75);
    assert.equal(result.run.summary.availableCredits, 154);
    assert.equal(view.accounts.every((account) => account.status === "checked"), true);
    assert.equal(view.accounts.some((account) => "accessToken" in account), false);
    assert.equal(view.source.kind, "dsh-connect-workbuddy");

    assert.equal(readFileSync(fileA, "utf8"), beforeA, "vault credential file must never be modified");
    assert.equal(readFileSync(fileB, "utf8"), beforeB, "vault credential file must never be modified");
    assert.deepEqual(readdirSync(vaultDir).sort(), ["acct_alpha.json", "acct_beta.json"]);

    // A fresh engine (simulating a restart) restores cache, history and settings from disk.
    const engine2 = createEngine({ dshHome: home, fetchImpl: () => { throw new Error("no network on restart"); } });
    const restored = engine2.getState();
    assert.equal(restored.summary.checkedIn, 2);
    assert.equal(restored.history.length, 1);
    assert.equal(restored.settings.autoCheckin, true);
    engine2.updateSettings({ checkinHour: 9, autoCheckin: false });
    const engine3 = createEngine({ dshHome: home, fetchImpl });
    assert.equal(engine3.getState().settings.checkinHour, 9);
    assert.equal(engine3.getState().settings.autoCheckin, false);
    assert.throws(() => engine3.updateSettings({ checkinHour: 99 }), (error) => error instanceof CheckinError && error.code === "INVALID_ARGS");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("concurrent runs are rejected both in-process and across engines sharing a state directory", async () => {
  const home = tempDir("wbgc-busy-");
  try {
    const vaultDir = path.join(home, "workbuddy-vault", "global");
    makeVaultAccount(vaultDir, { id: "acct_alpha", name: "Alpha", accessToken: "TOKEN_ALPHA" });
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const fetchImpl = async () => {
      await gate;
      return ok(statusPayload({ today_checked_in: true, today_credit: 25, total_credits: 125 }));
    };
    const engine = createEngine({ dshHome: home, fetchImpl, wait: async () => {} });
    const other = createEngine({ dshHome: home, fetchImpl, wait: async () => {} });

    const first = engine.runCheckin({ trigger: "first" });
    const sameEngine = await engine.runCheckin({ trigger: "second" });
    assert.equal(sameEngine.busy, true);
    const otherEngine = await other.runCheckin({ trigger: "third" });
    assert.equal(otherEngine.busy, true, "run.lock must keep two engines/processes from overlapping");
    release();
    const finished = await first;
    assert.equal(finished.ok, true);
    assert.equal(existsSync(path.join(home, "workbuddy-global-checkin", "run.lock")), false, "lock released after run");
    const again = await other.runCheckin({ trigger: "after" });
    assert.equal(again.ok, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("redact removes JWTs, bearer tokens and token query values", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature";
  const text = redact(`failed ${jwt} Authorization: Bearer abc.def-123 access_token=secret123&x=1`);
  assert.equal(text.includes(jwt), false);
  assert.equal(text.includes("abc.def-123"), false);
  assert.equal(text.includes("secret123"), false);
  assert.ok(text.length <= 300);
});

test("agent tool exposes status and check-in with safe render output", async () => {
  const calls = [];
  const fakeState = {
    summary: { total: 2, checkedIn: 1, pending: 1, failed: 0, totalCredits: 325, availableCredits: 154, availableCreditsKnown: 2 },
    accounts: [
      {
        id: "acct_a",
        name: "Alpha",
        status: "checked",
        needsRelogin: false,
        cached: { todayCheckedIn: true, todayCredit: 75, totalCredits: 125, availableCredits: 79, streakDays: 3, cumulativeDays: 3, lastClaimCredit: 25, lastError: "" },
      },
      {
        id: "acct_b",
        name: "Beta",
        status: "pending",
        needsRelogin: false,
        cached: { todayCheckedIn: false, todayCredit: 0, totalCredits: 200, availableCredits: 75, streakDays: 0, cumulativeDays: 0, lastClaimCredit: 0, lastError: "" },
      },
    ],
  };
  const engine = {
    refreshStatuses: async (input) => {
      calls.push(["refresh", input]);
      return { ok: true };
    },
    runCheckin: async (input) => {
      calls.push(["checkin", input]);
      return {
        ok: true,
        run: {
          scope: input.accountId ? "account" : "all",
          summary: { claimed: 1, already: 1, failed: 0, skipped: 0, creditsGained: 25 },
          rows: [
            { accountId: "acct_b", accountName: "Beta", status: "claimed", credit: 25, todayCredit: 25, totalCredits: 225, streakDays: 1, cumulativeDays: 1 },
            { accountId: "acct_a", accountName: "Alpha", status: "already", credit: 0, todayCredit: 75, totalCredits: 125, streakDays: 3, cumulativeDays: 3 },
          ],
        },
      };
    },
    getState: () => fakeState,
  };
  const tool = createTool(engine, { info() {} });
  assert.equal(tool.name, "workbuddy_global_checkin");
  assert.equal(tool.parameters.properties.action.enum.includes("checkin"), true);

  const status = await tool.execute({ action: "status" }, {});
  assert.equal(status.action, "status");
  assert.equal(status.checkedIn, 1);
  assert.equal(status.pending, 1);
  assert.equal(status.accounts.length, 2);
  assert.equal(status.accounts[0].todayCheckedIn, true);
  assert.equal(status.accounts[0].availableCredits, 79);
  assert.ok(status.message.includes("可用积分合计 154"));
  assert.equal(JSON.stringify(status).includes("TOKEN_"), false);
  assert.deepEqual(calls[0], ["refresh", { accountId: undefined }]);

  const checked = await tool.execute({ action: "checkin" }, {});
  assert.equal(checked.action, "checkin");
  assert.equal(checked.claimed, 1);
  assert.equal(checked.creditsGained, 25);
  assert.equal(checked.accounts[0].status, "claimed");
  assert.deepEqual(calls[1], ["checkin", { accountId: undefined, trigger: "tool" }]);
  const rendered = tool.output.render({}, checked);
  assert.equal(rendered[0].type, "text");
  assert.ok(rendered[0].text.includes("Beta"));
  assert.ok(rendered[0].text.includes("+25"));

  await assert.rejects(() => tool.execute({ action: "logout" }, {}), /action/);
  await assert.rejects(() => tool.execute({ action: "status", accountId: 123 }, {}), /accountId/);
});
