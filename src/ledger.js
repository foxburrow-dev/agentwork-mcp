// Daily spend ledger. Stores only amounts and dates, never keys.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { dirname } from "node:path";

export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export class SpendLedger {
  constructor(path, { persist = true } = {}) {
    this.path = path;
    this.persist = persist && Boolean(path);
    this.memory = {};
    this.chain = Promise.resolve();
  }

  read() {
    if (!this.persist) return { ...this.memory };
    if (!existsSync(this.path)) return {};
    try {
      const data = JSON.parse(readFileSync(this.path, "utf8"));
      return data && typeof data === "object" && data.days ? data.days : {};
    } catch {
      return {};
    }
  }

  write(days) {
    if (!this.persist) {
      this.memory = days;
      return;
    }
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ days }, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, this.path);
  }

  spentToday(now = new Date()) {
    const days = this.read();
    return BigInt(days[utcDay(now)]?.spentAtomic ?? "0");
  }

  /** Serialise ledger updates so concurrent calls cannot both pass the daily cap. */
  withLock(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  add(amountAtomic, now = new Date()) {
    const days = this.read();
    const day = utcDay(now);
    const prev = BigInt(days[day]?.spentAtomic ?? "0");
    days[day] = { spentAtomic: (prev + BigInt(amountAtomic)).toString(), calls: (days[day]?.calls ?? 0) + 1 };
    // Keep the last 35 days only.
    const keys = Object.keys(days).sort();
    while (keys.length > 35) delete days[keys.shift()];
    this.write(days);
  }
}
