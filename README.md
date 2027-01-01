# AgentWork MCP bridge (Foxburrow)

[![M8ven Score](https://m8ven.ai/badge/mcp/foxburrow-dev-agentwork-mcp-qgt939?v=2187b74a58036564ffed145d143df21f)](https://m8ven.ai/mcp/foxburrow-dev-agentwork-mcp-qgt939?s=readme)

A small local MCP bridge that connects desktop agent apps to **AgentWork Web Evidence**, the pay-per-call web, PDF, prompt-injection and sanctions-screening service at **https://api.agentwork.run**.

> **Which AgentWork?** This package is the client for the service hosted at `api.agentwork.run` (MCP endpoint `https://api.agentwork.run/mcp`). It is provided by Foxburrow as `@foxburrow/agentwork-mcp`. It is not affiliated with other products or npm packages that use the name "AgentWork".

- Runs locally with `npx`. Your MCP app talks to it over stdio; it forwards to the remote server over HTTPS.
- The tool list is read live from the server, so new tools appear without updating this package.
- Works with **no wallet**: lists every tool, serves free samples, and on a paid call returns the price, the payment networks and how to enable payments.
- With **your own wallet**: signs x402 v2 payments locally in USDC on **Base** (first choice) or **Algorand**. Keys stay on your machine.
- Spend caps are on by default: **$0.05 per call** and **$1.00 per day** (UTC day). A call over a cap is refused before anything is signed.

## Install

Node.js 18 or newer.

### Install from GitHub

This package is not yet available on npm. Install it from this repository instead:

```bash
git clone https://github.com/foxburrow-dev/agentwork-mcp.git
cd agentwork-mcp
npm ci --omit=dev
node bin/agentwork-mcp.js install claude --local       # Claude Desktop
node bin/agentwork-mcp.js install claude-code --local  # Claude Code
node bin/agentwork-mcp.js install cursor --local       # Cursor
node bin/agentwork-mcp.js install codex --local        # Codex
```

Run only the install command for the app you use. Keep the downloaded folder where it is, because the app will run the bridge from there. Check the setup with `node bin/agentwork-mcp.js doctor`.

### Install from npm

Once the package is published to npm:

```bash
npx -y @foxburrow/agentwork-mcp install claude        # Claude Desktop
npx -y @foxburrow/agentwork-mcp install claude-code   # Claude Code
npx -y @foxburrow/agentwork-mcp install cursor        # Cursor
npx -y @foxburrow/agentwork-mcp install codex         # Codex
```

`install` merges an `agentwork` entry into the app's config and keeps a backup of the old file. Add `--print` to see the snippet without writing anything, or `--project` for the project-level Claude Code (`.mcp.json`) or Cursor (`.cursor/mcp.json`) config.

Or paste a snippet yourself: see [`configs/`](configs/).

Check the setup:

```bash
npx -y @foxburrow/agentwork-mcp doctor
```

## Free samples

The bridge adds one local tool, `agentwork_examples`, which fetches free fixed samples (no payment). From a terminal:

```bash
npx -y @foxburrow/agentwork-mcp examples                 # list samples
npx -y @foxburrow/agentwork-mcp examples domain_info     # fetch one
```

## Paying for calls (optional)

Without a wallet, a paid `tools/call` comes back as an error that states the price on Base and Algorand and how to enable payments. Nothing is charged.

To let the bridge pay, give it a wallet key in one of two ways:

1. Environment variables: `AGENTWORK_EVM_PRIVATE_KEY` (Base, 0x-prefixed 32-byte hex) and/or `AGENTWORK_AVM_PRIVATE_KEY` (Algorand, base64-encoded 64-byte key).
2. A local file outside any repository: `~/.config/foxburrow/agentwork-mcp.json`, permissions `0600`:

```json
{
  "evmPrivateKey": "<your Base wallet private key>",
  "maxUsdPerCall": "0.05",
  "maxUsdPerDay": "1.00",
  "preferredNetwork": "base"
}
```

Use a dedicated wallet holding only a small amount of USDC.

| Setting | Environment variable | Default |
| --- | --- | --- |
| Per-call cap (USD) | `AGENTWORK_MAX_USD_PER_CALL` | `0.05` |
| Per-day cap (USD) | `AGENTWORK_MAX_USD_PER_DAY` | `1.00` |
| Preferred network | `AGENTWORK_PREFERRED_NETWORK` (`base` or `algorand`) | `base` |
| Config file path | `AGENTWORK_MCP_CONFIG` | `~/.config/foxburrow/agentwork-mcp.json` |

Environment variables override the file. `site_intelligence_full` costs $0.30, so raise the per-call cap on purpose if you want it.

How a paid call works: the bridge calls the tool, receives the x402 payment request, checks the offer is USDC on Base or Algorand mainnet, checks both caps, signs locally, and repeats the same call with the signed payment in `params._meta["x402/payment"]`. The result carries the settlement receipt in `_meta["x402/payment-response"]` and a short summary in `_meta["foxburrow/payment"]`. Only settled calls count towards the daily total, which is kept in `~/.config/foxburrow/agentwork-mcp-spend.json`.

Algorand signing asks a public Algorand node (Algonode by default) for current transaction parameters. The key itself is never sent.

## Tools

Tools and prices are listed live by the server. The table below is a snapshot from 1 January 2027; every listed remote tool is forwarded to https://api.agentwork.run/mcp, and `agentwork_examples` runs locally. New remote tools appear automatically. See [src/tool-catalogue.js](src/tool-catalogue.js), [mcp.json](mcp.json) and [server.json](server.json) for the documented declarations.

| Tool | What it does | Base price |
| --- | --- | --- |
| `web_read` | Web read / read webpage | $0.003 USDC |
| `website_change_monitoring` | Website change monitoring | $0.005 USDC |
| `pdf_text_extraction` | PDF text extraction | $0.01 USDC |
| `fetch_url` | Fetch URL (compact) | $0.003 USDC |
| `scrape_url_to_markdown` | Scrape URL to markdown | $0.003 USDC |
| `uk_attraction_changes` | UK attraction changes | $0.01 USDC |
| `web_contents` | Web contents (batch URLs to Markdown) | $0.002 USDC per URL |
| `pdf_info` | PDF pre-check (info) | $0.001 USDC |
| `prompt_injection_check` | Prompt-injection check | $0.003 USDC |
| `sanctions_screen` | Sanctions screening (UK, OFAC, EU, UN) | $0.01 USDC |
| `shopify_csv_preflight` | Shopify product CSV preflight | $0.02 USDC |
| `site_intelligence_quick` | Site intelligence (quick) | $0.01 USDC |
| `site_intelligence_full` | Site intelligence (full) | $0.30 USDC |
| `place_infrastructure_context` | Place & infrastructure context | $0.01 USDC |
| `bn254_exposure_check` | BN254 exposure check | $0.01 USDC |
| `mcp_tool_update_check` | MCP tool-update check | $0.02 USDC |
| `age_gate_check` | Age-gate check | $0.005 USDC |
| `egress_residency_check` | Data-residency egress preflight | $0.005 USDC |
| `mcp_skill_audit` | MCP server skill security & drift audit | $0.005 USDC |
| `web_search` | Web search | $0.003 USDC |
| `x402_offer_check` | x402 offer pre-pay check | $0.001 USDC |
| `table_extract` | Table extraction to typed JSON | $0.003 USDC |
| `domain_info` | Domain WHOIS, DNS and age lookup | $0.005 USDC |
| `agentwork_examples` | AgentWork free examples | Free |

Some tools cost more or less depending on the options used; the unpaid response always states the actual price.

For current details see:

- Docs: https://api.agentwork.run/docs
- llms.txt: https://api.agentwork.run/llms.txt
- Skill: https://api.agentwork.run/skill.md
- OpenAPI: https://api.agentwork.run/openapi.json

## Security

Keys are read only from your environment or local config file, are never logged, never returned by a tool, and are used only to sign payments locally. See [SECURITY.md](SECURITY.md).

## Support

Foxburrow: rookcomps@gmail.com

## Licence

MIT
