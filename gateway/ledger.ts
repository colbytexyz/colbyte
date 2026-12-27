import { createHash } from "node:crypto";
import { decodeErrorResult, type Hex } from "viem";
import { BALANCE_ABI, REFUSALS, budgetTypedData, gatewayTypedData, parseBudget, type KeyBudget } from "../src/lib/balance.ts";
import { LIMITS, PICO, SETTLE } from "../src/config/network.ts";
import type { Bank, Pair, Snapshot } from "./chain.ts";
import { normalSignature, signedBy } from "./sign.ts";
import type { Store } from "./store.ts";

/*
 * Keys, budgets and what each key has used.
 *
 * The key itself is made in the browser; only its SHA-256 arrives here. What a key has used is one ever-growing total in pico-USDG.
 * This process is the only writer (see Lease), so it keeps totals in memory and writes the whole total after each request: writing the
 * same total twice changes nothing.
 *
 * When it is not certain that a request could be written down, the request is refused: every one writes to the store before it goes to a
 * machine, and one failed write closes the paid API until everything is written. Only a request that was already running can end up unbilled.
 *
 * A request sets its highest possible cost aside before it is sent, for its key and for its wallet. Whatever happens at the same time,
 * a key cannot pass its budget and a wallet cannot pass its balance.
 */
export type KeyRecord = { hash: Hex; budget: KeyBudget; sig: Hex; createdAt: number; stoppedAt: number | null };
/** `seen`: what the chain said last about this key. */
export type Live = { rec: KeyRecord; used: number; held: number; running: number; seen?: { settled: number; cancelledAt: number } };
export type Deny = { status: number; code: string; message: string };
const deny = (status: number, code: string, message: string): Deny => ({ status, code, message });
const BUSY = deny(503, "store_unavailable", "Budgets cannot be checked right now. Nothing was charged. Try again in a minute.");

const NOT_OWN = "This is not a signature of the wallet's own key for this budget. Contract wallets, such as a multisig, cannot sign a budget here.";

export const hashKey = (secret: string): Hex => `0x${createHash("sha256").update(secret).digest("hex")}`;

export class Ledger {
  store: Store;
  bank: Bank;
  keys = new Map<string, Live>();
  users = new Map<string, Set<string>>();
  snaps = new Map<string, Snapshot>();
  reading = new Map<string, Promise<Snapshot>>();
  /** Totals the store has not taken yet. */
  dirty = new Set<string>();
  /** The last write failed. Until all totals are written no new request is taken. */
  unsure = false;
  /** Keys with a total nobody has written, kept while another server holds the lease. */
  kept = new Map<string, Live>();
  /** Goes up when the lease is lost: whatever was read before that may be old. */
  era = 0;
  /** Wallets whose use the contract refused to settle. Their keys are paused until a settlement works. */
  refused = new Set<string>();
  pairNow: (Pair & { depositsOpen: boolean; at: number }) | null = null;
  pairReading: Promise<Pair> | null = null;
  timer: NodeJS.Timeout | null = null;
  /** Called when a key got a new signature. */
  onSigned: (hash: string) => void = () => {};
  freshMs: number;
  /** False when another server holds the lease: then nothing may be written. */
  mayWrite: () => boolean = () => true;

  constructor(store: Store, bank: Bank, freshMs = 20_000) {
    this.store = store;
    this.bank = bank;
    this.freshMs = freshMs;
  }
  start() {
    this.timer = setInterval(() => void this.flush(), 2_000);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }
  /**
   * Called when the lease is lost: what we hold in memory is no longer the truth. A key with a running request or an unwritten total is
   * kept. When it is loaded again the larger total counts, so nothing is lost by a short break and nothing is ever charged twice.
   */
  forget() {
    for (const [h, k] of this.keys) if (k.running || this.dirty.has(h)) this.kept.set(h, k);
    this.era++;
    this.keys.clear();
    this.users.clear();
    this.snaps.clear();
    this.dirty.clear();
  }

  // ---------------------------------------------------------------------------------------------- loading

  async key(hash: string): Promise<Live | null> {
    const hit = this.keys.get(hash);
    if (hit) return hit;
    const era = this.era;
    const [raw, used] = await this.store.mget([`key:${hash}`, `use:${hash}`]);
    if (era !== this.era) throw new Error("the lease changed while reading");
    if (!raw) return null;
    // Another request may have loaded it meanwhile; there must be one object per key.
    const again = this.keys.get(hash);
    if (again) return again;
    const stored = Number(used ?? 0);
    if (!Number.isSafeInteger(stored)) throw new Error("a stored total is not a number");
    const rec = JSON.parse(raw) as KeyRecord;
    const live: Live = this.kept.get(hash) ?? { rec, used: stored, held: 0, running: 0 };
    live.rec = { ...rec, stoppedAt: rec.stoppedAt ?? live.rec.stoppedAt };
    live.used = Math.max(live.used, stored);
    if (live.used > stored) this.dirty.add(hash);
    this.kept.delete(hash);
    this.keys.set(hash, live);
    return live;
  }
  /** Every key of a wallet, loaded: needed to know what the wallet still owes. */
  async family(user: string): Promise<Live[]> {
    let set = this.users.get(user);
    if (!set) {
      const era = this.era;
      const list = await this.store.members(`user:${user}`);
      if (era !== this.era) throw new Error("the lease changed while reading");
      set = this.users.get(user) ?? new Set(list);
      this.users.set(user, set);
    }
    const all = await Promise.all([...set].map((h) => this.key(h)));
    return all.filter((k): k is Live => k !== null);
  }
  pair(): Promise<Pair> {
    if (this.pairNow && Date.now() - this.pairNow.at < 60_000) return Promise.resolve(this.pairNow);
    this.pairReading ??= this.bank.pair().then((p) => (this.pairNow = { ...p, at: Date.now() })).finally(() => (this.pairReading = null));
    return this.pairReading;
  }
  snapshot(user: Hex, maxAgeMs = this.freshMs): Promise<Snapshot> {
    const hit = this.snaps.get(user);
    if (hit && Date.now() - hit.at < maxAgeMs) return Promise.resolve(hit);
    const going = this.reading.get(user);
    if (going) return going;
    const p = (async () => {
      const family = await this.family(user);
      // A stopped key that is paid for can never change again, so it is not asked for again.
      const closed = (k: Live) => k.rec.stoppedAt !== null && !k.running && k.seen !== undefined && k.used <= k.seen.settled * PICO;
      const s = await this.bank.snapshot(user, family.filter((k) => !closed(k)).map((k) => k.rec.hash));
      for (const k of family) {
        const now = s.keys.get(k.rec.hash);
        if (now) k.seen = now;
        else if (k.seen) s.keys.set(k.rec.hash, k.seen);
      }
      // The chain knows what was settled even when the store lost it.
      for (const k of family) {
        const settled = (s.keys.get(k.rec.hash)?.settled ?? 0) * PICO;
        if (settled > k.used) {
          k.used = settled;
          if (this.keys.get(k.rec.hash) === k) this.dirty.add(k.rec.hash);
        }
      }
      this.snaps.set(user, s);
      return s;
    })().finally(() => this.reading.delete(user));
    this.reading.set(user, p);
    return p;
  }

  // ---------------------------------------------------------------------------------------------- registering

  async register(raw: unknown, sigRaw: unknown): Promise<KeyRecord | Deny> {
    const b = parseBudget(raw);
    const sig = typeof sigRaw === "string" ? normalSignature(sigRaw) : null;
    if (!b || typeof sigRaw !== "string") return deny(400, "bad_budget", "The budget or its signature is incomplete.");
    if (b.maxTotal < LIMITS.minBudget || b.maxTotal > LIMITS.maxBudget) return deny(400, "bad_budget", "A budget must be between 0.01 and 100 USDG.");
    if (b.validUntil < Date.now() / 1000 + 86_400) return deny(400, "bad_budget", "A budget must run for a day at least.");
    if (!sig || !(await signedBy(b.user, this.typed(b), sig))) return deny(400, "bad_signature", NOT_OWN);
    // The contract is the judge: signature, operator, payee, epoch, end and cancellation.
    const data = await this.bank.refusal(b, sig);
    if (data) return deny(400, "budget_refused", explain(data));
    const snap = await this.bank.snapshot(b.user, [b.keyHash]);
    if (snap.balance < LIMITS.minBalance) return deny(402, "no_balance", "Put at least 0.10 USDG into the contract first.");
    if (snap.exitAt) return deny(409, "exit_pending", "A withdrawal is waiting. Cancel it before you use a key.");
    if (snap.keys.get(b.keyHash)!.cancelledAt) return deny(409, "key_stopped", "This key was cancelled in the contract.");

    // One change at a time per wallet and per key, so that two at once cannot both read the old state and the later one win.
    return this.alone(`user:${b.user}`, () => this.alone(`key:${b.keyHash}`, () => this.save(b, sig, snap)));
  }
  queues = new Map<string, Promise<unknown>>();
  async alone<T>(name: string, work: () => Promise<T>): Promise<T> {
    const before = this.queues.get(name);
    const mine = (before ?? Promise.resolve()).then(work, work);
    const settled = mine.catch(() => {});
    this.queues.set(name, settled);
    try {
      return await mine;
    } finally {
      if (this.queues.get(name) === settled) this.queues.delete(name);
    }
  }
  async save(b: KeyBudget, sig: Hex, snap: Snapshot): Promise<KeyRecord | Deny> {
    const family = await this.family(b.user);
    const old = await this.key(b.keyHash);
    // The list of the wallet comes first and is written again every time. If the second write fails, the list names a key that does not
    // exist yet, which is harmless. The other way round a key would work whose use nobody counts against the balance.
    const list = async () => {
      if (!this.mayWrite()) throw new Error("another server took over");
      await this.store.add(`user:${b.user}`, b.keyHash);
      this.users.get(b.user)?.add(b.keyHash);
    };
    if (old) {
      if (old.rec.budget.user !== b.user) return deny(409, "key_taken", "This key belongs to another wallet.");
      const stopped = deny(409, "key_stopped", "This key was stopped. Make a new one.");
      if (old.rec.stoppedAt) return stopped;
      // Nothing new, and the key is complete: nothing to write.
      if (family.includes(old) && old.rec.sig === sig && JSON.stringify(old.rec.budget) === JSON.stringify(b)) return old.rec;
      if (b.maxTotal < old.rec.budget.maxTotal) return deny(409, "budget_lower", "A budget can only be raised, because the earlier signature stays valid. To spend less, stop this key and make a new one.");
      await list();
      // A stop counts at once and does not wait for its turn, so it is looked for after each wait. Its own write comes after this one.
      if (old.rec.stoppedAt) return stopped;
      const rec = { ...old.rec, budget: b, sig };
      await this.store.set(`key:${b.keyHash}`, JSON.stringify(rec));
      old.rec = { ...rec, stoppedAt: old.rec.stoppedAt };
      if (old.rec.stoppedAt) return stopped;
      // Use the old signature could not cover any more can be settled with this one.
      if (old.used) this.dirty.add(b.keyHash);
      this.onSigned(b.keyHash);
      return old.rec;
    }
    if (family.filter((k) => !k.rec.stoppedAt).length >= LIMITS.keysPerWallet) return deny(409, "too_many_keys", `A wallet can have ${LIMITS.keysPerWallet} active keys.`);
    if (family.length >= LIMITS.keysEver) return deny(409, "too_many_keys", `A wallet can have ${LIMITS.keysEver} keys in all, stopped ones included. Use another wallet.`);
    const rec: KeyRecord = { hash: b.keyHash, budget: b, sig, createdAt: Date.now(), stoppedAt: null };
    await list();
    await this.store.set(`key:${b.keyHash}`, JSON.stringify(rec));
    // Read back, not assumed: a total from before may still be there.
    const live = await this.key(b.keyHash);
    if (!live) throw new Error("the key was not kept");
    const settled = snap.keys.get(b.keyHash)!.settled * PICO;
    if (settled > live.used) {
      live.used = settled;
      this.dirty.add(b.keyHash);
    }
    this.snaps.delete(b.user);
    this.onSigned(b.keyHash);
    return rec;
  }

  async stopKey(live: Live) {
    // In memory first: the key must not work for another moment, also when the store is slow.
    const { hash } = live.rec;
    const at = live.rec.stoppedAt ?? Date.now();
    live.rec = { ...live.rec, stoppedAt: at };
    await this.alone(`key:${hash}`, async () => {
      // After a change of the lease there may be a newer object for this key.
      const now = (await this.key(hash)) ?? live;
      now.rec = { ...now.rec, stoppedAt: now.rec.stoppedAt ?? at };
      await this.store.set(`key:${hash}`, JSON.stringify(now.rec));
    });
  }
  async stopBySignature(user: Hex, hash: Hex, sig: string): Promise<KeyRecord | Deny> {
    const live = await this.key(hash);
    if (!live || live.rec.budget.user !== user) return deny(404, "no_key", "No such key for this wallet.");
    if (!(await signedBy(user, gatewayTypedData("StopKey", { user, keyHash: hash }), sig))) return deny(401, "bad_signature", "The signature does not match.");
    await this.stopKey(live);
    return live.rec;
  }
  async listFor(user: Hex, issuedAt: number, sig: string) {
    const age = Date.now() / 1000 - issuedAt;
    if (!Number.isSafeInteger(issuedAt) || age > 43_200 || age < -120) return deny(401, "expired", "Sign again to see your keys.");
    if (!(await signedBy(user, gatewayTypedData("ReadKeys", { user, issuedAt }), sig))) return deny(401, "bad_signature", "The signature does not match.");
    const family = await this.family(user);
    const snap = await this.snapshot(user);
    return { account: { balance: snap.balance, exitAt: snap.exitAt, openMicro: Math.ceil(this.open(family, snap) / PICO) }, keys: family.map((k) => this.view(k, snap)).sort((a, b) => b.createdAt - a.createdAt) };
  }
  view(k: Live, snap: Snapshot) {
    const c = snap.keys.get(k.rec.hash);
    const b = k.rec.budget;
    return {
      hash: k.rec.hash,
      createdAt: k.rec.createdAt,
      budget: b.maxTotal,
      used: Math.ceil(k.used / PICO),
      settled: c?.settled ?? 0,
      validUntil: b.validUntil,
      status: k.rec.stoppedAt || c?.cancelledAt ? "stopped" : b.epoch !== snap.epoch ? "withdrawn" : Date.now() / 1000 > b.validUntil - SETTLE.endMarginSec ? "ended" : k.used >= b.maxTotal * PICO ? "spent" : "active",
    };
  }
  /** The contract would not settle this key any more, whatever was used. */
  over(k: Live, snap: Snapshot, now = Date.now() / 1000) {
    const c = snap.keys.get(k.rec.hash);
    const b = k.rec.budget;
    return b.epoch !== snap.epoch || now > b.validUntil || Boolean(c?.cancelledAt && now >= c.cancelledAt + 3_600) || Boolean(snap.exitAt && now >= snap.exitAt);
  }
  /** Used and not settled, over all keys of a wallet that can still be settled, in pico. */
  open(family: Live[], snap: Snapshot) {
    return family.reduce((s, k) => s + (this.over(k, snap) ? 0 : Math.max(0, k.used - (snap.keys.get(k.rec.hash)?.settled ?? 0) * PICO)), 0);
  }

  /** Used, not settled, and out of reach by now: no contract call can charge it unless the user signs that key again. */
  lost(family: Live[], snap: Snapshot) {
    return family.reduce((s, k) => s + (this.over(k, snap) ? Math.max(0, k.used - (snap.keys.get(k.rec.hash)?.settled ?? 0) * PICO) : 0), 0);
  }

  // ---------------------------------------------------------------------------------------------- spending

  /** Sets `max` pico aside, or says why not. The caller must call `finish` exactly once. */
  async reserve(secret: string, max: number): Promise<{ live: Live; finish: (cost: number) => void } | Deny> {
    if (this.unsure || !this.mayWrite()) return BUSY;
    const era = this.era;
    const wrong = deny(401, "invalid_api_key", "This key is not known here, or it was stopped.");
    if (!/^cb_[A-Za-z0-9_-]{43}$/.test(secret)) return wrong;
    let live: Live | null;
    let family: Live[];
    let snap: Snapshot;
    let pair: Pair;
    try {
      live = await this.key(hashKey(secret));
      if (!live) return wrong;
      family = await this.family(live.rec.budget.user);
      [snap, pair] = await Promise.all([this.snapshot(live.rec.budget.user), this.pair()]);
      if (!snap.keys.has(live.rec.hash)) snap = await this.snapshot(live.rec.budget.user, 0);
      // Put on the list of keys to settle before a machine sees the request. This is also the proof that the store takes writes right now.
      await this.store.add("open", live.rec.hash);
    } catch {
      return BUSY;
    }
    // From here on nothing waits, so two requests can never both see the same free budget.
    if (this.unsure || era !== this.era || !this.mayWrite()) return BUSY;
    if (!family.includes(live) || !snap.keys.has(live.rec.hash)) return deny(409, "key_incomplete", "This key was only saved in part. Sign its budget again on the key page.");
    const b = live.rec.budget;
    if (live.rec.stoppedAt || snap.keys.get(live.rec.hash)?.cancelledAt) return wrong;
    if (snap.exitAt) return deny(402, "exit_pending", "A withdrawal is waiting for this wallet, so its keys are paused.");
    if (b.epoch !== snap.epoch) return deny(402, "budget_ended", "The balance was withdrawn. Sign a new budget for this key.");
    if (b.operator !== pair.operator || b.payee !== pair.payee) return deny(402, "budget_ended", "The operator changed. Sign a new budget for this key.");
    if (Date.now() / 1000 > b.validUntil - SETTLE.endMarginSec) return deny(402, "budget_ended", "The budget of this key has run out of time. Sign a new one.");
    if (live.running >= LIMITS.perKey) return deny(429, "too_many_requests", `A key can have ${LIMITS.perKey} requests at once.`);
    if (family.reduce((s, k) => s + k.running, 0) >= LIMITS.perWallet) return deny(429, "too_many_requests", `A wallet can have ${LIMITS.perWallet} requests at once, over all its keys.`);
    if (live.used + live.held + max > b.maxTotal * PICO) return deny(402, "budget_exceeded", "This request could cost more than what is left in the key's budget. Lower max_tokens or raise the budget.");
    const heldByWallet = family.reduce((s, k) => s + k.held, 0);
    const open = this.open(family, snap) + heldByWallet + max;
    if (open > snap.balance * PICO) return deny(402, "balance_too_low", "This request could cost more than the balance that is left. Add USDG or lower max_tokens.");
    if (this.refused.has(b.user)) return deny(402, "settlement_refused", "The contract refused to settle earlier use of this wallet, so its keys are paused. This is tried again by itself.");
    // Use that got away stays on the account of its wallet. Otherwise a wallet could let one key after another run out unpaid.
    const lost = this.lost(family, snap);
    if (lost + heldByWallet + max > LIMITS.maxOpen * PICO) return deny(402, "unpaid_use", "Earlier use of this wallet was never paid, and its budgets have ended. Sign a new budget for those keys, or use another wallet. Your balance stays yours to withdraw.");
    if (open + lost > LIMITS.maxOpen * PICO) return deny(429, "settling_behind", "Earlier use of this wallet has to be settled first. That happens about once a minute. Try again shortly.");
    live.held += max;
    live.running++;
    const l = live;
    let over = false;
    return {
      live: l,
      finish: (cost) => {
        if (over) return;
        over = true;
        l.held -= max;
        l.running--;
        const c = Math.min(max, Math.max(0, Math.trunc(cost)));
        if (!c) return;
        l.used += c;
        if (this.keys.get(l.rec.hash) === l) {
          this.dirty.add(l.rec.hash);
          void this.flush();
        } else this.kept.set(l.rec.hash, l);
      },
    };
  }

  flushing: Promise<void> | null = null;
  /** Writes every total the store does not have. Also picks up the ones kept from before a lost lease. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if ((!this.dirty.size && !this.kept.size && !this.unsure) || !this.mayWrite()) return Promise.resolve();
    this.flushing = (async () => {
      try {
        for (const h of [...this.kept.keys()]) if (!(await this.key(h))) this.kept.delete(h);
        for (const h of [...this.dirty]) {
          const k = this.keys.get(h);
          if (!k) {
            this.dirty.delete(h);
            continue;
          }
          if (!this.mayWrite()) return;
          const total = k.used;
          await this.store.add("open", h);
          await this.store.set(`use:${h}`, String(total));
          if (k.used === total) this.dirty.delete(h);
        }
        // Nothing left to write says nothing about the store, so ask it.
        if (this.unsure) await this.store.get("lease");
        this.unsure = false;
      } catch {
        this.unsure = true;
      }
    })().finally(() => {
      this.flushing = null;
      if (this.dirty.size && !this.unsure) setTimeout(() => void this.flush(), 50);
    });
    return this.flushing;
  }
  typed(b: KeyBudget) {
    return budgetTypedData(b, this.bank.address);
  }
}

export function explain(data: string): string {
  try {
    const { errorName } = decodeErrorResult({ abi: BALANCE_ABI, data: data as Hex });
    return REFUSALS[errorName] ?? `The contract refused: ${errorName}.`;
  } catch {
    return "The contract refused this budget.";
  }
}
