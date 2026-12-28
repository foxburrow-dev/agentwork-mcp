// Loads wallet keys and spend caps from the user's environment or a local config
// file outside any repository. Keys are never logged or returned.
import { readFileSync, statSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_REMOTE_URL } from "./version.js";

export const DEFAULT_MAX_PER_CALL_USD = "0.05";
export const DEFAULT_MAX_PER_DAY_USD = "1.00";

export function configDir(env = process.env) {
  if (env.FOXBURROW_CONFIG_DIR) return env.FOXBURROW_CONFIG_DIR;
  const base = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim() ? env.XDG_CONFIG_HOME : join(homedir(), ".config");
  return join(base, "foxburrow");
}

export function configPath(env = process.env) {
  return env.AGENTWORK_MCP_CONFIG || join(configDir(env), "agentwork-mcp.json");
}

export function statePath(env = process.env) {
  return join(configDir(env), "agentwork-mcp-spend.json");
}

/** Parse a USD decimal string into atomic USDC units (6 decimals). Throws on bad input. */
export function usdToAtomic(value) {
  const s = String(value).trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,6})?$/.test(s)) throw new Error(`Invalid USD amount: ${JSON.stringify(String(value))}`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
}

export function atomicToUsd(atomic) {
  const n = BigInt(atomic);
  const whole = n / 1_000_000n;
  const frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac.length ? `${whole}.${frac.padEnd(2, "0")}` : `${whole}.00`;
}

function readConfigFile(path) {
  if (!existsSync(path)) return { data: {}, exists: false, warnings: [] };
  const warnings = [];
  let mode = null;
  try {
    mode = statSync(path).mode & 0o777;
  } catch {}
  if (mode !== null && process.platform !== "win32" && (mode & 0o077) !== 0) {
    warnings.push(`Config file ${path} is readable by other users (mode ${mode.toString(8)}). Run: chmod 600 "${path}"`);
  }
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`Could not read config file ${path}: ${err.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`Config file ${path} must contain a JSON object`);
  return { data, exists: true, warnings };
}

function normaliseEvmKey(key) {
  if (key === undefined || key === null || key === "") return null;
  const s = String(key).trim();
  const hex = s.startsWith("0x") ? s : `0x${s}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new Error("The Base (EVM) private key is not a 32-byte hex string");
  return hex;
}

function normaliseAvmKey(key) {
  if (key === undefined || key === null || key === "") return null;
  const s = String(key).trim();
  let buf;
  try {
    buf = Buffer.from(s, "base64");
  } catch {
    buf = Buffer.alloc(0);
  }
  if (buf.length !== 64) throw new Error("The Algorand private key must be the base64-encoded 64-byte key (seed + public key)");
  return s;
}

/**
 * Returns the effective configuration. Environment variables win over the file.
 * The returned object holds secrets; never print it. Use describeConfig() instead.
 */
export function loadConfig(env = process.env) {
  const path = configPath(env);
  const file = readConfigFile(path);
  const d = file.data;
  const warnings = [...file.warnings];

  const evmRaw = env.AGENTWORK_EVM_PRIVATE_KEY ?? d.evmPrivateKey;
  const avmRaw = env.AGENTWORK_AVM_PRIVATE_KEY ?? d.avmPrivateKey;
  const evmPrivateKey = normaliseEvmKey(evmRaw);
  const avmPrivateKey = normaliseAvmKey(avmRaw);

  const perCall = env.AGENTWORK_MAX_USD_PER_CALL ?? d.maxUsdPerCall ?? DEFAULT_MAX_PER_CALL_USD;
  const perDay = env.AGENTWORK_MAX_USD_PER_DAY ?? d.maxUsdPerDay ?? DEFAULT_MAX_PER_DAY_USD;
  const preferred = String(env.AGENTWORK_PREFERRED_NETWORK ?? d.preferredNetwork ?? "base").toLowerCase();
  if (!["base", "algorand"].includes(preferred)) throw new Error('preferredNetwork must be "base" or "algorand"');

  const remoteUrl = env.AGENTWORK_MCP_URL || d.remoteUrl || DEFAULT_REMOTE_URL;
  const u = new URL(remoteUrl);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) {
    throw new Error("The remote MCP URL must use https");
  }

  return {
    configPath: path,
    configFileExists: file.exists,
    statePath: statePath(env),
    remoteUrl,
    evmPrivateKey,
    avmPrivateKey,
    evmKeySource: env.AGENTWORK_EVM_PRIVATE_KEY ? "environment" : d.evmPrivateKey ? "config file" : null,
    avmKeySource: env.AGENTWORK_AVM_PRIVATE_KEY ? "environment" : d.avmPrivateKey ? "config file" : null,
    maxPerCallAtomic: usdToAtomic(perCall),
    maxPerDayAtomic: usdToAtomic(perDay),
    preferredNetwork: preferred,
    algodUrl: env.AGENTWORK_ALGOD_URL || d.algodUrl || null,
    warnings,
  };
}

/** Safe, key-free summary for doctor and logs. */
export function describeConfig(cfg) {
  return {
    configPath: cfg.configPath,
    configFileExists: cfg.configFileExists,
    remoteUrl: cfg.remoteUrl,
    baseWallet: cfg.evmPrivateKey ? `configured (${cfg.evmKeySource})` : "not configured",
    algorandWallet: cfg.avmPrivateKey ? `configured (${cfg.avmKeySource})` : "not configured",
    paymentsEnabled: Boolean(cfg.evmPrivateKey || cfg.avmPrivateKey),
    maxUsdPerCall: atomicToUsd(cfg.maxPerCallAtomic),
    maxUsdPerDay: atomicToUsd(cfg.maxPerDayAtomic),
    preferredNetwork: cfg.preferredNetwork,
    warnings: cfg.warnings,
  };
}
