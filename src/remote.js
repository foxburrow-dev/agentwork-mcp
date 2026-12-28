// Minimal Streamable HTTP JSON-RPC client for the remote MCP server.
import { USER_AGENT } from "./version.js";

export class RemoteMcp {
  constructor(url, { timeoutMs = 120_000 } = {}) {
    this.url = url;
    this.timeoutMs = timeoutMs;
    this.sessionId = null;
    this.protocolVersion = null;
    this.nextId = 1;
  }

  headers(extra = {}) {
    const h = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": USER_AGENT,
      ...extra,
    };
    if (this.sessionId) h["mcp-session-id"] = this.sessionId;
    if (this.protocolVersion) h["mcp-protocol-version"] = this.protocolVersion;
    return h;
  }

  async post(message) {
    const res = await fetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    const text = await res.text();
    return { status: res.status, contentType: res.headers.get("content-type") || "", text };
  }

  /** Send a JSON-RPC request and return the matching response object. */
  async request(method, params, id) {
    const reqId = id ?? `bridge-${this.nextId++}`;
    const msg = { jsonrpc: "2.0", id: reqId, method };
    if (params !== undefined) msg.params = params;
    const { status, contentType, text } = await this.post(msg);
    if (status === 202 || text.trim() === "") throw new Error(`Remote MCP returned HTTP ${status} with no body`);
    const messages = parseBody(contentType, text);
    const match = messages.find((m) => m && m.id === reqId) || messages.find((m) => m && (m.result !== undefined || m.error !== undefined));
    if (!match) {
      throw new Error(`Remote MCP returned HTTP ${status} without a JSON-RPC response`);
    }
    if (method === "initialize" && match.result?.protocolVersion) this.protocolVersion = match.result.protocolVersion;
    return match;
  }

  async notify(message) {
    await this.post(message);
  }
}

export function parseBody(contentType, text) {
  if (contentType.includes("text/event-stream")) {
    const out = [];
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) out.push(...parsed);
        else out.push(parsed);
      } catch {}
    }
    return out;
  }
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}
