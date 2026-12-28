#!/usr/bin/env node
// Switch the package name between "@foxburrow/agentwork-mcp" (default) and the
// unscoped fallback "foxburrow-agentwork-mcp" if the @foxburrow scope is unavailable.
// Usage: node scripts/set-package-name.mjs scoped|unscoped
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SCOPED = "@foxburrow/agentwork-mcp";
const UNSCOPED = "foxburrow-agentwork-mcp";
const mode = process.argv[2];
if (!["scoped", "unscoped"].includes(mode)) {
  console.error("Usage: node scripts/set-package-name.mjs scoped|unscoped");
  process.exit(1);
}
const target = mode === "scoped" ? SCOPED : UNSCOPED;
const targets = ["package.json", "README.md", "SKILL.md", "agent-start.md", "configs/README.md", "configs/claude_desktop_config.json", "configs/claude-code.mcp.json", "configs/cursor.mcp.json", "configs/codex.config.toml"];
for (const t of targets) {
  const p = join(ROOT, t);
  const before = readFileSync(p, "utf8");
  // Replace the scoped name first, then any bare unscoped name not already part of the scoped one.
  let after = before.split(SCOPED).join(target);
  if (mode === "scoped") after = after.replace(/(?<![@\w/-])foxburrow-agentwork-mcp(?![\w-])/g, SCOPED);
  if (after !== before) {
    writeFileSync(p, after);
    console.log("updated", t);
  }
}
console.log("package name is now", target);
