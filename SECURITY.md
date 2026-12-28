# Security

## Reporting

Report a security issue privately to Foxburrow at rookcomps@gmail.com. Please do not open a public issue for vulnerabilities, and never include private keys, seed phrases or wallet files in any report.

## How keys are handled

- Wallet keys are read only from the user's own environment (`AGENTWORK_EVM_PRIVATE_KEY`, `AGENTWORK_AVM_PRIVATE_KEY`) or a local config file (`~/.config/foxburrow/agentwork-mcp.json`). Keep that file at mode 0600; `doctor` warns if others can read it.
- Keys are used only to sign x402 payment authorisations on the user's machine. They are never logged, never returned in tool results, and never sent to the server.
- `doctor` reports only whether a wallet is configured and where it came from, never the key.
- Payments are made only in USDC on Base mainnet or Algorand mainnet, and only within the per-call and per-day caps. A payment supplied by the local MCP client is not forwarded.
- Use a dedicated wallet with a small balance.

## Scope

This repository holds only the client. The AgentWork Web Evidence server is operated separately at https://api.agentwork.run.
