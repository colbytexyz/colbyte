#!/usr/bin/env node
// Writes the explorer verification kit: forge's standard JSON input, the constructor arguments and VERIFY.txt. Needs Foundry.
//   node scripts/explorer-kit.mjs --out <folder> [--balance 0x… --owner 0x… --operator 0x… --payee 0x…]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeAbiParameters } from "viem";

const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
if (!a.out) {
  console.error("--out is needed");
  process.exit(2);
}
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
mkdirSync(a.out, { recursive: true });
const input = execFileSync("forge", ["verify-contract", `0x${"0".repeat(40)}`, "src/ColbyteBalance.sol:ColbyteBalance", "--show-standard-json-input"], { cwd: here("../contracts"), maxBuffer: 64 << 20 }).toString();
writeFileSync(`${a.out}/ColbyteBalance.json`, JSON.stringify(JSON.parse(input)));
const full = [a.owner, a.operator, a.payee].every((x) => /^0x[0-9a-fA-F]{40}$/.test(x ?? ""));
if (full) writeFileSync(`${a.out}/ColbyteBalance.args.txt`, encodeAbiParameters(Array(4).fill({ type: "address" }), ["0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", a.owner, a.operator, a.payee]).slice(2));
const { compiler, settings } = JSON.parse(readFileSync(here("../contracts/out/ColbyteBalance.sol/ColbyteBalance.json"), "utf8")).metadata;
writeFileSync(`${a.out}/VERIFY.txt`, `COLBYTE verification kit (Robinhood Chain 4663) for Blockscout
Compiler: v${compiler.version}
Optimizer: ${settings.optimizer.enabled ? "enabled" : "disabled"}, ${settings.optimizer.runs} runs${settings.viaIR ? ", via IR" : ""}; EVM version ${settings.evmVersion}

ColbyteBalance
  Address:              ${a.balance ?? "(after the deployment: run again with --balance --owner --operator --payee)"}
  Contract (file:name): src/ColbyteBalance.sol:ColbyteBalance
  Standard JSON input:  ColbyteBalance.json
  License:              MIT
  Constructor args:     ${full ? "ColbyteBalance.args.txt (128 bytes, ABI-encoded, no 0x)" : "(after the deployment)"}
`);
console.log(`kit written to ${a.out}`);
