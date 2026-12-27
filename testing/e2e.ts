import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import type { Hex } from "viem";
import { App } from "../gateway/app.ts";
import { memoryStore } from "../gateway/store.ts";
import { USDG } from "../src/config/contracts.ts";
import { TEST_MODEL, costPico } from "../src/config/network.ts";
import { ERC20_ABI, budgetTypedData, type KeyBudget } from "../src/lib/balance.ts";
import { ALICE, ANVIL, OPERATOR, OWNER, PAYEE, deployBank, giveUsdg, key, pub, rpc, startFork, usdgOf, write, abi } from "./fork.ts";

/*
 * End to end on this computer: three real node apps with a tiny model on the processor, the real gateway, and a fork of Robinhood Chain with
 * the real USDG.   node testing/e2e.ts   (needs Foundry; downloads the engine and a 145 MB test model once into COLBYTE_E2E_DATA)
 */
const data = process.env.COLBYTE_E2E_DATA ?? "";
if (!data) throw new Error("COLBYTE_E2E_DATA must name a folder for the downloads");
mkdirSync(data, { recursive: true });
const kids: ChildProcess[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, f: () => boolean | Promise<boolean>, ms = 60_000) => {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error(`waited too long for: ${what}`);
    await sleep(100);
  }
};
let n = 0;
const began = Date.now();
const steps: { at: number; text: string }[] = [];
const step = (s: string) => {
  steps.push({ at: Math.round((Date.now() - began) / 1000), text: s });
  console.log(`PASS ${++n}. ${s}`);
};
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
// Not the port of `npm start`, so that both can run.
const PORT = Number(process.env.COLBYTE_E2E_PORT || 7763);
const URL_ = `http://127.0.0.1:${PORT}`;
const tokens = Object.fromEntries(["machine-a", "machine-b", "machine-c"].map((id) => [id, `cbn_${randomBytes(32).toString("base64url")}`]));
const logs: Record<string, string> = {};
function startNode(id: string) {
  const p = spawn("node", ["public/node/colbyte-node.mjs"], { env: { PATH: process.env.PATH, HOME: process.env.HOME, COLBYTE_NODE_TOKEN: tokens[id], COLBYTE_GATEWAY: `ws://127.0.0.1:${PORT}/node`, COLBYTE_DATA: data, COLBYTE_MODEL: "tiny", COLBYTE_CPU: "1", COLBYTE_SLOTS: "2", COLBYTE_THREADS: "2" } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [p.stdout, p.stderr]) s!.on("data", (d) => (logs[id] = (logs[id] ?? "") + d));
  kids.push(p);
  return p;
}
const CANARY = "canary-amber-falcon-4921";
const lines: string[] = [];
const store = memoryStore();
let app: App | null = null;
try {
  await startFork(kids);
  const bank = await deployBank();
  assert.equal(await pub.readContract({ address: bank, abi, functionName: "depositsOpen" } as never), false);
  await write(OWNER, bank, "setDepositsOpen", [true]);
  await giveUsdg(ALICE.address, 30_000_000n);
  step("fork runs, ColbyteBalance deployed, deposits opened by the owner, test wallet holds 30 USDG of the real contract");

  app = new App({ store, nodes: Object.entries(tokens).map(([id, t]) => ({ id, tokenHash: sha(t) })), bank, rpcUrl: ANVIL, operatorKey: key(2), model: TEST_MODEL, localTest: true, probeEveryMs: 5_000, freshMs: 300, log: (l) => lines.push(l) });
  await app.start(PORT, "127.0.0.1");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const net = async () => (await app!.network()) as any;
  assert.deepEqual((await net()).machines, []);
  step("no machine yet: the list is empty");

  const a = startNode("machine-a");
  await until("machine-a", async () => (await net()).online === 1, 400_000);
  const nodes: Record<string, ChildProcess> = { "machine-a": a, "machine-b": startNode("machine-b"), "machine-c": startNode("machine-c") };
  await until("three machines", async () => (await net()).machines.filter((m: any) => m.online && m.last?.ok).length === 3, 120_000); // eslint-disable-line @typescript-eslint/no-explicit-any
  step(`three machines online, each measured with a real request (${(await net()).machines.map((m: any) => `${m.id} first word ${m.last.firstMs} ms`).join(", ")})`); // eslint-disable-line @typescript-eslint/no-explicit-any

  // ---- money in, key, budget
  await write(ALICE, USDG, "approve", [bank, 20_000_000n], ERC20_ABI);
  await write(ALICE, bank, "deposit", [20_000_000n]);
  const secret = `cb_${randomBytes(32).toString("base64url")}`;
  const hash = `0x${sha(secret)}` as Hex;
  const low = (x: string) => x.toLowerCase() as Hex;
  const now = Number((await pub.getBlock()).timestamp);
  const budget: KeyBudget = { user: low(ALICE.address), keyHash: hash, maxTotal: 60_000, validUntil: now + 30 * 86_400, epoch: 0, operator: low(OPERATOR.address), payee: low(PAYEE.address) };
  const register = async (b: KeyBudget) => fetch(`${URL_}/api/keys`, { method: "POST", body: JSON.stringify({ budget: b, signature: await ALICE.signTypedData(budgetTypedData(b, bank) as never) }) });
  const reg = await register(budget);
  assert.equal(reg.status, 200, await reg.text());
  step("20 USDG deposited; a key with a signed budget of 0.06 USDG is accepted by the contract and the gateway");

  const ask = (body: object = {}) => fetch(`${URL_}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify({ model: TEST_MODEL.id, messages: [{ role: "user", content: `Say something about rivers. ${CANARY}` }], max_tokens: 24, ...body }) });
  const seen = new Set<string>();
  let bill = 0;
  for (let i = 0; i < 4; i++) {
    const all = await Promise.all([ask(), ask(), ask()]);
    for (const r of all) {
      assert.equal(r.status, 200);
      seen.add(r.headers.get("x-colbyte-machine")!);
      const j = (await r.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      assert.ok(j.choices[0].message.content.length > 0);
      bill += costPico(j.usage.prompt_tokens, j.usage.completion_tokens);
    }
  }
  assert.equal(seen.size, 3);
  assert.equal(app.ledger!.keys.get(hash)!.used, bill);
  step(`12 paid answers from all three machines; the key was billed exactly the reported tokens (${(bill / 1e12).toFixed(8)} USDG)`);

  const stream = await (await ask({ stream: true, stream_options: { include_usage: true } })).text();
  assert.match(stream, /data: \[DONE\]/);
  step("streaming answer in the OpenAI form");

  const plain = "Name three rivers.";
  const one = await ask({ messages: [{ role: "user", content: plain }], max_tokens: 40, seed: 1 });
  const said = (await one.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const sample = { prompt: plain, text: said.choices[0].message.content as string, machine: one.headers.get("x-colbyte-machine"), usage: said.usage };

  // ---- a machine disappears while requests run
  let stopKilling = false;
  const results: number[] = [];
  const load = Promise.all([1, 2, 3].map(async () => {
    while (!stopKilling) results.push((await ask({ max_tokens: 4 })).status);
  }));
  await sleep(700);
  nodes["machine-b"].kill("SIGKILL");
  await sleep(2_500);
  stopKilling = true;
  await load;
  const state = await net();
  assert.equal(state.online, 2);
  const broken = results.filter((s) => s !== 200).length;
  assert.ok(results.length > 20 && broken <= 2, `${broken} of ${results.length} not answered`);
  step(`one machine killed under load: ${results.length} requests, ${broken} not answered, the other two went on`);

  // Freeze a machine (it stays connected but says nothing): the request has to move before the first word.
  nodes["machine-a"].kill("SIGSTOP");
  app.nodes.firstTokenMs = 1_500;
  app.nodes.history.get("machine-a")!.last.at(-1)!.firstMs = 0;
  const moved = await ask();
  assert.equal(moved.status, 200);
  assert.equal(moved.headers.get("x-colbyte-machine"), "machine-c");
  assert.equal(app.nodes.on.get("machine-a")!.bad, 1, "machine-a was asked first and did not answer");
  nodes["machine-a"].kill("SIGCONT");
  step("a frozen machine was asked first; the request moved to another machine before the first word");
  startNode("machine-b");
  await until("machine-b to come back", async () => (await net()).online === 3, 60_000);
  assert.match(logs["machine-b"], /ending the engine of an earlier start/);
  const engines = spawnSync("ps", ["-axo", "command="], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.startsWith(data) && l.includes("llama-server"));
  assert.equal(engines.length, 3, "the engine of the killed app must not keep the memory of the card");
  step("the killed machine was started again, ended its old engine, and came back by itself");

  // ---- the budget
  const live = app.ledger!.keys.get(hash)!;
  const real = live.used;
  live.used = 60_000 * 1e6 - costPico(10, 5);
  const over = await ask();
  assert.equal(over.status, 402);
  assert.equal(((await over.json()) as any).error.code, "budget_exceeded"); // eslint-disable-line @typescript-eslint/no-explicit-any
  step("a request that could pass the budget is refused with 402 before any machine sees it");

  // ---- settling on chain. Tiny test answers cost far less than a cent, so the use is lifted to a sum worth settling.
  live.used = Math.max(real, 55_500 * 1e6);
  app.ledger!.dirty.add(hash);
  assert.equal(await app.settler!.round(), 1);
  const at = (await pub.readContract({ address: bank, abi, functionName: "accountOf", args: [ALICE.address] } as never)) as { balance: bigint };
  assert.equal(at.balance, 20_000_000n - 55_500n);
  assert.equal(await app.settler!.round(), 0, "a second round finds nothing");
  await write(OWNER, bank, "collect");
  assert.equal(await usdgOf(PAYEE.address), 55_500n);
  step("the gateway settled 0.0555 USDG on chain with the signed budget, a second round charged nothing, the payee collected it");

  // ---- the operator cannot pass the signature
  const { budgetArg } = await import("../src/lib/balance.ts");
  await assert.rejects(write(OPERATOR, bank, "settle", [budgetArg(budget), 60_001n, app.ledger!.keys.get(hash)!.rec.sig]));
  step("the operator itself cannot settle one unit more than the signed budget");

  // ---- raise the budget, then leave
  const raised = await register({ ...budget, maxTotal: 200_000 });
  assert.equal(raised.status, 200);
  await write(ALICE, bank, "requestExit");
  await sleep(400);
  assert.equal(((await (await ask()).json()) as any).error.code, "exit_pending"); // eslint-disable-line @typescript-eslint/no-explicit-any
  await assert.rejects(write(ALICE, bank, "exit", [ALICE.address]));
  await rpc("evm_increaseTime", [3_600]);
  await rpc("evm_mine");
  await write(ALICE, bank, "exit", [ALICE.address]);
  assert.equal(await usdgOf(ALICE.address), 30_000_000n - 55_500n);
  assert.equal(await usdgOf(bank), 0n);
  step("budget raised; withdrawal asked, keys paused, refused before the hour, then every remaining unit came back");

  // ---- free tries and privacy
  const free = await fetch(`${URL_}/api/try`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: CANARY }] }) });
  assert.match(await free.text(), /\[DONE\]/);
  const kept = [...store.data].flat().join("\n") + lines.join("\n") + Object.values(logs).join("\n");
  for (const s of [CANARY, secret, ...Object.values(tokens)]) assert.equal(kept.includes(s), false);
  step("a free try works; the test phrase, the key and the machine tokens are in no log and not in the store");

  if (process.env.COLBYTE_E2E_RECORD) {
    const files = [...readdirSync("gateway").filter((f) => f.endsWith(".ts") && !/test/.test(f)).map((f) => `gateway/${f}`), "public/node/colbyte-node.mjs", "src/config/network.ts", "contracts/src/ColbyteBalance.sol", "testing/e2e.ts"];
    const kept = { requests: results.length, notAnswered: broken };
    writeFileSync(process.env.COLBYTE_E2E_RECORD, `${JSON.stringify({
      label: "Recorded run on one computer with a tiny test model. Not live.",
      date: new Date(began).toISOString(),
      seconds: Math.round((Date.now() - began) / 1000),
      machine: { cpu: cpus()[0].model, system: `${platform() === "darwin" ? "macOS" : platform()} (${platform()} ${release()}, ${arch()})`, memoryGB: Math.round(totalmem() / 2 ** 30), node: process.versions.node, graphicsCard: "not used" },
      engine: "llama.cpp b13368",
      model: { name: "SmolLM2-135M-Instruct Q8_0", sha256: TEST_MODEL.sha256, note: "135 million parameters, only for this test. The network is built for another, larger model." },
      chain: "a local copy of Robinhood Chain made with anvil; no transaction was sent to the real chain",
      killedUnderLoad: kept,
      passed: n,
      steps,
      sampleAnswer: { prompt: sample.prompt, text: sample.text, machine: sample.machine, usage: sample.usage },
      sources: Object.fromEntries(files.map((f) => [f, sha(readFileSync(f))])),
      repeat: "COLBYTE_E2E_DATA=/path/to/a/folder npm run test:e2e",
    }, null, 1)}\n`);
  }
  console.log(`\n${n} of ${n} passed`);
} catch (e) {
  console.error("FAIL", e);
  for (const [k, v] of Object.entries(logs)) console.error(`--- ${k}\n${v.slice(-600)}`);
  process.exitCode = 1;
} finally {
  await app?.stop(500);
  for (const k of kids) k.kill("SIGTERM");
  await sleep(1_800);
  for (const k of kids) k.kill("SIGKILL");
  process.exit();
}
