// Bridge behaviour with a fake remote and a fake signer. No network, no payments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bridge } from "../src/bridge.js";
import { SpendLedger } from "../src/ledger.js";
import { BASE_NETWORK, ALGORAND_NETWORK } from "../src/payment.js";

const offer = (amount) => ({
  x402Version: 2,
  error: "Payment required",
  accepts: [
    { scheme: "exact", network: BASE_NETWORK, amount, asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x0000000000000000000000000000000000000001" },
    { scheme: "exact", network: ALGORAND_NETWORK, amount, asset: "31566704", payTo: "A" },
  ],
});

function fakeRemote({ amount = "3000", settle = true } = {}) {
  const calls = [];
  return {
    calls,
    async request(method, params, id) {
      calls.push({ method, params });
      if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: [{ name: "fetch_url" }, { name: "brand_new_tool" }] } };
      if (method === "tools/call") {
        if (params._meta?.["x402/payment"]) {
          if (!settle) return { jsonrpc: "2.0", id, result: { isError: true, structuredContent: offer(amount), content: [{ type: "text", text: "no" }] } };
          return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "{\"ok\":true}" }], _meta: { "x402/payment-response": { success: true, transaction: "0xabc", network: BASE_NETWORK } } } };
        }
        return { jsonrpc: "2.0", id, result: { isError: true, structuredContent: offer(amount), content: [{ type: "text", text: JSON.stringify(offer(amount)) }] } };
      }
      return { jsonrpc: "2.0", id, result: {} };
    },
    async notify() {},
  };
}

const cfg = (over = {}) => ({ remoteUrl: "https://example.invalid/mcp", statePath: null, evmPrivateKey: null, avmPrivateKey: null, maxPerCallAtomic: 50_000n, maxPerDayAtomic: 1_000_000n, preferredNetwork: "base", ...over });

function fakeSigner() {
  const signed = [];
  return { signed, factory: async () => ({ sign: async (pr, accept) => { signed.push(accept.network); return { x402Version: 2, accepted: accept, payload: { signature: "0xsig" } }; } }) };
}

const call = (id = 1, extra = {}) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "fetch_url", arguments: { url: "https://example.com" }, ...extra } });

test("tools/list passes live tools through and adds the free examples tool", async () => {
  const b = new Bridge(cfg(), { remote: fakeRemote(), ledger: new SpendLedger(null, { persist: false }) });
  const r = await b.handle({ jsonrpc: "2.0", id: 7, method: "tools/list" });
  assert.equal(r.id, 7);
  assert.deepEqual(r.result.tools.map((t) => t.name), ["fetch_url", "brand_new_tool", "agentwork_examples"]);
});

test("no wallet: paid call returns price and instructions, nothing signed", async () => {
  const remote = fakeRemote();
  const s = fakeSigner();
  const b = new Bridge(cfg(), { remote, ledger: new SpendLedger(null, { persist: false }), signerFactory: s.factory });
  const r = await b.handle(call());
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /\$0\.003 USDC/);
  assert.match(r.result.content[0].text, /No wallet is configured/);
  assert.equal(r.result.structuredContent.accepts.length, 2);
  assert.equal(s.signed.length, 0);
  assert.equal(remote.calls.length, 1);
});

test("wallet: signs locally and retries with the payment in _meta", async () => {
  const remote = fakeRemote();
  const s = fakeSigner();
  const ledger = new SpendLedger(null, { persist: false });
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), { remote, ledger, signerFactory: s.factory });
  const r = await b.handle(call());
  assert.ok(!r.result.isError);
  assert.deepEqual(s.signed, [BASE_NETWORK]);
  assert.ok(remote.calls[1].params._meta["x402/payment"]);
  assert.equal(r.result._meta["x402/payment-response"].success, true);
  assert.equal(r.result._meta["foxburrow/payment"].amountUsd, "0.003");
  assert.equal(ledger.spentToday(), 3000n);
});

test("over per-call cap: refused before signing", async () => {
  const remote = fakeRemote({ amount: "300000" });
  const s = fakeSigner();
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), { remote, ledger: new SpendLedger(null, { persist: false }), signerFactory: s.factory });
  const r = await b.handle(call());
  assert.equal(r.result.structuredContent.foxburrow.code, "over_per_call_cap");
  assert.equal(s.signed.length, 0);
  assert.equal(remote.calls.length, 1);
});

test("daily cap: stops once today's spend would exceed it", async () => {
  const ledger = new SpendLedger(null, { persist: false });
  ledger.add(998_000n);
  const s = fakeSigner();
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), { remote: fakeRemote(), ledger, signerFactory: s.factory });
  const r = await b.handle(call());
  assert.equal(r.result.structuredContent.foxburrow.code, "over_daily_cap");
  assert.equal(s.signed.length, 0);
});

test("concurrent calls cannot jointly exceed the daily cap", async () => {
  const ledger = new SpendLedger(null, { persist: false });
  ledger.add(960_000n);
  const s = fakeSigner();
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), { remote: fakeRemote({ amount: "30000" }), ledger, signerFactory: s.factory });
  const results = await Promise.all([b.handle(call(1)), b.handle(call(2))]);
  const paid = results.filter((r) => !r.result.isError).length;
  assert.equal(paid, 1);
  assert.equal(s.signed.length, 1);
});

test("failed settlement is not counted", async () => {
  const ledger = new SpendLedger(null, { persist: false });
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), { remote: fakeRemote({ settle: false }), ledger, signerFactory: fakeSigner().factory });
  const r = await b.handle(call());
  assert.equal(r.result.isError, true);
  assert.equal(ledger.spentToday(), 0n);
});

test("a payment supplied by the local client is stripped", async () => {
  const remote = fakeRemote();
  const b = new Bridge(cfg(), { remote, ledger: new SpendLedger(null, { persist: false }) });
  await b.handle(call(1, { _meta: { "x402/payment": { forged: true }, other: 1 } }));
  assert.equal(remote.calls[0].params._meta["x402/payment"], undefined);
  assert.equal(remote.calls[0].params._meta.other, 1);
});

test("signing failure does not leak key-looking strings", async () => {
  const b = new Bridge(cfg({ evmPrivateKey: "k" }), {
    remote: fakeRemote(),
    ledger: new SpendLedger(null, { persist: false }),
    signerFactory: async () => ({ sign: async () => { throw new Error("bad key 0x" + "ab".repeat(32)); } }),
  });
  const r = await b.handle(call());
  assert.equal(r.result.structuredContent.foxburrow.code, "signing_failed");
  assert.ok(!r.result.content[0].text.includes("abab"));
});
