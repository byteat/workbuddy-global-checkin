#!/usr/bin/env node
/**
 * Headless CLI for workbuddy-global-checkin.
 *
 *   workbuddy-global-checkin status [--json]
 *   workbuddy-global-checkin checkin [--json]
 *   workbuddy-global-checkin doctor [--json]
 *
 * Useful for cron, ssh sessions and debugging without the DSH UI. It reads the
 * same dsh-connect-workbuddy vault and writes only this plugin's own state.
 */

import { createEngine, PLUGIN_ID, PLUGIN_VERSION } from "./core.js";

function printHelp() {
  console.log(`workbuddy-global-checkin v${PLUGIN_VERSION}

Usage:
  workbuddy-global-checkin status [--json]   Refresh and print today's check-in status (read-only)
  workbuddy-global-checkin checkin [--json]  Check in every international account now
  workbuddy-global-checkin doctor [--json]   Show vault/state/device diagnostics (no secrets)

Environment:
  DSH_HOME                         default: ~/.dsh
  WORKBUDDY_GLOBAL_VAULT_DIR       override the dsh-connect-workbuddy global vault directory
  WORKBUDDY_GLOBAL_CHECKIN_DIR     override this plugin's state directory
`);
}

function availableSuffix(value) {
  return typeof value === "number" && Number.isFinite(value) ? `，可用 ${value}` : "";
}

function labelFor(account) {
  const cached = account.cached;
  if (!cached) return "未检查";
  if (cached.todayCheckedIn) return `今日已签（今日 +${cached.todayCredit}${availableSuffix(cached.availableCredits)}）`;
  if (cached.lastError) return `异常：${cached.lastError}`;
  return `今日待签${availableSuffix(cached.availableCredits)}`;
}

function printState(state) {
  console.log(`WorkBuddy 国际版签到 · ${PLUGIN_ID} v${PLUGIN_VERSION}`);
  console.log(`账号来源：${state.source.vaultDir}（${state.source.accountCount} 个国际版账号）`);
  const credits =
    state.summary.availableCreditsKnown > 0
      ? `${state.summary.availableCredits}${state.summary.availableCreditsKnown < state.summary.total ? `（已读取 ${state.summary.availableCreditsKnown}/${state.summary.total} 个账号）` : ""}`
      : "未知";
  console.log(
    `汇总：今日已签 ${state.summary.checkedIn}/${state.summary.total}，待签 ${state.summary.pending}，异常 ${state.summary.failed}；` +
      `今日签到积分 +${state.summary.todayCredits}，可用积分合计 ${credits}`,
  );
  for (const account of state.accounts) console.log(`- ${account.name}：${labelFor(account)}`);
  if (state.accounts.length === 0) {
    console.log("  未找到国际版账号。请先在 dsh-connect-workbuddy 插件中登录 WorkBuddy 国际版账号。");
  }
}

function printRun(run) {
  const s = run.summary;
  console.log(`本次签到：新签 ${s.claimed}（+${s.creditsGained} 积分），已签 ${s.already}，失败 ${s.failed}，跳过 ${s.skipped}`);
  for (const row of run.rows) {
    if (row.status === "claimed") console.log(`- ${row.accountName}：新签成功 +${row.credit}（今日共 +${row.todayCredit}${availableSuffix(row.availableCredits)}）`);
    else if (row.status === "already") console.log(`- ${row.accountName}：今日已签（今日 +${row.todayCredit}${availableSuffix(row.availableCredits)}）`);
    else if (row.status === "skipped") console.log(`- ${row.accountName}：已跳过（${row.message ?? "活动未开启"}）`);
    else console.log(`- ${row.accountName}：失败（${row.message ?? "未知错误"}）`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] ?? "help";
  const asJson = args.includes("--json");
  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return 0;
  }
  const engine = createEngine({ logger: { info() {}, warn() {}, error() {} } });

  if (command === "doctor") {
    const report = engine.doctor();
    if (asJson) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`ok: ${report.ok}`);
      console.log(`vault: ${report.vaultDir} (exists=${report.vaultExists}, global=${report.vaultAccountCount}, selected=${report.selectedAccountCount})`);
      console.log(`state: ${report.stateDir} (writable=${report.stateWritable})`);
      console.log(`device salt: ${report.deviceSalt.state} (${report.deviceSalt.path})`);
      if (report.vaultReadErrors.length > 0) console.log(`vault read errors: ${JSON.stringify(report.vaultReadErrors)}`);
    }
    return report.ok ? 0 : 1;
  }

  if (command === "status") {
    const result = await engine.refreshStatuses({});
    if (!result.ok) {
      if (asJson) console.log(JSON.stringify(result, null, 2));
      else console.error(`刷新失败：${result.error}`);
      return 1;
    }
    const state = engine.getState();
    if (asJson) console.log(JSON.stringify(state, null, 2));
    else printState(state);
    return state.summary.failed > 0 ? 1 : 0;
  }

  if (command === "checkin") {
    const result = await engine.runCheckin({ trigger: "cli" });
    if (!result.ok) {
      if (asJson) console.log(JSON.stringify(result, null, 2));
      else console.error(`签到失败：${result.error}`);
      return 1;
    }
    if (asJson) console.log(JSON.stringify({ run: result.run, state: engine.getState() }, null, 2));
    else {
      printRun(result.run);
      printState(engine.getState());
    }
    return result.run.summary.failed > 0 ? 1 : 0;
  }

  console.error(`未知命令：${command}`);
  printHelp();
  return 2;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`workbuddy-global-checkin: ${error?.message ?? error}`);
    process.exitCode = 1;
  });
