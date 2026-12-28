#!/usr/bin/env node
// Lists the live tools through the bridge and fetches one free sample.
// Add --pay to make one paid call (fetch_url). That needs a wallet configured
// and spends real USDC, within the bridge's caps. Without --pay nothing is paid.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "foxburrow-example", version: "0.1.0" });
await client.connect(new StdioClientTransport({ command: "node", args: [new URL("../bin/agentwork-mcp.js", import.meta.url).pathname], env: process.env }));

const { tools } = await client.listTools();
console.log(`${tools.length} tools:`, tools.map((t) => t.name).join(", "));

const sample = await client.callTool({ name: "agentwork_examples", arguments: { sample: "web_read" } });
console.log("Free sample:", sample.content[0].text.slice(0, 300));

if (process.argv.includes("--pay")) {
  const paid = await client.callTool({ name: "fetch_url", arguments: { url: "https://example.com" } });
  console.log(paid.isError ? "Not completed:" : "Result:", paid.content[0].text.slice(0, 500));
  if (paid._meta?.["foxburrow/payment"]) console.log("Payment:", paid._meta["foxburrow/payment"]);
} else {
  const unpaid = await client.callTool({ name: "fetch_url", arguments: { url: "https://example.com" } });
  console.log("Paid call without --pay:", unpaid.content[0].text);
}

await client.close();
