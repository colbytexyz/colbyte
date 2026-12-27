#!/usr/bin/env node
// Local HTTP door to the official Robinhood Chain RPC for fork tests (some networks answer its hostname with a wrong address).
// Sends a few requests at a time and waits when the RPC says "too many requests".
//   node scripts/fork-relay.mjs [port]
import http from "node:http";
import { rpcRaw } from "./rhrpc.mjs";
const port = Number(process.argv[2] ?? 7762);
const waiting = [];
let free = 3;
const enter = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const leave = () => (waiting.length ? waiting.shift()() : free++);
http.createServer(async (q, r) => {
  const c = [];
  for await (const b of q) c.push(b);
  await enter();
  try {
    let out = "";
    for (let i = 0; i < 8; i++) {
      out = await rpcRaw(Buffer.concat(c).toString());
      if (!/"code":\s*429|too many requests|error code: 1015/i.test(out.slice(0, 400))) break;
      await new Promise((f) => setTimeout(f, 1000 * (i + 1)));
    }
    r.setHeader("content-type", "application/json");
    r.end(out);
  } catch {
    r.statusCode = 502;
    r.end("{}");
  } finally {
    leave();
  }
}).listen(port, "127.0.0.1", () => console.log(`relay on ${port}`));
