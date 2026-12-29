# AgentWork MCP bridge (Foxburrow)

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

Tools and prices are listed live by the server. See:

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
