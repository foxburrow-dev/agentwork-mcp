import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePayment, extractPaymentRequired, BASE_NETWORK, ALGORAND_NETWORK, BASE_USDC } from "../src/payment.js";
import { usdToAtomic, atomicToUsd, loadConfig } from "../src/config.js";
import { SpendLedger } from "../src/ledger.js";

const pr = (amount, extra = []) => ({
  x402Version: 2,
  accepts: [
    { scheme: "exact", network: BASE_NETWORK, amount, asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x0000000000000000000000000000000000000001" },
    { scheme: "exact", network: ALGORAND_NETWORK, amount, asset: "31566704", payTo: "A" },
    ...extra,
  ],
});

const cfg = (over = {}) => ({ evmPrivateKey: "x", avmPrivateKey: null, maxPerCallAtomic: 50_000n, maxPerDayAtomic: 1_000_000n, preferredNetwork: "base", ...over });

test("USD parsing", () => {
  assert.equal(usdToAtomic("0.05"), 50_000n);
  assert.equal(usdToAtomic("$1.00"), 1_000_000n);
  assert.equal(usdToAtomic("0.003"), 3_000n);
  assert.equal(atomicToUsd(3000n), "0.003");
  assert.throws(() => usdToAtomic("abc"));
  assert.throws(() => usdToAtomic("-1"));
});

test("defaults are $0.05 per call and $1.00 per day", () => {
  const c = loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-test-none" });
  assert.equal(c.maxPerCallAtomic, 50_000n);
  assert.equal(c.maxPerDayAtomic, 1_000_000n);
  assert.equal(c.evmPrivateKey, null);
});

test("under both caps is allowed on Base", () => {
  const d = choosePayment(pr("3000"), cfg());
  assert.equal(d.ok, true);
  assert.equal(d.accept.network, BASE_NETWORK);
});

test("exactly the per-call cap is allowed", () => {
  assert.equal(choosePayment(pr("50000"), cfg()).ok, true);
});

test("over the per-call cap is refused", () => {
  const d = choosePayment(pr("50001"), cfg());
  assert.equal(d.ok, false);
  assert.equal(d.code, "over_per_call_cap");
  const full = choosePayment(pr("300000"), cfg());
  assert.equal(full.code, "over_per_call_cap");
});

test("daily cap counts earlier spend", () => {
  assert.equal(choosePayment(pr("10000"), cfg(), { spentTodayAtomic: 990_000n }).ok, true);
  const d = choosePayment(pr("10001"), cfg(), { spentTodayAtomic: 990_000n });
  assert.equal(d.ok, false);
  assert.equal(d.code, "over_daily_cap");
});

test("daily cap counts in-flight reservations", () => {
  const d = choosePayment(pr("20000"), cfg(), { spentTodayAtomic: 970_000n, reservedAtomic: 20_000n });
  assert.equal(d.code, "over_daily_cap");
});

test("Algorand is used when only an Algorand wallet exists", () => {
  const d = choosePayment(pr("3000"), cfg({ evmPrivateKey: null, avmPrivateKey: "y" }));
  assert.equal(d.ok, true);
  assert.equal(d.accept.network, ALGORAND_NETWORK);
});

test("preferred network algorand is honoured when both wallets exist", () => {
  const d = choosePayment(pr("3000"), cfg({ avmPrivateKey: "y", preferredNetwork: "algorand" }));
  assert.equal(d.accept.network, ALGORAND_NETWORK);
});

test("no wallet for the offered network is refused", () => {
  const onlyBase = { x402Version: 2, accepts: [pr("3000").accepts[0]] };
  const d = choosePayment(onlyBase, cfg({ evmPrivateKey: null, avmPrivateKey: "y" }));
  assert.equal(d.code, "no_matching_wallet");
});

test("non-USDC or unknown networks are never paid", () => {
  const evil = { x402Version: 2, accepts: [{ scheme: "exact", network: BASE_NETWORK, amount: "1000", asset: "0xdead", payTo: "0x1" }] };
  assert.equal(choosePayment(evil, cfg()).code, "unsupported_offer");
  const other = { x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:1", amount: "1000", asset: BASE_USDC, payTo: "0x1" }] };
  assert.equal(choosePayment(other, cfg()).code, "unsupported_offer");
});

test("invalid amounts are refused", () => {
  assert.equal(choosePayment(pr("0"), cfg()).code, "bad_amount");
  assert.equal(choosePayment(pr("1.5"), cfg()).code, "bad_amount");
});

test("payment required is detected in structuredContent and in text", () => {
  assert.ok(extractPaymentRequired({ isError: true, structuredContent: pr("3000") }));
  assert.ok(extractPaymentRequired({ isError: true, content: [{ type: "text", text: JSON.stringify(pr("3000")) }] }));
  assert.equal(extractPaymentRequired({ content: [{ type: "text", text: "{\"ok\":true}" }] }), null);
  assert.equal(extractPaymentRequired({ content: [{ type: "text", text: "hello" }] }), null);
});

test("ledger tracks spend per UTC day in memory", () => {
  const l = new SpendLedger(null, { persist: false });
  assert.equal(l.spentToday(), 0n);
  l.add(3000n);
  l.add(2000n);
  assert.equal(l.spentToday(), 5000n);
  const tomorrow = new Date(Date.now() + 86_400_000);
  assert.equal(l.spentToday(tomorrow), 0n);
});
