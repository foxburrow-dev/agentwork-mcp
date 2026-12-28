// Live read-only checks against https://api.agentwork.run/mcp through the stdio bridge.
// No wallet is configured and no payment is made: $0 spend.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let child;
let nextId = 1;
const waiting = new Map();

function send(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout waiting for " + method)), 30_000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
  });
}

before(() => {
  const env = { ...process.env, FOXBURROW_CONFIG_DIR: mkdtempSync(join(tmpdir(), "fb-live-")) };
  delete env.AGENTWORK_EVM_PRIVATE_KEY;
  delete env.AGENTWORK_AVM_PRIVATE_KEY;
  child = spawn(process.execPath, [new URL("../bin/agentwork-mcp.js", import.meta.url).pathname], { env, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line);
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    }
  });
});

after(() => child?.kill());

test("initialize is forwarded", async () => {
  const r = await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
  assert.equal(r.result.protocolVersion, "2025-06-18");
  assert.equal(r.result.serverInfo.name, "agentwork-web-evidence");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
});

test("tools/list returns the live tools plus agentwork_examples", async () => {
  const r = await send("tools/list", {});
  const names = r.result.tools.map((t) => t.name);
  assert.ok(names.length >= 24, names.join(","));
  for (const n of ["fetch_url", "web_read", "domain_info", "table_extract", "agentwork_examples"]) assert.ok(names.includes(n), n);
});

test("free examples tool lists and fetches samples", async () => {
  const list = await send("tools/call", { name: "agentwork_examples", arguments: {} });
  assert.match(list.result.content[0].text, /free_samples/);
  for (const s of ["web_read", "pdf_text_extraction", "sanctions_screen", "table_extract", "domain_info", "x402_offer_check"]) {
    const r = await send("tools/call", { name: "agentwork_examples", arguments: { sample: s } });
    assert.ok(!r.result.isError, s + ": " + r.result.content[0].text);
    JSON.parse(r.result.content[0].text);
  }
});

test("paid call without a wallet returns price and payment details", async () => {
  const r = await send("tools/call", { name: "fetch_url", arguments: { url: "https://example.com" } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /Payment required for fetch_url/);
  assert.match(r.result.content[0].text, /Base .*\$0\.003 USDC/);
  assert.match(r.result.content[0].text, /Algorand/);
  assert.equal(r.result.structuredContent.x402Version, 2);
  assert.equal(r.result.structuredContent.foxburrow.code, "payment_required_no_wallet");
});

test("unknown tool error is passed through", async () => {
  const r = await send("tools/call", { name: "no_such_tool", arguments: {} });
  assert.equal(r.error.code, -32602);
});
