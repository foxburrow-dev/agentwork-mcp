#!/usr/bin/env node
import { loadConfig } from "../src/config.js";
import { Bridge, runStdio, safeError } from "../src/bridge.js";
import { doctor } from "../src/doctor.js";
import { install, snippet, TARGETS } from "../src/install.js";
import { fetchSample, listSamples, SAMPLES } from "../src/examples.js";
import { PACKAGE_NAME, VERSION } from "../src/version.js";

const HELP = `${PACKAGE_NAME} ${VERSION}

Local MCP bridge for AgentWork Web Evidence (https://api.agentwork.run).

Usage:
  agentwork-mcp                      Run the stdio MCP bridge (used by your MCP app)
  agentwork-mcp install <app>        Add the bridge to an app: ${TARGETS.join(", ")}
      --local                        Configure the app to run this local copy (no npm publication needed)
      --print                        Show the config snippet without writing anything
      --project                      Use the project config (claude-code: ./.mcp.json, cursor: ./.cursor/mcp.json)
  agentwork-mcp doctor               Check Node, the remote server, tools, wallet and caps (never prints keys)
  agentwork-mcp examples [name]      Fetch a free sample: ${Object.keys(SAMPLES).join(", ")}
  agentwork-mcp --version
  agentwork-mcp --help

Wallet (optional): AGENTWORK_EVM_PRIVATE_KEY, AGENTWORK_AVM_PRIVATE_KEY, or
~/.config/foxburrow/agentwork-mcp.json. Caps: AGENTWORK_MAX_USD_PER_CALL (0.05),
AGENTWORK_MAX_USD_PER_DAY (1.00).
`;

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];

  if (cmd === "--help" || cmd === "-h" || cmd === "help") return void process.stdout.write(HELP);
  if (cmd === "--version" || cmd === "-v") return void process.stdout.write(VERSION + "\n");

  if (cmd === "doctor") {
    const r = await doctor();
    process.stdout.write(r.lines.join("\n") + "\n");
    process.exitCode = r.ok ? 0 : 1;
    return;
  }

  if (cmd === "install") {
    const target = argv[1];
    if (!target || target.startsWith("--")) {
      process.stderr.write(`Choose an app: ${TARGETS.join(", ")}\n\n`);
      for (const t of TARGETS) process.stderr.write(`# ${t}\n${snippet(t, undefined, argv.includes("--local"))}\n`);
      process.exitCode = 1;
      return;
    }
    const r = install(target, { local: argv.includes("--local"), print: argv.includes("--print"), project: argv.includes("--project") });
    if (r.printed) {
      process.stdout.write(`# ${target}: ${r.path}\n${r.snippet}`);
      return;
    }
    process.stdout.write(`${r.replaced ? "Updated" : "Added"} "agentwork" in ${r.path}\n`);
    if (r.backup) process.stdout.write(`Backup of the previous file: ${r.backup}\n`);
    process.stdout.write(`${r.restart}\n`);
    return;
  }

  if (cmd === "examples") {
    const name = argv[1];
    if (!name) {
      process.stdout.write(JSON.stringify(listSamples(), null, 2) + "\n");
      return;
    }
    const s = await fetchSample(name);
    process.stdout.write(s.text.endsWith("\n") ? s.text : s.text + "\n");
    return;
  }

  if (cmd && !cmd.startsWith("-")) {
    process.stderr.write(`Unknown command "${cmd}".\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }

  const cfg = loadConfig();
  for (const w of cfg.warnings) process.stderr.write(`[agentwork-mcp] ${w}\n`);
  await runStdio(new Bridge(cfg));
}

main().catch((err) => {
  process.stderr.write(`[agentwork-mcp] ${safeError(err)}\n`);
  process.exitCode = 1;
});
