// stdio MCP server that forwards to the remote AgentWork MCP server.
// tools/list is passed straight through (plus one local free-examples tool), so new
// remote tools appear without republishing this package.
import { RemoteMcp } from "./remote.js";
import { SpendLedger } from "./ledger.js";
import {
  extractPaymentRequired,
  choosePayment,
  createPaymentSigner,
  noWalletMessage,
  priceSummary,
  PAYMENT_META_KEY,
  PAYMENT_RESPONSE_META_KEY,
  NETWORK_LABELS,
} from "./payment.js";
import { EXAMPLES_TOOL, examplesToolResult } from "./examples.js";
import { atomicToUsd } from "./config.js";
import { VERSION } from "./version.js";

// Documented snapshot only; tools/list below always uses the live remote response.
export { DOCUMENTED_TOOLS } from "./tool-catalogue.js";

const log = (...a) => process.stderr.write(`[agentwork-mcp] ${a.join(" ")}\n`);

export class Bridge {
  constructor(cfg, { remote, ledger, signerFactory = createPaymentSigner, examplesOrigin } = {}) {
    this.cfg = cfg;
    this.remote = remote || new RemoteMcp(cfg.remoteUrl);
    this.ledger = ledger || new SpendLedger(cfg.statePath);
    this.signerFactory = signerFactory;
    this.signerPromise = null;
    this.examplesOrigin = examplesOrigin;
    this.reservedAtomic = 0n;
  }

  get paymentsEnabled() {
    return Boolean(this.cfg.evmPrivateKey || this.cfg.avmPrivateKey);
  }

  signer() {
    if (!this.signerPromise) this.signerPromise = this.signerFactory(this.cfg);
    return this.signerPromise;
  }

  /** Handle one JSON-RPC message from the local client. Returns a response object or null (notification). */
  async handle(msg) {
    if (!msg || typeof msg !== "object") return null;
    const isNotification = msg.id === undefined || msg.id === null;
    try {
      if (msg.method === "tools/list" && !isNotification) return await this.toolsList(msg);
      if (msg.method === "tools/call" && !isNotification) return await this.toolsCall(msg);
      if (isNotification) {
        await this.remote.notify(msg);
        return null;
      }
      const res = await this.remote.request(msg.method, msg.params, msg.id);
      return { ...res, id: msg.id };
    } catch (err) {
      if (isNotification) return null;
      return { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: `AgentWork bridge error: ${safeError(err)}` } };
    }
  }

  async toolsList(msg) {
    const res = await this.remote.request("tools/list", msg.params, msg.id);
    if (res.result && Array.isArray(res.result.tools)) {
      const tools = res.result.tools.filter((t) => t?.name !== EXAMPLES_TOOL.name);
      return { jsonrpc: "2.0", id: msg.id, result: { ...res.result, tools: [...tools, EXAMPLES_TOOL] } };
    }
    return { ...res, id: msg.id };
  }

  async toolsCall(msg) {
    const params = msg.params || {};
    if (params.name === EXAMPLES_TOOL.name) {
      const result = await examplesToolResult(params.arguments || {}, this.examplesOrigin ? { origin: this.examplesOrigin } : {});
      return { jsonrpc: "2.0", id: msg.id, result };
    }

    // Never forward a payment supplied by the local client; this bridge decides payments.
    const cleanParams = { ...params };
    if (cleanParams._meta && PAYMENT_META_KEY in cleanParams._meta) {
      const { [PAYMENT_META_KEY]: _drop, ...rest } = cleanParams._meta;
      cleanParams._meta = rest;
    }

    const first = await this.remote.request("tools/call", cleanParams, msg.id);
    if (first.error || !first.result) return { ...first, id: msg.id };
    const pr = extractPaymentRequired(first.result);
    if (!pr) return { ...first, id: msg.id };

    if (!this.paymentsEnabled) {
      return { jsonrpc: "2.0", id: msg.id, result: unpaidResult(first.result, pr, params.name, noWalletMessage(pr, params.name)) };
    }

    return this.ledger.withLock(async () => {
      const decision = choosePayment(pr, this.cfg, { spentTodayAtomic: this.ledger.spentToday(), reservedAtomic: this.reservedAtomic });
      if (!decision.ok) {
        const text = `Payment not made for ${params.name}: ${decision.reason}\nPrice options:\n${priceLines(pr)}`;
        return { jsonrpc: "2.0", id: msg.id, result: unpaidResult(first.result, pr, params.name, text, decision.code) };
      }

      let payload;
      try {
        const signer = await this.signer();
        payload = await signer.sign(pr, decision.accept);
      } catch (err) {
        const text = `Could not sign the payment for ${params.name} on ${NETWORK_LABELS[decision.accept.network]}: ${safeError(err)}. Nothing was sent.`;
        return { jsonrpc: "2.0", id: msg.id, result: unpaidResult(first.result, pr, params.name, text, "signing_failed") };
      }

      this.reservedAtomic += decision.amountAtomic;
      let paid;
      try {
        paid = await this.remote.request("tools/call", { ...cleanParams, _meta: { ...(cleanParams._meta || {}), [PAYMENT_META_KEY]: payload } }, msg.id);
      } finally {
        this.reservedAtomic -= decision.amountAtomic;
      }
      if (paid.error || !paid.result) return { ...paid, id: msg.id };

      const receipt = paid.result._meta?.[PAYMENT_RESPONSE_META_KEY] ?? null;
      const stillUnpaid = Boolean(extractPaymentRequired(paid.result));
      const settled = receipt ? receipt.success !== false : !paid.result.isError && !stillUnpaid;
      if (settled) this.ledger.add(decision.amountAtomic);

      const result = { ...paid.result };
      const note = {
        network: NETWORK_LABELS[decision.accept.network],
        amountUsd: atomicToUsd(decision.amountAtomic),
        settled: Boolean(settled),
        spentTodayUsd: atomicToUsd(this.ledger.spentToday()),
        dailyCapUsd: atomicToUsd(this.cfg.maxPerDayAtomic),
        receipt,
      };
      result._meta = { ...(result._meta || {}), "foxburrow/payment": note };
      if (stillUnpaid) {
        const pr2 = extractPaymentRequired(result);
        return { jsonrpc: "2.0", id: msg.id, result: unpaidResult(result, pr2, params.name, `Payment was submitted for ${params.name} but the server still requires payment. See structuredContent.`, "payment_rejected") };
      }
      return { jsonrpc: "2.0", id: msg.id, result };
    });
  }
}

function priceLines(pr) {
  return priceSummary(pr)
    .map((p) => `- ${p.label} (${p.network}): ${p.priceUsd !== null ? "$" + p.priceUsd : p.amountAtomic} USDC`)
    .join("\n");
}

function unpaidResult(original, pr, toolName, text, code = "payment_required_no_wallet") {
  return {
    ...original,
    isError: true,
    content: [{ type: "text", text }],
    structuredContent: { ...(pr || {}), foxburrow: { code, tool: toolName, bridge: `foxburrow-agentwork-mcp/${VERSION}` } },
  };
}

export function safeError(err) {
  // Strip anything that looks like key material from error text.
  return String(err?.message || err)
    .replace(/0x[0-9a-fA-F]{64}/g, "[redacted]")
    .replace(/[A-Za-z0-9+/=]{86,90}/g, "[redacted]");
}

/** Run the stdio loop: newline-delimited JSON-RPC on stdin/stdout. */
export async function runStdio(bridge, input = process.stdin, output = process.stdout) {
  input.setEncoding("utf8");
  let buffer = "";
  const pending = new Set();
  const write = (obj) => output.write(JSON.stringify(obj) + "\n");

  const processLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of items) {
      // Responses from the client to server requests are not expected; ignore.
      if (msg && msg.method === undefined) continue;
      const p = bridge
        .handle(msg)
        .then((res) => {
          if (res) write(res);
        })
        .catch((err) => {
          if (msg?.id !== undefined) write({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: safeError(err) } });
        })
        .finally(() => pending.delete(p));
      pending.add(p);
    }
  };

  for await (const chunk of input) {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      processLine(line);
    }
  }
  if (buffer.trim()) processLine(buffer);
  await Promise.allSettled([...pending]);
}
