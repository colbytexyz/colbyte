#!/usr/bin/env node
// Makes a token for one machine: node scripts/new-node-token.mjs machine-a
// The token goes to that machine only. The line with the hash goes into COLBYTE_NODES of the gateway.
import { createHash, randomBytes } from "node:crypto";
const id = process.argv[2] ?? "";
if (!/^[a-z0-9-]{1,24}$/.test(id)) {
  console.error("usage: node scripts/new-node-token.mjs <name: a-z, 0-9, ->");
  process.exit(2);
}
const token = `cbn_${randomBytes(32).toString("base64url")}`;
console.log(`On the machine:  COLBYTE_NODE_TOKEN=${token}`);
console.log(`On the gateway:  add to COLBYTE_NODES  ${id}:${createHash("sha256").update(token).digest("hex")}`);
