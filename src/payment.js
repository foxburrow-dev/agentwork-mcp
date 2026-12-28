// x402 v2 payment handling for MCP tool results.
// Caps are checked before anything is signed. Only USDC on Base or Algorand mainnet is ever paid.
import { atomicToUsd } from "./config.js";

export const BASE_NETWORK = "eip155:8453";
export const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
export const ALGORAND_NETWORK = "algorand:wGHE2Pwdvd7S12BL5FaOP20EGYesN73k";
export const ALGORAND_USDC = "31566704";
export const PAYMENT_META_KEY = "x402/payment";
export const PAYMENT_RESPONSE_META_KEY = "x402/payment-response";

export const NETWORK_LABELS = { [BASE_NETWORK]: "Base", [ALGORAND_NETWORK]: "Algorand" };

function looksLikePaymentRequired(obj) {
  return Boolean(obj && typeof obj === "object" && Array.isArray(obj.accepts) && (obj.x402Version !== undefined || obj.accepts.length));
}

/** Extract the x402 PaymentRequired object from an MCP tools/call result, or null. */
export function extractPaymentRequired(result) {
  if (!result || typeof result !== "object") return null;
  if (looksLikePaymentRequired(result.structuredContent)) return result.structuredContent;
  const text = Array.isArray(result.content) ? result.content.find((c) => c && c.type === "text")?.text : null;
  if (typeof text === "string" && text.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      if (looksLikePaymentRequired(parsed)) return parsed;
    } catch {}
  }
  return null;
}

export function isSupportedUsdc(accept) {
  if (!accept || accept.scheme !== "exact") return false;
  if (accept.network === BASE_NETWORK) return String(accept.asset).toLowerCase() === BASE_USDC;
  if (accept.network === ALGORAND_NETWORK) return String(accept.asset) === ALGORAND_USDC;
  return false;
}

export function priceSummary(paymentRequired) {
  return (paymentRequired.accepts || []).map((a) => ({
    network: a.network,
    label: NETWORK_LABELS[a.network] || a.network,
    scheme: a.scheme,
    asset: a.asset,
    amountAtomic: String(a.amount ?? a.maxAmountRequired ?? ""),
    priceUsd: /^\d+$/.test(String(a.amount ?? "")) && isSupportedUsdc(a) ? atomicToUsd(a.amount) : null,
    payTo: a.payTo,
    supportedUsdc: isSupportedUsdc(a),
  }));
}

/**
 * Decide what to pay.
 * Returns { ok: true, accept, amountAtomic } or { ok: false, reason, code }.
 */
export function choosePayment(paymentRequired, cfg, { spentTodayAtomic = 0n, reservedAtomic = 0n } = {}) {
  const accepts = Array.isArray(paymentRequired?.accepts) ? paymentRequired.accepts : [];
  const supported = accepts.filter(isSupportedUsdc);
  if (!supported.length) return { ok: false, code: "unsupported_offer", reason: "The payment request offers no supported option (USDC on Base or Algorand mainnet, exact scheme)." };

  const haveKey = { [BASE_NETWORK]: Boolean(cfg.evmPrivateKey), [ALGORAND_NETWORK]: Boolean(cfg.avmPrivateKey) };
  const order = cfg.preferredNetwork === "algorand" ? [ALGORAND_NETWORK, BASE_NETWORK] : [BASE_NETWORK, ALGORAND_NETWORK];
  const usable = order.map((n) => supported.find((a) => a.network === n)).filter((a) => a && haveKey[a.network]);
  if (!usable.length) {
    const offered = [...new Set(supported.map((a) => NETWORK_LABELS[a.network]))].join(" or ");
    return { ok: false, code: "no_matching_wallet", reason: `This call can be paid on ${offered}, but no wallet for those networks is configured.` };
  }
  const accept = usable[0];
  if (!/^\d+$/.test(String(accept.amount))) return { ok: false, code: "bad_amount", reason: "The payment request has an invalid amount." };
  const amountAtomic = BigInt(accept.amount);
  if (amountAtomic <= 0n) return { ok: false, code: "bad_amount", reason: "The payment request amount is not positive." };

  if (amountAtomic > cfg.maxPerCallAtomic) {
    return {
      ok: false,
      code: "over_per_call_cap",
      reason: `Price $${atomicToUsd(amountAtomic)} is above the per-call cap of $${atomicToUsd(cfg.maxPerCallAtomic)}. Nothing was signed. Raise AGENTWORK_MAX_USD_PER_CALL (or maxUsdPerCall in the config file) if you want this call.`,
      accept,
      amountAtomic,
    };
  }
  const projected = BigInt(spentTodayAtomic) + BigInt(reservedAtomic) + amountAtomic;
  if (projected > cfg.maxPerDayAtomic) {
    return {
      ok: false,
      code: "over_daily_cap",
      reason: `Price $${atomicToUsd(amountAtomic)} would take today's spend to $${atomicToUsd(projected)}, above the daily cap of $${atomicToUsd(cfg.maxPerDayAtomic)} (spent today $${atomicToUsd(spentTodayAtomic)}, UTC day). Nothing was signed.`,
      accept,
      amountAtomic,
    };
  }
  return { ok: true, accept, amountAtomic };
}

/** Lazily built x402 client. Signing happens locally; keys never leave this process. */
export async function createPaymentSigner(cfg) {
  const { x402Client } = await import("@x402/core/client");
  const client = new x402Client();
  // Our own caps are stricter and cover the daily total; keep the library default
  // asset allow-list but do not let its $1 default override a user-raised cap.
  client.setSpendControls({ maxAmountPerPayment: `$${atomicToUsd(cfg.maxPerCallAtomic)}` });

  if (cfg.evmPrivateKey) {
    const { privateKeyToAccount } = await import("viem/accounts");
    const { ExactEvmScheme } = await import("@x402/evm/exact/client");
    client.register(BASE_NETWORK, new ExactEvmScheme(privateKeyToAccount(cfg.evmPrivateKey)));
  }
  if (cfg.avmPrivateKey) {
    const { toClientAvmSigner } = await import("@x402/avm");
    const { ExactAvmScheme } = await import("@x402/avm/exact/client");
    const avmConfig = cfg.algodUrl ? { algodUrl: cfg.algodUrl } : undefined;
    client.register(ALGORAND_NETWORK, new ExactAvmScheme(toClientAvmSigner(cfg.avmPrivateKey), avmConfig));
  }
  return {
    async sign(paymentRequired, accept) {
      // Sign exactly the chosen option: narrow accepts to it.
      const narrowed = { ...paymentRequired, accepts: [accept] };
      return client.createPaymentPayload(narrowed);
    },
  };
}

export function noWalletMessage(paymentRequired, toolName) {
  const prices = priceSummary(paymentRequired);
  const lines = prices.map((p) => `- ${p.label} (${p.network}): ${p.priceUsd !== null ? "$" + p.priceUsd : p.amountAtomic + " atomic units"} ${p.supportedUsdc ? "USDC" : "asset " + p.asset}`);
  return [
    `Payment required for ${toolName}. No wallet is configured in this bridge, so nothing was paid.`,
    "Price:",
    ...lines,
    "",
    "To let the bridge pay locally, set AGENTWORK_EVM_PRIVATE_KEY (Base) and/or AGENTWORK_AVM_PRIVATE_KEY (Algorand), or put evmPrivateKey / avmPrivateKey in ~/.config/foxburrow/agentwork-mcp.json (chmod 600). Default caps: $0.05 per call, $1.00 per day.",
    "Free samples are available through the agentwork_examples tool.",
    "The full x402 payment request is in structuredContent.",
  ].join("\n");
}
