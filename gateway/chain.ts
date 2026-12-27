import { decodeFunctionResult, encodeFunctionData, type Hex } from "viem";
import { BALANCE_ABI, budgetArg, type KeyBudget } from "../src/lib/balance.ts";

/* JSON-RPC against Robinhood Chain. No upstream text is ever passed on: it can carry a provider's address or key. */

const PUBLIC = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com", "https://robinhood.drpc.org"];
export class RpcError extends Error {
  revert: boolean;
  data: string | null;
  constructor(message: string, revert = false, data: string | null = null) {
    super(message);
    this.revert = revert;
    this.data = data;
  }
}
const isLocal = (u: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(u);
const HEX = /^0x([0-9a-fA-F]{2})*$/;

export class Chain {
  urls: string[];
  constructor(own?: string) {
    // A local chain is used alone, never mixed with mainnet answers.
    this.urls = own && isLocal(own) ? [own] : [own, ...PUBLIC].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
  }
  async post(body: unknown, only?: string): Promise<unknown> {
    for (const url of only ? [only] : this.urls) {
      try {
        const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(isLocal(url) ? 45_000 : 9_000) });
        if (!r.ok) continue;
        const text = await r.text();
        if (text.length > 2_000_000) continue;
        const json = JSON.parse(text) as { error?: { code?: number; message?: string; data?: unknown } };
        const e = !Array.isArray(json) ? json.error : null;
        // A real answer or a real revert ends the search; a busy or refusing endpoint does not.
        if (e && e.code !== 3) continue;
        return json;
      } catch {
        // next endpoint
      }
    }
    throw new RpcError("The chain could not be reached.");
  }
  async rpc<T>(method: string, params: unknown[]): Promise<T> {
    const j = (await this.post({ jsonrpc: "2.0", id: 1, method, params })) as { result?: T; error?: { data?: unknown } };
    if (j.error) {
      const d = j.error.data;
      throw new RpcError("execution reverted", true, typeof d === "string" && d.length <= 4_096 && HEX.test(d) ? d : null);
    }
    return j.result as T;
  }
  /** All answers or an error; a missing answer is never read as a value. */
  async batch(calls: { method: string; params: unknown[] }[]): Promise<unknown[]> {
    const j = (await this.post(calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })))) as { id: number; result?: unknown; error?: unknown }[];
    if (!Array.isArray(j)) throw new RpcError("The chain could not be reached.");
    const out: unknown[] = new Array(calls.length).fill(undefined);
    for (const e of j) if (typeof e.id === "number" && !e.error) out[e.id] = e.result;
    if (out.some((x) => x === undefined || x === null)) throw new RpcError("The chain answered only part of the question.");
    return out;
  }
}

export type Pair = { operator: Hex; payee: Hex };
export type Snapshot = { balance: number; exitAt: number; epoch: number; keys: Map<string, { settled: number; cancelledAt: number }>; at: number };

/** Questions in one call to the chain. */
const PIECE = 40;

/** Reads of the balance contract the gateway needs. */
export class Bank {
  chain: Chain;
  address: Hex;
  constructor(chain: Chain, address: string) {
    this.chain = chain;
    this.address = address.toLowerCase() as Hex;
  }
  call(data: Hex, extra = {}) {
    return { method: "eth_call", params: [{ to: this.address, data, ...extra }, "latest"] };
  }
  async pair(): Promise<Pair & { depositsOpen: boolean }> {
    const names = ["operator", "payee", "depositsOpen"] as const;
    const r = await this.chain.batch(names.map((functionName) => this.call(encodeFunctionData({ abi: BALANCE_ABI, functionName }))));
    const v = names.map((functionName, i) => decodeFunctionResult({ abi: BALANCE_ABI, functionName, data: r[i] as Hex }));
    return { operator: String(v[0]).toLowerCase() as Hex, payee: String(v[1]).toLowerCase() as Hex, depositsOpen: v[2] === true };
  }
  /**
   * In pieces of a bounded size. The account is read last: when something is settled in between, the balance is already lower and the
   * key still looks unpaid, so the wallet can spend less for a moment, never more.
   */
  async snapshot(user: Hex, hashes: string[]): Promise<Snapshot> {
    const calls = [
      ...hashes.map((h) => this.call(encodeFunctionData({ abi: BALANCE_ABI, functionName: "keyOf", args: [user, h as Hex] }))),
      this.call(encodeFunctionData({ abi: BALANCE_ABI, functionName: "accountOf", args: [user] })),
    ];
    const r: unknown[] = [];
    for (let i = 0; i < calls.length; i += PIECE) r.push(...(await this.chain.batch(calls.slice(i, i + PIECE))));
    const a = decodeFunctionResult({ abi: BALANCE_ABI, functionName: "accountOf", data: r.at(-1) as Hex });
    const keys = new Map(
      hashes.map((h, i) => {
        const k = decodeFunctionResult({ abi: BALANCE_ABI, functionName: "keyOf", data: r[i] as Hex });
        return [h, { settled: Number(k.settled), cancelledAt: Number(k.cancelledAt) }] as const;
      }),
    );
    return { balance: Number(a.balance), exitAt: Number(a.exitAt), epoch: a.epoch, keys, at: Date.now() };
  }
  /** Asks the contract itself whether it would accept this budget. Null = yes, otherwise the revert data. */
  async refusal(b: KeyBudget, sig: Hex): Promise<string | null> {
    try {
      await this.chain.rpc("eth_call", [{ to: this.address, data: encodeFunctionData({ abi: BALANCE_ABI, functionName: "checkBudget", args: [budgetArg(b), sig] }) }, "latest"]);
      return null;
    } catch (e) {
      if (e instanceof RpcError && e.revert) return e.data ?? "0x";
      throw e;
    }
  }
}
