#!/usr/bin/env node
// Writes the SHA-256 of the node app and of the pinned Node.js build into public/node/start-node.sh. Run it after every change of the app.
//   node scripts/node-sums.mjs [--check]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const at = (p) => new URL(`../public/node/${p}`, import.meta.url);
const sh = readFileSync(at("start-node.sh"), "utf8");
const app = createHash("sha256").update(readFileSync(at("colbyte-node.mjs"))).digest("hex");
if (process.argv.includes("--check")) {
  const ok = sh.includes(`APP_SUM="${app}"`) && /NODE_SUM="[0-9a-f]{64}"/.test(sh);
  console.log(ok ? "PASS start-node.sh holds the sum of the node app" : "FAIL run: node scripts/node-sums.mjs");
  process.exit(ok ? 0 : 1);
}
const v = /NODE_V="(v[\d.]+)"/.exec(sh)[1];
const list = await (await fetch(`https://nodejs.org/dist/${v}/SHASUMS256.txt`)).text();
const node = new RegExp(`^([0-9a-f]{64})  node-${v}-linux-x64\\.tar\\.xz$`, "m").exec(list)[1];
writeFileSync(at("start-node.sh"), sh.replace(/NODE_SUM="[^"]*"/, `NODE_SUM="${node}"`).replace(/APP_SUM="[^"]*"/, `APP_SUM="${app}"`));
console.log(`node app ${app}\nNode.js  ${node}`);
