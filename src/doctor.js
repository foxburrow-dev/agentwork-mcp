import { loadConfig, describeConfig, atomicToUsd } from "./config.js";
import { RemoteMcp } from "./remote.js";
import { SpendLedger } from "./ledger.js";
import { VERSION, PACKAGE_NAME } from "./version.js";
import { safeError } from "./bridge.js";

export async function doctor(env = process.env) {
  const lines = [];
  let ok = true;
  const say = (status, text) => lines.push(`[${status}] ${text}`);

  say("info", `${PACKAGE_NAME} ${VERSION}`);
  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 18) say("ok", `Node ${process.versions.node}`);
  else {
    ok = false;
    say("fail", `Node ${process.versions.node} is too old; Node 18 or newer is required`);
  }

  let cfg = null;
  try {
    cfg = loadConfig(env);
    const d = describeConfig(cfg);
    say("ok", `Config file: ${d.configPath} (${d.configFileExists ? "found" : "not present, defaults used"})`);
    say("info", `Base wallet: ${d.baseWallet}`);
    say("info", `Algorand wallet: ${d.algorandWallet}`);
    say("info", d.paymentsEnabled ? "Payments: enabled, signed locally" : "Payments: off (no wallet). Tools list and free samples still work.");
    say("info", `Spend caps: $${d.maxUsdPerCall} per call, $${d.maxUsdPerDay} per day (UTC day)`);
    say("info", `Preferred network: ${d.preferredNetwork}`);
    for (const w of d.warnings) say("warn", w);
    const spent = new SpendLedger(cfg.statePath).spentToday();
    say("info", `Spent today through this bridge: $${atomicToUsd(spent)}`);
  } catch (err) {
    ok = false;
    say("fail", `Configuration: ${safeError(err)}`);
  }

  if (cfg) {
    try {
      const remote = new RemoteMcp(cfg.remoteUrl, { timeoutMs: 20_000 });
      const init = await remote.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "foxburrow-agentwork-mcp-doctor", version: VERSION } });
      const info = init.result?.serverInfo;
      say("ok", `Reachable: ${cfg.remoteUrl} (${info?.name ?? "unknown"} ${info?.version ?? ""}, protocol ${init.result?.protocolVersion ?? "?"})`);
      await remote.notify({ jsonrpc: "2.0", method: "notifications/initialized" });
      const list = await remote.request("tools/list", {});
      const tools = list.result?.tools ?? [];
      if (tools.length) say("ok", `Tools: ${tools.length} live (${tools.map((t) => t.name).join(", ")})`);
      else {
        ok = false;
        say("fail", "Tools: the server returned an empty list");
      }
    } catch (err) {
      ok = false;
      say("fail", `Remote MCP: ${safeError(err)}`);
    }
  }
  return { ok, lines };
}
