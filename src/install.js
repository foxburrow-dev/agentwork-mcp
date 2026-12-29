// One-command install helper for Claude Desktop, Claude Code, Cursor and Codex.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PACKAGE_NAME } from "./version.js";

export const SERVER_KEY = "agentwork";
export const TARGETS = ["claude", "claude-code", "cursor", "codex"];

export function serverEntry(pkg = PACKAGE_NAME, local = false) {
  if (local) {
    return { command: process.execPath, args: [fileURLToPath(new URL("../bin/agentwork-mcp.js", import.meta.url))] };
  }
  return { command: "npx", args: ["-y", pkg] };
}

export function configLocation(target, { home = homedir(), os = platform(), env = process.env, project = false } = {}) {
  switch (target) {
    case "claude": {
      if (project) throw new Error("Claude Desktop has no project config; omit --project");
      if (os === "darwin") return join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
      if (os === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
      return join(env.XDG_CONFIG_HOME || join(home, ".config"), "Claude", "claude_desktop_config.json");
    }
    case "claude-code":
      return project ? join(process.cwd(), ".mcp.json") : join(home, ".claude.json");
    case "cursor":
      return project ? join(process.cwd(), ".cursor", "mcp.json") : join(home, ".cursor", "mcp.json");
    case "codex":
      if (project) throw new Error("Use the user-level Codex config; omit --project");
      return join(env.CODEX_HOME || join(home, ".codex"), "config.toml");
    default:
      throw new Error(`Unknown target "${target}". Choose one of: ${TARGETS.join(", ")}`);
  }
}

export function snippet(target, pkg = PACKAGE_NAME, local = false) {
  const e = serverEntry(pkg, local);
  if (target === "codex") {
    return `[mcp_servers.${SERVER_KEY}]\ncommand = ${JSON.stringify(e.command)}\nargs = [${e.args.map((a) => JSON.stringify(a)).join(", ")}]\n`;
  }
  const entry = target === "claude-code" ? { type: "stdio", ...e } : e;
  return JSON.stringify({ mcpServers: { [SERVER_KEY]: entry } }, null, 2) + "\n";
}

function mergeJson(existingText, target, pkg, local) {
  let data = {};
  if (existingText && existingText.trim()) {
    data = JSON.parse(existingText);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Existing config is not a JSON object");
  }
  const servers = data.mcpServers && typeof data.mcpServers === "object" ? data.mcpServers : {};
  const entry = target === "claude-code" ? { type: "stdio", ...serverEntry(pkg, local) } : serverEntry(pkg, local);
  const replaced = Boolean(servers[SERVER_KEY]);
  data.mcpServers = { ...servers, [SERVER_KEY]: entry };
  return { text: JSON.stringify(data, null, 2) + "\n", replaced };
}

function mergeToml(existingText, pkg, local) {
  const block = snippet("codex", pkg, local).trimEnd();
  const text = existingText || "";
  const header = new RegExp(`^\\[mcp_servers\\.(${SERVER_KEY}|"${SERVER_KEY}")\\]\\s*$`, "m");
  const m = header.exec(text);
  if (!m) {
    const sep = text.length === 0 ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    return { text: text + sep + block + "\n", replaced: false };
  }
  const start = m.index;
  const rest = text.slice(start + m[0].length);
  const nextHeader = /^\s*\[/m.exec(rest);
  const end = nextHeader ? start + m[0].length + nextHeader.index : text.length;
  const after = text.slice(end);
  return { text: text.slice(0, start) + block + "\n" + (after.startsWith("\n") || after === "" ? "" : "\n") + after, replaced: true };
}

export function install(target, { print = false, project = false, pkg = PACKAGE_NAME, local = false, locationOpts = {} } = {}) {
  if (!TARGETS.includes(target)) throw new Error(`Unknown target "${target}". Choose one of: ${TARGETS.join(", ")}`);
  if (print) return { target, printed: true, snippet: snippet(target, pkg, local), path: configLocation(target, { ...locationOpts, project }) };
  const path = configLocation(target, { ...locationOpts, project });
  const existed = existsSync(path);
  const existing = existed ? readFileSync(path, "utf8") : "";
  let merged;
  try {
    merged = target === "codex" ? mergeToml(existing, pkg, local) : mergeJson(existing, target, pkg, local);
  } catch (err) {
    throw new Error(`Could not update ${path}: ${err.message}. Nothing was changed.`);
  }
  let backup = null;
  if (existed) {
    backup = `${path}.foxburrow-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    copyFileSync(path, backup);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, merged.text, { mode: 0o600 });
  const restart = {
    claude: "Quit and reopen Claude Desktop.",
    "claude-code": "Start a new Claude Code session, then run /mcp to check.",
    cursor: "Reload Cursor (or toggle the server in Settings > MCP).",
    codex: "Start a new Codex session.",
  }[target];
  return { target, path, backup, replaced: merged.replaced, restart };
}
