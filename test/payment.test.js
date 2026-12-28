// Offline signing with throwaway keys. Nothing is submitted, so nothing is spent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { generatePrivateKey } from "viem/accounts";
import { loadConfig } from "../src/config.js";
import { createPaymentSigner, choosePayment, BASE_NETWORK, ALGORAND_NETWORK } from "../src/payment.js";

const offer = {
  x402Version: 2,
  resource: { url: "https://api.agentwork.run/v1/web/fetch" },
  accepts: [
    { scheme: "exact", network: BASE_NETWORK, amount: "3000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x1cfC6489bC9703a2A49715b8a746D8c6075F3A80", maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" } },
    { scheme: "exact", network: ALGORAND_NETWORK, amount: "3000", asset: "31566704", payTo: "PFHYLVHX77ANNQVF67LK6EVYB34D5VDIUOWLOL5SX367M366DBLOQQAOCA", maxTimeoutSeconds: 300, extra: { feePayer: "ZMFK2OI7ZBD2U27ISERZC4S6LKM6WMFJPZQ4MYNJDZ2VNBNMBA67RA22AA" } },
  ],
};

test("Base: signs an x402 v2 exact payment locally", async () => {
  const cfg = loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_EVM_PRIVATE_KEY: generatePrivateKey() });
  const d = choosePayment(offer, cfg);
  assert.equal(d.accept.network, BASE_NETWORK);
  const signer = await createPaymentSigner(cfg);
  const p = await signer.sign(offer, d.accept);
  assert.equal(p.x402Version, 2);
  assert.equal(p.accepted.network, BASE_NETWORK);
  assert.equal(p.accepted.amount, "3000");
  assert.match(p.payload.signature, /^0x[0-9a-f]+$/i);
  assert.equal(p.payload.authorization.value, "3000");
});

test("Algorand: signs a payment group locally", async () => {
  let nacl;
  try {
    nacl = (await import("tweetnacl")).default;
  } catch {
    return; // optional transitive dependency not present
  }
  const key = Buffer.from(nacl.sign.keyPair.fromSeed(randomBytes(32)).secretKey).toString("base64");
  const cfg = loadConfig({ FOXBURROW_CONFIG_DIR: "/tmp/fb-none", AGENTWORK_AVM_PRIVATE_KEY: key });
  const d = choosePayment(offer, cfg);
  assert.equal(d.accept.network, ALGORAND_NETWORK);
  const signer = await createPaymentSigner(cfg);
  const p = await signer.sign(offer, d.accept);
  assert.equal(p.accepted.network, ALGORAND_NETWORK);
  assert.ok(Array.isArray(p.payload.paymentGroup) && p.payload.paymentGroup.length >= 1);
});
