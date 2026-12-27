import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { USDG } from "../src/config/contracts.ts";
import { ERC20_ABI } from "../src/lib/balance.ts";

/* A local copy of Robinhood Chain for end-to-end runs: anvil forks the real chain, so the USDG in it is the real contract. Nothing here
   can reach mainnet: the keys are test keys and the only RPC used for writing is anvil on this computer. */
export const ANVIL = "http://127.0.0.1:7761";
const chain = { id: 4663, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [ANVIL] } } } as const;
export const key = (n: number) => keccak256(`0x${n.toString(16).padStart(64, "0")}`);
export const [OWNER, OPERATOR, PAYEE, ALICE] = [1, 2, 3, 4].map((n) => privateKeyToAccount(key(n)));
export const pub = createPublicClient({ chain, transport: http(ANVIL, { timeout: 60_000 }) });
export const wallet = (account: ReturnType<typeof privateKeyToAccount>) => createWalletClient({ account, chain, transport: http(ANVIL, { timeout: 60_000 }) });
export const rpc = (method: string, params: unknown[] = []) => pub.request({ method, params } as never) as Promise<unknown>;
export const { abi, bytecode } = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url), "utf8")).ColbyteBalance as { abi: readonly unknown[]; bytecode: Hex };
export const usdgOf = (a: string) => pub.readContract({ address: USDG, abi: ERC20_ABI, functionName: "balanceOf", args: [a as Hex] });

export async function startFork(kids: ChildProcess[]) {
  kids.push(spawn("node", ["scripts/fork-relay.mjs", "7762"], { stdio: "ignore" }));
  await new Promise((r) => setTimeout(r, 1500));
  kids.push(spawn(`${homedir()}/.foundry/bin/anvil`, ["--fork-url", "http://127.0.0.1:7762", "--port", "7761", "--chain-id", "4663", "--silent", "--prune-history", "200", "--accounts", "1"], { stdio: "ignore" }));
  for (let i = 0; ; i++) {
    if (await rpc("eth_chainId").catch(() => null)) break;
    if (i > 300) throw new Error("anvil did not start");
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const a of [OWNER, OPERATOR, PAYEE, ALICE]) await rpc("anvil_setBalance", [a.address, "0x16345785d8a0000"]);
}
/** Writes a USDG balance into the fork by finding the storage slot that balanceOf reads. */
export async function giveUsdg(to: Hex, amount: bigint) {
  const data = `0x70a08231${to.slice(2).toLowerCase().padStart(64, "0")}`;
  const list = (await rpc("eth_createAccessList", [{ to: USDG, data }, "latest"])) as { accessList: { address: Hex; storageKeys: Hex[] }[] };
  for (const { address, storageKeys } of list.accessList)
    for (const slot of storageKeys) {
      const old = (await rpc("eth_getStorageAt", [address, slot, "latest"])) as Hex;
      await rpc("anvil_setStorageAt", [address, slot, encodeAbiParameters([{ type: "uint256" }], [amount])]);
      if ((await usdgOf(to).catch(() => -1n)) === amount) return;
      await rpc("anvil_setStorageAt", [address, slot, old]);
    }
  throw new Error("no balance slot found");
}
export async function deployBank(): Promise<Hex> {
  const hash = await wallet(OWNER).deployContract({ abi, bytecode, args: [USDG, OWNER.address, OPERATOR.address, PAYEE.address] } as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  return r.contractAddress!;
}
export async function write(who: typeof OWNER, address: Hex, functionName: string, args: unknown[] = [], a: readonly unknown[] = abi) {
  const hash = await wallet(who).writeContract({ address, abi: a, functionName, args } as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  return r;
}
