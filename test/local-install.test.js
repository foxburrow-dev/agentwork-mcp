import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { install } from "../src/install.js";

for (const target of ["claude", "claude-code", "cursor", "codex"]) {
  test(`${target} local install uses this checkout`, () => {
    const home = mkdtempSync(join(tmpdir(), "fb local "));
    try {
      const opts = { local: true, locationOpts: { home, os: "linux", env: {} } };
      const printed = install(target, { ...opts, print: true });
      assert.equal(existsSync(printed.path), false);
      const r = install(target, opts);
      const text = readFileSync(r.path, "utf8");
      assert.equal(text, printed.snippet);
      const entry = fileURLToPath(new URL("../bin/agentwork-mcp.js", import.meta.url));
      assert.ok(text.includes(JSON.stringify(entry)));
      assert.ok(text.includes(JSON.stringify(process.execPath)));
      assert.ok(!text.includes('"npx"'));
      if (target !== "codex") {
        const data = JSON.parse(text).mcpServers.agentwork;
        assert.equal(data.command, process.execPath);
        assert.deepEqual(data.args, [entry]);
      }
      install(target, opts);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}
