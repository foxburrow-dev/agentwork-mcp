import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bridge, DOCUMENTED_TOOLS } from "../src/bridge.js";
import { EXAMPLES_TOOL } from "../src/examples.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("tool catalogue, manifests and README agree", () => {
  const names = DOCUMENTED_TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(JSON.parse(read("mcp.json")).tools, DOCUMENTED_TOOLS);
  const server = JSON.parse(read("server.json"));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(server.version, pkg.version);
  const declared = server._meta["io.modelcontextprotocol.registry/publisher-provided"]["run.agentwork.api"].tools;
  assert.deepEqual(declared.map((t) => t.name), names);
  const readme = read("README.md");
  for (const t of DOCUMENTED_TOOLS) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(readme.includes("| `" + t.name + "` |"), t.name);
  }
  const local = DOCUMENTED_TOOLS.find((t) => t.name === EXAMPLES_TOOL.name);
  assert.equal(local.description, EXAMPLES_TOOL.description);
  assert.deepEqual(local.inputSchema, EXAMPLES_TOOL.inputSchema);
});

test("tools/list still returns only the live remote tools and the local examples tool", async () => {
  const fresh = { name: "new_remote_tool", description: "A tool newer than the catalogue.", inputSchema: { type: "object" } };
  const bridge = new Bridge({}, { remote: { request: async () => ({ jsonrpc: "2.0", id: 1, result: { tools: [fresh] } }) }, ledger: {} });
  const res = await bridge.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  assert.deepEqual(res.result.tools, [fresh, EXAMPLES_TOOL]);
});
