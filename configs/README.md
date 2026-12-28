# Copy-paste configs

If the package ends up published without the scope, replace the scoped name with the unscoped fallback (foxburrow-agentwork-mcp) everywhere; scripts/set-package-name.mjs does this in one step.

| App | File | Snippet |
| --- | --- | --- |
| Claude Desktop | macOS `~/Library/Application Support/Claude/claude_desktop_config.json`; Windows `%APPDATA%\Claude\claude_desktop_config.json`; Linux `~/.config/Claude/claude_desktop_config.json` | `claude_desktop_config.json` |
| Claude Code | `~/.claude.json`, or project `.mcp.json` | `claude-code.mcp.json` |
| Cursor | `~/.cursor/mcp.json`, or project `.cursor/mcp.json` | `cursor.mcp.json` |
| Codex | `~/.codex/config.toml` | `codex.config.toml` |

To enable payments, add an `env` block with `AGENTWORK_EVM_PRIVATE_KEY` only if your app keeps its config private, or better, put the key in `~/.config/foxburrow/agentwork-mcp.json` (mode 0600).
