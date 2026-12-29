# Agent start: AgentWork Web Evidence

Service: AgentWork Web Evidence at https://api.agentwork.run (MCP: https://api.agentwork.run/mcp).
Client: `@foxburrow/agentwork-mcp` (Foxburrow).

## Connect

This package is not yet available on npm. For now, follow "Install from GitHub" in [README.md](README.md) and run `node bin/agentwork-mcp.js install <app> --local`.

Add to your MCP app:

```json
{ "mcpServers": { "agentwork": { "command": "npx", "args": ["-y", "@foxburrow/agentwork-mcp"] } } }
```

Or run `npx -y @foxburrow/agentwork-mcp install claude|claude-code|cursor|codex`.

Agents that speak Streamable HTTP and x402 can also call https://api.agentwork.run/mcp directly.

## First calls

1. `tools/list`: live tools and prices.
2. `agentwork_examples` with `{"sample": "web_read"}`: free sample output.
3. A paid tool. Without a wallet you get the price back; with a local wallet the bridge pays within caps ($0.05 per call, $1.00 per day by default).

## More

- https://api.agentwork.run/llms.txt
- https://api.agentwork.run/skill.md
- https://api.agentwork.run/docs
- Support: Foxburrow, rookcomps@gmail.com
