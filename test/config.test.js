import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, describeConfig } from "../src/config.js";
import { doctor } from "../src/doctor.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

test("config file is read and env overrides it", () => {
  const dir = mkdtempSync(join(tmpdir(), "fb-cfg-"));
  const key = generatePrivateKey();
  const path = join(dir, "agentwork-mcp.json");
  writeFileSync(path, JSON.stringify({ evmPrivateKey: key, maxUsdPerCall: "0.10" }));
  chmodSync(path, 0o600);
  let c = loadConfig({ AGENTWORK_MCP_CONFIG: path, FOXBURROW_CONFIG_DIR: dir });
  assert.equal(c.evmPrivateKey, key);
  assert.equal(c.maxPerCallAtomic, 100_000n);
  assert.deepEqual(c.warnings, []);
  c = loadConfig({ AGENTWORK_MCP_CONFIG: path, FOXBURROW_CONFIG_DIR: dir, AGENTWORK_MAX_USD_PER_CALL: "0.02" });
  assert.equal(c.maxPerCallAtomic, 20_000n);
});

test("loose file permissions produce a warning", () => {
  const dir = mkdtempSync(join(tmpdir(), "fb-cfg-"));
  const path = join(dir, "agentwork-mcp.json");
  writeFileSync(path, "{}");
  chmodSync(path, 0o644);
  const c = loadConfig({ AGENTWORK_MCP_CONFIG: path, FOXBURROW_CONFIG_DIR: dir });
  assert.equal(c.warnings.length, 1);
});

test("bad keys are rejected without echoing the key", () => {
  assert.throws(() => loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_EVM_PRIVATE_KEY: "0x1234secret" }), (e) => !e.message.includes("secret"));
  assert.throws(() => loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_AVM_PRIVATE_KEY: "abc" }));
});

test("describeConfig never includes key material", () => {
  const key = generatePrivateKey();
  const c = loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_EVM_PRIVATE_KEY: key });
  const s = JSON.stringify(describeConfig(c));
  assert.ok(!s.includes(key.slice(2)));
  assert.match(s, /configured \(environment\)/);
});

test("doctor output never includes the key or derived secrets (live, read-only)", async () => {
  const key = generatePrivateKey();
  const r = await doctor({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_EVM_PRIVATE_KEY: key });
  const out = r.lines.join("\n");
  assert.ok(!out.toLowerCase().includes(key.slice(2).toLowerCase()));
  assert.ok(!out.includes(privateKeyToAccount(key).address));
  assert.match(out, /Base wallet: configured/);
  assert.equal(r.ok, true, out);
});

test("non-https remote URL is refused", () => {
  assert.throws(() => loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_MCP_URL: "http://example.com/mcp" }));
});
