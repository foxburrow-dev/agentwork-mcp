#!/usr/bin/env node
// Pre-release gate. Scans the working tree, the full git history, commit
// identities and the packed npm tarball for personal details and secrets.
// Exit 1 on any blocking hit. The live API sample place name is reported for manual review.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";

const ROOT = new URL("..", import.meta.url).pathname;
const EXPECTED_NAME = "Foxburrow";
const EXPECTED_EMAIL = "rookcomps@gmail.com";

// Patterns are assembled from pieces so this file does not match itself.
const j = (...p) => p.join("");
const BLOCK = [
  ["personal name", new RegExp(j("ly", "le"), "i")],
  ["family name", new RegExp(j("mus", "son"), "i")],
  ["employer acronym", new RegExp(j("\\bE", "ACH\\b"))],
  ["account handle", new RegExp(j("anony", "muss"), "i")],
  ["postcode", new RegExp(j("CO2", "\\s*7UG"), "i")],
  ["assistant mailbox", new RegExp(j("ly", "le", "-cos"), "i")],
  ["mail provider name", new RegExp(j("agent", "mail"), "i")],
  ["server hostname", new RegExp(j("\\bvps", "-?1\\b"), "i")],
  ["tailscale name", new RegExp(j("\\.ts", "\\.net\\b"), "i")],
  ["tailscale address", new RegExp(j("\\b100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\.\\d{1,3}\\.\\d{1,3}\\b"))],
  ["npm token", new RegExp(j("\\bnpm", "_[A-Za-z0-9]{20,}"))],
  ["github token", new RegExp(j("\\b(gh", "p_|github", "_pat_|gho", "_|ghu", "_|ghs", "_|ghr", "_)[A-Za-z0-9_]{16,}"))],
  ["private key block", new RegExp(j("-----BEGIN [A-Z ]*PRIV", "ATE KEY"))],
  ["hex private key", /(?<![0-9a-fA-Fx])(0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/],
  ["seed phrase field", new RegExp(j("\\b(mnemo", "nic|seed", " phrase)\\b\\s*[:=]\\s*[\"']?[a-z]+(\\s+[a-z]+){11,}"), "i")],
];
const REVIEW = [["place name", new RegExp(j("col", "chester"), "i")]];
const IPV4 = /(?:d{1,3}.){3}d{1,3}/g;

const SKIP_DIRS = new Set([".git", "node_modules"]);
const blocking = [];
const review = [];

function scanText(where, text) {
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const [label, re] of BLOCK) {
      if (label === "hex private key") {
        // Lockfile integrity hashes are base64 sha512, not keys; skip integrity lines.
        if (/"integrity"s*:/.test(line)) continue;
      }
      const m = re.exec(line);
      if (m) blocking.push(`${where}:${i + 1}: ${label}: ${redact(m[0])}`);
    }
    for (const [label, re] of REVIEW) {
      if (re.test(line)) review.push(`${where}:${i + 1}: ${label}`);
    }
    for (const ip of line.match(IPV4) || []) {
      const parts = ip.split(".").map(Number);
      if (parts.some((n) => n > 255)) continue;
      if (ip === "127.0.0.1" || ip === "0.0.0.0") continue;
      // Version-like strings (e.g. 1.2.3.4 in a lockfile) are rare; report for review.
      review.push(`${where}:${i + 1}: IPv4 address ${ip}`);
    }
  });
}

function redact(s) {
  return s.length > 12 ? s.slice(0, 6) + "..." : s;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (st.isFile()) out.push(p);
  }
  return out;
}

function isBinary(buf) {
  return buf.subarray(0, 8000).includes(0);
}

// 1. Working tree
const files = walk(ROOT);
for (const f of files) {
  const buf = readFileSync(f);
  const rel = relative(ROOT, f);
  if (/(^|\/)\.npmrc$/.test(rel)) blocking.push(`working tree: ${rel}: .npmrc must not be committed or shipped`);
  if (isBinary(buf)) continue;
  scanText(`working tree ${rel}`, buf.toString("utf8"));
}
console.log(`Working tree: scanned ${files.length} files`);

// 2. Git history and identities
let commits = 0;
try {
  const ids = execFileSync("git", ["log", "--all", "--format=%H%x09%an%x09%ae%x09%cn%x09%ce"], { cwd: ROOT, encoding: "utf8" }).trim();
  for (const line of ids ? ids.split("\n") : []) {
    const [h, an, ae, cn, ce] = line.split("\t");
    commits++;
    if (an !== EXPECTED_NAME || ae !== EXPECTED_EMAIL) blocking.push(`commit ${h.slice(0, 8)}: author ${an} <${ae}> is not ${EXPECTED_NAME} <${EXPECTED_EMAIL}>`);
    if (cn !== EXPECTED_NAME || ce !== EXPECTED_EMAIL) blocking.push(`commit ${h.slice(0, 8)}: committer ${cn} <${ce}> is not ${EXPECTED_NAME} <${EXPECTED_EMAIL}>`);
  }
  const patches = execFileSync("git", ["log", "--all", "-p", "--format=commit %H"], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  scanText("git history", patches);
  const msgs = execFileSync("git", ["log", "--all", "--format=%B"], { cwd: ROOT, encoding: "utf8" });
  scanText("git commit messages", msgs);
} catch (err) {
  blocking.push(`git history could not be read: ${err.message}`);
}
console.log(`Git history: scanned ${commits} commits (patches, messages, authors, committers)`);

// 3. npm tarball
const tmp = mkdtempSync(join(tmpdir(), "foxburrow-pack-"));
let packed = 0;
try {
  const out = execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", tmp], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, npm_config_dry_run: "false" } });
  const info = JSON.parse(out)[0];
  const tgz = join(tmp, info.filename);
  execFileSync("tar", ["-xzf", tgz, "-C", tmp]);
  const packedFiles = walk(join(tmp, "package"));
  packed = packedFiles.length;
  for (const f of packedFiles) {
    const buf = readFileSync(f);
    if (isBinary(buf)) continue;
    scanText(`npm tarball ${relative(join(tmp, "package"), f)}`, buf.toString("utf8"));
  }
  console.log(`npm tarball: ${info.filename}, ${info.size} bytes packed, ${info.unpackedSize} bytes unpacked, ${packed} files`);
  for (const f of info.files) console.log(`  ${f.path}`);
} catch (err) {
  blocking.push(`npm pack failed: ${err.message}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (review.length) {
  console.log(`\nManual review (${review.length}):`);
  for (const r of review) console.log("  " + r);
}
if (blocking.length) {
  console.log(`\nBLOCKED (${blocking.length}):`);
  for (const b of blocking) console.log("  " + b);
  process.exit(1);
}
console.log("\ncheck:release PASSED: no blocking personal details, secrets or unexpected commit identities found.");
