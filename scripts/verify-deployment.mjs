#!/usr/bin/env node
// Compares a ColbyteBalance deployment with this source, using only the chain:
//   npm run verify-deployment -- --balance 0x… --tx 0x…
// 1. the chain id is 4663;
// 2. the creation transaction succeeded, created exactly --balance, and its input is the creation code of this source followed by four addresses;
// 3. the first one is the known USDG token, and the contract answers the same;
// 4. the code on the chain is what this creation input produces;
// 5. the limits and the signed fields are the ones written in this source.
// Then it prints the present owner, operator and payee. RPC: VERIFY_RPC_URL, or the official one. Exit code 0 only when all checks pass.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeFunctionResult, encodeFunctionData, keccak256, toBytes } from "viem";
import { rpc as official } from "./rhrpc.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), (all[i + 1] ?? "").toLowerCase()]] : acc), []));
const url = process.env.VERIFY_RPC_URL;
const rpc = url
  ? async (method, params = []) => {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error("the RPC refused the request");
      return r.result;
    }
  : official;
const { abi, bytecode, sha256 } = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url))).ColbyteBalance;
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const { balance = "", tx: hash = "" } = args;
if (!/^0x[0-9a-f]{40}$/.test(balance) || !/^0x[0-9a-f]{64}$/.test(hash)) {
  console.error("usage: npm run verify-deployment -- --balance 0x… --tx 0x…");
  process.exit(2);
}
let fails = 0;
const check = (name, ok, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};
const read = async (functionName) => decodeFunctionResult({ abi, functionName, data: await rpc("eth_call", [{ to: balance, data: encodeFunctionData({ abi, functionName }) }, "latest"]) });

const creation = bytecode.toLowerCase();
const sum = createHash("sha256").update(Buffer.from(creation.slice(2), "hex")).digest("hex");
check("creation code matches its recorded SHA-256", sum === sha256, sum);
check("chain id is 4663", Number(await rpc("eth_chainId", [])) === 4663);
const [tx, rc] = [await rpc("eth_getTransactionByHash", [hash]), await rpc("eth_getTransactionReceipt", [hash])];
check("creation transaction found and successful", Boolean(tx && rc?.status === "0x1"));
check("it created exactly --balance", rc?.contractAddress?.toLowerCase() === balance, rc?.contractAddress ?? "none");
const input = (tx?.input ?? "").toLowerCase();
const tail = input.slice(creation.length);
check("its input is this creation code and four addresses", input.startsWith(creation) && /^(0{24}[0-9a-f]{40}){4}$/.test(tail));
check("the token is USDG", `0x${tail.slice(24, 64)}` === USDG && (await read("USDG")).toLowerCase() === USDG);
const code = (await rpc("eth_getCode", [balance, "latest"])).toLowerCase();
const made = input ? (await rpc("eth_call", [{ from: tx.from, data: input }, "latest"])).toLowerCase() : "";
// EIP-712 keeps the contract's own address (20 bytes) and a hash made from it (32 bytes) in the code. A dry run gets another address.
let differ = code.length === made.length ? 0 : Infinity;
if (differ === 0) for (let i = 2; i < code.length; i += 2) if (code.slice(i, i + 2) !== made.slice(i, i + 2)) differ++;
check("the code on the chain is what this input makes, own address aside", code.length > 2 && differ <= 52 && code.includes(balance.slice(2)), `${(code.length - 2) / 2} bytes, ${differ} differ`);
check("limits: 25 USDG per wallet, 1,000 in all, 90 days", (await read("WALLET_CAP")) === 25_000_000n && (await read("TOTAL_CAP")) === 1_000_000_000n && Number(await read("MAX_BUDGET_LIFE")) === 90 * 86_400);
check("one hour to leave, one hour after a cancelled key", Number(await read("EXIT_DELAY")) === 3600 && Number(await read("CANCEL_WINDOW")) === 3600);
check("a signed budget names user, key, total, end, epoch, operator and payee", (await read("KEY_BUDGET_TYPEHASH")) === keccak256(toBytes("KeyBudget(address user,bytes32 keyHash,uint64 maxTotal,uint64 validUntil,uint32 epoch,address operator,address payee)")));
for (const n of ["owner", "operator", "payee", "depositsOpen"]) console.log(`info ${n} ${await read(n)}`);
console.log(fails ? `\n${fails} check(s) failed` : "\nall checks passed");
process.exit(fails ? 1 : 0);
