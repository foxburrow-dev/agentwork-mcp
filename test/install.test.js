import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, snippet, configLocation } from "../src/install.js";

test("locations per platform", () => {
  assert.equal(configLocation("claude", { home: "/h", os: "darwin", env: {} }), "/h/Library/Application Support/Claude/claude_desktop_config.json");
  assert.equal(configLocation("cursor", { home: "/h", os: "linux", env: {} }), "/h/.cursor/mcp.json");
  assert.equal(configLocation("codex", { home: "/h", os: "linux", env: {} }), "/h/.codex/config.toml");
  assert.equal(configLocation("claude-code", { home: "/h", os: "linux", env: {} }), "/h/.claude.json");
});

test("snippets name the package", () => {
  for (const t of ["claude", "claude-code", "cursor", "codex"]) assert.match(snippet(t), /@foxburrow\/agentwork-mcp/);
  assert.match(snippet("codex"), /^\[mcp_servers\.agentwork\]/);
});

test("cursor install merges and backs up", () => {
  const home = mkdtempSync(join(tmpdir(), "fb-home-"));
  const dir = join(home, ".cursor");
  const { mkdirSync } = requireFs();
  mkdirSync(dir);
  writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: { other: { command: "x" } }, theme: "dark" }));
  const r = install("cursor", { locationOpts: { home, os: "linux", env: {} } });
  const data = JSON.parse(readFileSync(r.path, "utf8"));
  assert.equal(data.theme, "dark");
  assert.equal(data.mcpServers.other.command, "x");
  assert.deepEqual(data.mcpServers.agentwork.args, ["-y", "@foxburrow/agentwork-mcp"]);
  assert.ok(r.backup && readdirSync(dir).some((f) => f.includes("foxburrow-backup")));
});

test("codex install appends then replaces the toml block", () => {
  const home = mkdtempSync(join(tmpdir(), "fb-home-"));
  const r1 = install("codex", { locationOpts: { home, os: "linux", env: {} } });
  let text = readFileSync(r1.path, "utf8");
  assert.match(text, /\[mcp_servers\.agentwork\]/);
  const { writeFileSync: w } = requireFs();
  w(r1.path, 'model = "x"\n\n[mcp_servers.agentwork]\ncommand = "old"\nargs = []\n\n[mcp_servers.other]\ncommand = "keep"\n');
  install("codex", { locationOpts: { home, os: "linux", env: {} } });
  text = readFileSync(r1.path, "utf8");
  assert.equal(text.match(/\[mcp_servers\.agentwork\]/g).length, 1);
  assert.ok(!text.includes('"old"'));
  assert.ok(text.includes('command = "keep"'));
  assert.ok(text.includes('model = "x"'));
});

test("--print writes nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "fb-home-"));
  const r = install("claude", { print: true, locationOpts: { home, os: "linux", env: {} } });
  assert.equal(r.printed, true);
  assert.equal(readdirSync(home).length, 0);
});

test("invalid existing JSON is left unchanged", () => {
  const home = mkdtempSync(join(tmpdir(), "fb-home-"));
  const { mkdirSync } = requireFs();
  mkdirSync(join(home, ".cursor"));
  writeFileSync(join(home, ".cursor", "mcp.json"), "{broken");
  assert.throws(() => install("cursor", { locationOpts: { home, os: "linux", env: {} } }));
  assert.equal(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"), "{broken");
});

import * as fs from "node:fs";
function requireFs() { return fs; }
