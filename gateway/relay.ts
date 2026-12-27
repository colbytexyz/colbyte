import { USDG } from "../src/config/contracts.ts";
import type { Chain } from "./chain.ts";
import { RpcError } from "./chain.ts";

/*
 * Read relay for this site's own pages, so that a visitor's browser talks to this site only. It serves the balance contract, the three
 * USDG functions a deposit needs, receipts, balances and fees. A signed transaction never passes here: it leaves through the wallet.
 */
const COST: Record<string, number> = { eth_call: 2, eth_estimateGas: 6, eth_getTransactionReceipt: 1, eth_blockNumber: 1, eth_getBalance: 1, eth_chainId: 1, eth_gasPrice: 1, eth_getBlockByNumber: 1 };
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
type Call = { id?: unknown; method?: unknown; params?: unknown };

/** Checks a batch without any I/O; returns its price and the calls as they may be sent, or why not. */
export function checkCalls(body: unknown, bank: string): { units: number; calls: { method: string; params: unknown[] }[] } | string {
  const list = (Array.isArray(body) ? body : [body]) as Call[];
  if (!list.length || list.length > 12) return "Between 1 and 12 calls per request.";
  let units = 0;
  const calls: { method: string; params: unknown[] }[] = [];
  for (const c of list) {
    if (typeof c !== "object" || c === null || typeof c.method !== "string" || !Object.hasOwn(COST, c.method)) return "Method not served.";
    const p = c.params ?? [];
    if (!Array.isArray(p)) return "params must be an array.";
    let params: unknown[] = p;
    if (c.method === "eth_call" || c.method === "eth_estimateGas") {
      const tx = p[0] as Record<string, unknown> | undefined;
      if (typeof tx !== "object" || tx === null || p.length > 2 || (p[1] !== undefined && p[1] !== "latest")) return "Unsupported call shape.";
      if (Object.keys(tx).some((k) => !["from", "to", "data"].includes(k))) return "Unsupported call field.";
      const { from, to, data } = tx;
      if (from !== undefined && !(typeof from === "string" && ADDRESS.test(from))) return "Bad sender.";
      if (typeof to !== "string" || typeof data !== "string" || !/^0x([0-9a-fA-F]{2}){4,1000}$/.test(data)) return "Bad target or data.";
      const target = to.toLowerCase();
      const ok = (bank && target === bank.toLowerCase()) || (target === USDG.toLowerCase() && /^0x(70a08231|dd62ed3e|095ea7b3)/i.test(data));
      if (!ok) return "This address is not one this site reads.";
      params = [{ ...tx, gas: "0x2dc6c0" }, "latest"];
    } else if (c.method === "eth_getBlockByNumber") {
      if (p.length !== 2 || p[0] !== "latest" || p[1] !== false) return "Only the latest block header is served.";
    } else if (c.method === "eth_getTransactionReceipt") {
      if (p.length !== 1 || typeof p[0] !== "string" || !HASH.test(p[0])) return "A transaction hash is needed.";
    } else if (c.method === "eth_getBalance") {
      if (p.length !== 2 || typeof p[0] !== "string" || !ADDRESS.test(p[0]) || p[1] !== "latest") return "An address is needed.";
    } else if (p.length) return "Unexpected params.";
    units += COST[c.method];
    calls.push({ method: c.method, params });
  }
  return { units, calls };
}

export async function answerCalls(body: unknown, calls: { method: string; params: unknown[] }[], chain: Chain): Promise<unknown> {
  const one = async (c: { method: string; params: unknown[] }, id: unknown) => {
    try {
      return { jsonrpc: "2.0", id, result: await chain.rpc(c.method, c.params) };
    } catch (e) {
      if (e instanceof RpcError && e.revert) return { jsonrpc: "2.0", id, error: { code: 3, message: "execution reverted", ...(e.data ? { data: e.data } : {}) } };
      return { jsonrpc: "2.0", id, error: { code: -32000, message: "The chain could not be reached." } };
    }
  };
  const idOf = (c: Call) => (typeof c.id === "number" || typeof c.id === "string" ? c.id : null);
  return Array.isArray(body) ? Promise.all(calls.map((c, i) => one(c, idOf(body[i] as Call)))) : one(calls[0], idOf(body as Call));
}
