import { encodeFunctionData, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { BALANCE_ABI, budgetArg } from "../src/lib/balance.ts";
import { LIMITS, PICO, SETTLE } from "../src/config/network.ts";
import { CHAIN } from "../src/config/brand.ts";
import { RpcError } from "./chain.ts";
import type { Ledger, Live } from "./ledger.ts";
import type { Snapshot } from "./chain.ts";

/*
 * Moves what was used from balances to the project, on chain. This is the only place that signs, and it can only build one kind of
 * transaction: settle() on the one balance contract. Totals are cumulative, so a repeated or lost transaction can never charge twice.
 */
const MAX_GAS = 300_000n;
const MAX_FEE = 5_000_000_000n;

/** The contract will not take this settlement, or not at a normal price. The fault lies with this key, not with the chain. */
export class Refused extends Error {}
type Look = { k: Live; snap: Snapshot; settled: number; amount: number; last: boolean; reserve: boolean };
class NoReceipt extends Error {}
const MINUTE = 60_000;
/** So many wallets without an answer, and the chain itself is asked whether it is there. */
const ASK_AFTER = 3;

export class Settler {
  ledger: Ledger;
  account: PrivateKeyAccount | null = null;
  held: () => boolean;
  running = false;
  day = 0;
  sent = 0;
  sentFor = new Map<string, number>();
  /** The same for the part that is kept for keys in their last hour. */
  lastSent = 0;
  lastFor = new Map<string, number>();
  /** Wallets that could not be read: how often in a row, and when to try again. */
  unread = new Map<string, { n: number; until: number }>();
  /** Keys that failed: how often in a row, and when to try again. */
  failed = new Map<string, { n: number; until: number }>();
  last: { at: number; ok: boolean; note: string } | null = null;
  timer: NodeJS.Timeout | null = null;

  constructor(ledger: Ledger, key: string | undefined, held: () => boolean) {
    this.ledger = ledger;
    this.held = held;
    if (key && /^0x[0-9a-fA-F]{64}$/.test(key)) this.account = privateKeyToAccount(key as Hex);
    // A new signature may be what a refused settlement was waiting for.
    ledger.onSigned = (hash) => this.failed.delete(hash);
  }
  start(everyMs = 60_000) {
    this.timer = setInterval(() => void this.round(), everyMs);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }
  /** The operator key fits the contract. Without that no paid request is taken, because it could not be settled. */
  async fits(): Promise<boolean> {
    if (!this.account) return false;
    return (await this.ledger.pair()).operator === this.account.address.toLowerCase();
  }

  /**
   * One pass over all keys with open use. Whatever goes wrong with one key or one wallet is its own affair: it waits longer each time and
   * the others go on. After several wallets without an answer the chain is asked for its block number and the store for the lease, which
   * no wallet can influence. Only when one of these fails too does the round end early.
   */
  async round(): Promise<number> {
    if (this.running || !this.held() || !this.account) return 0;
    this.running = true;
    const L = this.ledger;
    let done = 0;
    let refused = 0;
    let unreadable = 0;
    let gone = false;
    let silent = new Set<string>();
    const quiet = async (user: string) => {
      unreadable++;
      silent.add(user);
      if (silent.size < ASK_AFTER) return;
      silent = new Set();
      gone = await Promise.all([L.bank.chain.rpc("eth_blockNumber", []), L.store.get("lease")]).then(([block]) => block === null, () => true);
    };
    try {
      if (!(await this.fits())) {
        this.last = { at: Date.now(), ok: false, note: "operator key does not match the contract" };
        return 0;
      }
      await L.flush();
      const plan: { hash: string; amount: number; last: boolean }[] = [];
      for (const hash of await L.store.members("open")) {
        if (!this.held() || gone) break;
        if ((this.failed.get(hash)?.until ?? 0) > Date.now()) continue;
        let user = hash;
        try {
          user = (await L.key(hash))?.rec.budget.user ?? hash;
          if ((this.unread.get(user)?.until ?? 0) > Date.now()) continue;
          const l = await this.look(hash, MINUTE / 2);
          if (l) plan.push({ hash, amount: l.amount, last: l.last });
          this.unread.delete(user);
        } catch {
          const n = (this.unread.get(user)?.n ?? 0) + 1;
          this.unread.set(user, { n, until: Date.now() + Math.min(2, n) * MINUTE });
          await quiet(user);
        }
      }
      // What can be charged for less than an hour comes first; then the largest sums.
      plan.sort((a, b) => Number(b.last) - Number(a.last) || b.amount - a.amount);
      silent = new Set();
      let missing = 0;
      for (const { hash } of plan) {
        if (!this.held() || gone) break;
        const user = L.keys.get(hash)?.rec.budget.user;
        try {
          if (await this.one(hash)) {
            done++;
            this.done(hash);
          }
        } catch (e) {
          const mine = e instanceof Refused || (e instanceof RpcError && e.revert);
          const n = (this.failed.get(hash)?.n ?? 0) + 1;
          // A key the contract refuses waits up to half an hour, so that a wallet that is leaving is still tried within its hour.
          this.failed.set(hash, { n, until: Date.now() + (mine ? Math.min(30, 2 ** (n - 1)) : Math.min(2, n)) * MINUTE });
          if (mine) {
            refused++;
            if (user) L.refused.add(user);
          } else await quiet(user ?? hash);
          // Transactions that vanish are not a key's doing, and each one costs a minute of waiting.
          if (e instanceof NoReceipt && ++missing >= 2) gone = true;
        }
      }
      this.last = { at: Date.now(), ok: !gone, note: `${done} settled, ${refused} refused, ${unreadable} unreadable${gone ? ", the chain or the store did not answer" : ""}` };
    } catch {
      this.last = { at: Date.now(), ok: false, note: "round stopped, it runs again in a minute" };
    } finally {
      this.running = false;
    }
    return done;
  }

  /** What is open on a key and worth a transaction now, or null. A key with nothing left to settle comes off the list here. */
  async look(hash: string, maxAgeMs: number): Promise<Look | null> {
    const L = this.ledger;
    const k = await L.key(hash);
    if (!k) return null;
    const b = k.rec.budget;
    const snap = await L.snapshot(b.user, maxAgeMs);
    const on = snap.keys.get(hash);
    if (!on) return null;
    const pair = await L.pair();
    const now = Date.now() / 1000;
    const total = Math.min(b.maxTotal, Math.floor(k.used / PICO));
    const amount = Math.min(total - on.settled, snap.balance);
    const over = L.over(k, snap, now);
    if (over || amount <= 0) {
      // Nothing can be settled any more, or nothing is open. A later request puts the key back on the list.
      if (!k.running && !L.dirty.has(hash) && (over || k.used <= on.settled * PICO)) {
        await L.store.drop("open", hash);
        // A request may have come in while the list was written. Then the key belongs on it.
        if (k.running || L.dirty.has(hash)) await L.store.add("open", hash);
        this.done(hash);
      }
      return null;
    }
    // Signed for another operator or payee: it waits until its user signs again.
    if (b.operator !== pair.operator || b.payee !== pair.payee) return null;
    const first = Number((await L.store.get(`since:${hash}`)) ?? 0);
    if (!first) await L.store.set(`since:${hash}`, String(Date.now()));
    // The last hour in which this can be charged.
    const last = snap.exitAt > 0 || on.cancelledAt > 0 || now > b.validUntil - SETTLE.endMarginSec;
    const urgent = last || k.rec.stoppedAt || now > b.validUntil - 6 * 3_600 || (first && Date.now() - first > SETTLE.ageSec * 1000);
    // Many keys with a little each would reach the wallet's limit of open use before any of them is worth a transaction.
    const family = await L.family(b.user);
    const crowded = L.open(family, snap) >= (LIMITS.maxOpen * PICO - L.lost(family, snap)) / 2;
    if (amount < (crowded ? SETTLE.dust / 10 : SETTLE.dust) || (amount < SETTLE.threshold && !urgent && !crowded)) return null;

    const today = Math.floor(Date.now() / 86_400_000);
    if (today !== this.day) {
      [this.day, this.sent, this.lastSent] = [today, 0, 0];
      this.sentFor.clear();
      this.lastFor.clear();
    }
    // The transactions of a day are shared out, so that no wallet and no kind of settlement can take them all: small sums and
    // keys in their last hour use two thirds of the ordinary part at most. When that is gone, the latter have a part of their own.
    const ordinary = SETTLE.txPerDay - SETTLE.lastPerDay;
    const cap = amount >= SETTLE.threshold && !last ? ordinary : (ordinary * 2) / 3;
    const reserve = this.sent >= cap || (this.sentFor.get(b.user) ?? 0) >= SETTLE.txPerWallet;
    if (reserve && (!last || amount < SETTLE.lastMinimum || this.lastSent >= SETTLE.lastPerDay || (this.lastFor.get(b.user) ?? 0) >= SETTLE.lastPerWallet)) return null;
    return { k, snap, settled: on.settled, amount, last, reserve };
  }
  /** Nothing of this key can be refused any more. */
  done(hash: string) {
    const user = this.ledger.keys.get(hash)?.rec.budget.user;
    this.failed.delete(hash);
    if (user && ![...this.failed.keys()].some((h) => this.ledger.keys.get(h)?.rec.budget.user === user)) this.ledger.refused.delete(user);
  }

  async one(hash: string): Promise<boolean> {
    const L = this.ledger;
    const l = await this.look(hash, 0);
    if (!l) return false;
    const { budget: b, sig } = l.k.rec;
    const hashTx = await this.send(encodeFunctionData({ abi: BALANCE_ABI, functionName: "settle", args: [budgetArg(b), BigInt(l.settled + l.amount), sig] }));
    const counted = l.reserve ? this.lastFor : this.sentFor;
    if (l.reserve) this.lastSent++;
    else this.sent++;
    counted.set(b.user, (counted.get(b.user) ?? 0) + 1);
    for (let i = 0; i < this.receiptTries; i++) {
      const r = await L.bank.chain.rpc<{ status: string } | null>("eth_getTransactionReceipt", [hashTx]).catch(() => null);
      if (r) {
        if (r.status !== "0x1") throw new Refused("the settlement failed on the chain");
        await L.snapshot(b.user, 0);
        await L.store.del(`since:${hash}`);
        return true;
      }
      await new Promise((f) => setTimeout(f, 1_000));
    }
    // The next transaction takes the same number if this one never landed. Totals are cumulative, so whichever lands charges nothing twice.
    throw new NoReceipt("no receipt yet");
  }
  receiptTries = 60;

  async send(data: Hex): Promise<Hex> {
    const c = this.ledger.bank.chain;
    const from = this.account!.address;
    const tx = { from, to: this.ledger.bank.address, data };
    // A refusal by the contract is thrown here, before anything is signed.
    const gas = (BigInt(await c.rpc<string>("eth_estimateGas", [tx])) * 13n) / 10n;
    if (gas > MAX_GAS) throw new Refused("gas too high");
    const [nonce, block] = await Promise.all([c.rpc<string>("eth_getTransactionCount", [from, "latest"]), c.rpc<{ baseFeePerGas?: string }>("eth_getBlockByNumber", ["latest", false])]);
    const tip = 1_000_000n;
    const fee = BigInt(block.baseFeePerGas ?? "0x5f5e100") * 2n + tip;
    if (fee > MAX_FEE) throw new Error("fee too high");
    const raw = await this.account!.signTransaction({ type: "eip1559", chainId: CHAIN.id, to: tx.to, data, gas, nonce: Number(nonce), maxFeePerGas: fee, maxPriorityFeePerGas: tip, value: 0n });
    return c.rpc<Hex>("eth_sendRawTransaction", [raw]);
  }
}
