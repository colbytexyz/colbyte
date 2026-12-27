import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, test } from "node:test";
import { FREE, LIMITS, MODEL as REAL, PRICE, costPico } from "../src/config/network.ts";
import { RULES } from "../src/config/contracts.ts";
import { callerOf } from "./ip.ts";
import { parseNodes } from "./nodes.ts";
import { checkCalls } from "./relay.ts";
import { parseChat, promptCeiling } from "./request.ts";
import { normalSignature } from "./sign.ts";
import { Lease, memoryStore } from "./store.ts";
import { CONTRACT, FakeBank, FakeNode, OPERATOR, USER, budgetFor, chat, newKey, sha, startApp, until, wait } from "./testkit.ts";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const cleanup: (() => unknown)[] = [];
after(async () => {
  for (const f of cleanup) await f();
});
const boot = async (...a: Parameters<typeof startApp>) => {
  const x = await startApp(...a);
  cleanup.push(() => x.app.stop(100));
  return x;
};
const node = (...a: ConstructorParameters<typeof FakeNode>) => {
  const n = new FakeNode(...a);
  cleanup.push(() => n.close());
  return n;
};
const quick = { firstTokenMs: 150, stallMs: 150, queueWaitMs: 300 };
/** An app with a funded wallet and one registered key. */
async function paid(max = 1_000_000, bank = new FakeBank(), o: Parameters<typeof startApp>[0] = {}) {
  const x = await boot({ bank_: bank, limits: quick, ...o });
  const key = newKey();
  const r = await fetch(`${x.url}/api/keys`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(await budgetFor(key, max)) });
  assert.equal(r.status, 200);
  return { ...x, key, bank, hash: `0x${sha(key)}` };
}

describe("requests", () => {
  const ok = (x: object) => parseChat({ model: REAL.id, messages: [{ role: "user", content: "hi" }], ...x }) as Any;
  test("a plain request is read, with a short system message of our own", () => {
    const p = ok({ max_tokens: 9, temperature: 0.5, stream: true, stop: "x", user: "ignored" });
    assert.deepEqual(p.job.messages[0].role, "system");
    assert.equal(p.job.max_tokens, 9);
    assert.deepEqual(p.job.stop, ["x"]);
    assert.equal("user" in p.job, false);
  });
  test("what is not supported is refused by name", () => {
    for (const x of [{ tools: [] }, { n: 2 }, { response_format: { type: "json_object" } }, { max_tokens: LIMITS.maxTokens + 1 }, { max_tokens: 0 }, { max_tokens: 1.5 }, { temperature: 3 }, { stream: "yes" }, { messages: [] }, { messages: [{ role: "tool", content: "x" }] }, { messages: [{ role: "user", content: [{ type: "image_url" }] }] }, { messages: [{ role: "assistant", content: "x" }] }, { stop: [""] }]) assert.equal(ok(x).status, 400, JSON.stringify(x));
    assert.equal(ok({ model: "gpt" }).status, 404);
    for (const x of [null, 3, [], "x"]) assert.equal((parseChat(x) as Any).status, 400);
  });
  test("the token ceiling is never below the byte length", () => {
    assert.ok(promptCeiling([{ role: "user", content: "é".repeat(100) }]) >= 200);
    assert.equal(promptCeiling([{ role: "user", content: "x".repeat(90_000) }]), REAL.context);
  });
  test("prices are whole numbers and match the contract page", () => {
    assert.equal(costPico(1_000_000, 0), PRICE.input * 1e6);
    const sol = readFileSync(new URL("../contracts/src/ColbyteBalance.sol", import.meta.url), "utf8");
    assert.match(sol, new RegExp(`WALLET_CAP = ${RULES.walletCap}e6;`));
    assert.match(sol, /TOTAL_CAP = 1_000e6;/);
    assert.match(sol, /EXIT_DELAY = 1 hours;/);
    assert.match(sol, /CANCEL_WINDOW = 1 hours;/);
    assert.match(sol, new RegExp(`MAX_BUDGET_LIFE = ${RULES.maxBudgetDays} days;`));
  });
});

describe("small parts", () => {
  test("addresses are grouped by /64 and /24", () => {
    assert.deepEqual(callerOf("::ffff:1.2.3.4"), { key: "1.2.3.4", block: "1.2.3.0/24" });
    assert.equal(callerOf("2001:db8:1:2:3:4:5:6").key, callerOf("2001:db8:1:2::9").key);
    assert.notEqual(callerOf("2001:db8:1:3::9").key, callerOf("2001:db8:1:2::9").key);
    assert.equal(callerOf("nonsense").key, "unknown");
  });
  test("node list", () => {
    assert.equal(parseNodes(`a:${"0".repeat(64)}, b:${"1".repeat(64)}`).length, 2);
    for (const bad of ["a:123", "A:" + "0".repeat(64), `a:${"0".repeat(64)},a:${"0".repeat(64)}`]) assert.throws(() => parseNodes(bad));
    assert.deepEqual(parseNodes(undefined), []);
  });
  test("every form of a wallet signature becomes the one the contract takes", async () => {
    const { signature: s } = await budgetFor(newKey(), 1);
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const [r, S, v] = [s.slice(2, 66), BigInt(`0x${s.slice(66, 130)}`), parseInt(s.slice(130), 16)];
    const hex = (n: bigint) => n.toString(16).padStart(64, "0");
    const forms = [s, `0x${r}${hex(S)}0${v - 27}`, `0x${r}${hex(S | (v === 28 ? 1n << 255n : 0n))}`];
    for (const f of forms) assert.equal(normalSignature(f), s);
    // The high-s twin that anyone can make from a valid signature, zero values, a strange v, and what a contract wallet would send.
    for (const bad of [`0x${r}${hex(N - S)}${v === 27 ? "1c" : "1b"}`, `0x${"0".repeat(130)}`, `0x${"0".repeat(128)}1b`, `0x${r}${hex(0n)}1b`, `0x${"0".repeat(64)}${hex(S)}1b`, `0x${r}${hex(S)}1d`, "0x01", `${s}00`]) assert.equal(normalSignature(bad), null, bad);
    assert.equal(normalSignature("0x"), null);
    assert.equal(normalSignature("zz"), null);
  });
  test("relay serves this site's contract and nothing else", () => {
    const call = (to: string, data = "0x70a08231" + "0".repeat(64)) => checkCalls({ id: 1, method: "eth_call", params: [{ to, data }, "latest"] }, CONTRACT);
    assert.equal(typeof call(CONTRACT), "object");
    assert.equal(typeof call("0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"), "object");
    assert.equal(typeof call("0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", "0xa9059cbb" + "0".repeat(128)), "string");
    assert.equal(typeof call("0x" + "9".repeat(40)), "string");
    for (const method of ["eth_sendRawTransaction", "eth_getLogs", "constructor", "debug_traceCall"]) assert.equal(typeof checkCalls({ method, params: [] }, CONTRACT), "string");
    assert.equal(typeof checkCalls([], CONTRACT), "string");
    assert.equal(typeof checkCalls({ method: "eth_call", params: [{ to: "", data: "0x70a08231" }] }, ""), "string");
  });
  test("one lease: a second server waits until the first one ends", async () => {
    const s = memoryStore();
    const [a, b] = [new Lease(s, "a", 5), new Lease(s, "b", 5)];
    await a.renew();
    await b.renew();
    assert.deepEqual([a.held(), b.held()], [true, false]);
    s.fail = true;
    await a.renew();
    assert.equal(a.held(), true, "a short outage does not end it");
    s.fail = false;
    await a.stop();
    await b.renew();
    assert.deepEqual([a.held(), b.held()], [false, true]);
  });
});

describe("machines", () => {
  test("wrong token and wrong model file are refused", async () => {
    const x = await boot();
    const [bad, other] = [node(x.port, "a", "good", { token: "nope" }), node(x.port, "a", "good", { model: "cd".repeat(32) })];
    await until(() => Boolean(bad.closed && other.closed));
    assert.deepEqual([bad.closed!.code, other.closed!.code], [4003, 4004]);
    assert.equal(x.app.nodes.on.size, 0);
  });
  test("before the first machine every list is empty", async () => {
    const x = await boot();
    const n = (await (await fetch(`${x.url}/api/network`)).json()) as Any;
    assert.deepEqual([n.machines, n.online, n.totals.requests, n.paidOpen], [[], 0, 0, false]);
    const f = (await (await fetch(`${x.url}/api/free`)).json()) as Any;
    assert.deepEqual([f.open, f.why], [false, "no_machine"]);
  });
  test("a connected machine is measured with a real request", async () => {
    const x = await boot();
    node(x.port, "a");
    await until(() => (x.app.nodes.view()[0]?.last?.ok ?? false) === true);
    const v = x.app.nodes.view()[0];
    assert.deepEqual([v.id, v.online, v.day], ["a", true, [1, 1]]);
    x.app.nodes.on.get("a")!.ws.terminate();
    await until(() => x.app.nodes.on.size === 0);
    await x.app.nodes.probeAll();
    assert.deepEqual(x.app.nodes.view()[0].day, [1, 2], "a machine that is gone counts as a failed check; machines never seen do not appear");
    assert.equal(x.app.nodes.view().length, 1);
  });
  for (const mode of ["dies", "silent", "refuses"] as const)
    test(`failover before the first word: machine ${mode}`, async () => {
      const x = await paid();
      const a = node(x.port, "a", mode);
      await until(() => x.app.nodes.usable().length === 1);
      // The good machine is slower in its check, so the failing one is asked first.
      const b = node(x.port, "b");
      await until(() => x.app.nodes.usable().length === 2 && ["a", "b"].every((id) => x.app.nodes.history.get(id)?.last[0]));
      x.app.nodes.history.get("b")!.last[0].firstMs = 1e6;
      const r = await chat(x.url, x.key);
      const j = (await r.json()) as Any;
      assert.equal(r.status, 200, JSON.stringify(j));
      assert.equal(j.choices[0].message.content, "Hello from b");
      assert.deepEqual([a.jobs, b.jobs], [1, 1]);
      assert.equal(r.headers.get("x-colbyte-machine"), "b");
    });
  for (const mode of ["dies-later", "stalls"] as const)
    test(`after the first word nothing is repeated and nothing is charged: ${mode}`, async () => {
      const x = await paid();
      node(x.port, "a", mode);
      await until(() => x.app.nodes.usable().length === 1);
      const b = node(x.port, "b");
      await until(() => x.app.nodes.usable().length === 2);
      x.app.nodes.history.get("b")!.last[0].firstMs = 1e6;
      const t = await (await chat(x.url, x.key, { stream: true })).text();
      assert.match(t, /Hello/);
      assert.match(t, /machine_lost/);
      assert.doesNotMatch(t, /\[DONE\]/);
      assert.equal(b.jobs, 0);
      assert.equal(x.app.ledger!.keys.get(x.hash)!.used, 0);
    });
  test("no machine: a clear refusal, nothing charged", async () => {
    const x = await paid();
    const r = await chat(x.url, x.key);
    assert.equal(r.status, 503);
    assert.equal(((await r.json()) as Any).error.code, "no_machine");
  });
  test("a full line waits, then answers", async () => {
    const x = await paid();
    node(x.port, "a", "slow", { slots: 1 });
    await until(() => x.app.nodes.view()[0]?.last?.ok === true);
    const all = await Promise.all([chat(x.url, x.key), chat(x.url, x.key)]);
    assert.deepEqual(all.map((r) => r.status), [200, 200]);
    const three = await Promise.all([1, 2, 3, 4].map(() => chat(x.url, x.key)));
    assert.ok(three.some((r) => r.status === 429) && three.some((r) => r.status === 200), "who waits too long gets a 429");
  });
  test("a machine that reports absurd counts is cut to what the gateway can know", async () => {
    const x = await paid();
    node(x.port, "a", "liar");
    await until(() => x.app.nodes.usable().length === 1);
    const j = (await (await chat(x.url, x.key, { max_tokens: 5 })).json()) as Any;
    assert.equal(j.usage.completion_tokens, 5);
    assert.ok(j.usage.prompt_tokens <= 100);
  });
  test("a prompt that is too long is the caller's error, not the machine's", async () => {
    const x = await paid();
    node(x.port, "a", "too-long");
    await until(() => x.app.nodes.usable().length === 1);
    const r = await chat(x.url, x.key, { messages: [{ role: "user", content: "x".repeat(9_000) }] });
    assert.equal(r.status, 400);
    assert.equal(x.app.nodes.on.get("a")!.bad, 0);
  });
});

describe("budgets", () => {
  test("stream in the OpenAI form, and the exact cost on the key", async () => {
    const x = await paid();
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    const t = await (await chat(x.url, x.key, { stream: true, stream_options: { include_usage: true } })).text();
    const parts = t.split("\n\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6)));
    assert.equal(parts.map((p) => p.choices[0]?.delta?.content ?? "").join(""), "Hello from a");
    assert.equal(parts.at(-1).usage.total_tokens, 23);
    assert.match(t, /data: \[DONE\]\n\n$/);
    assert.equal(x.app.ledger!.keys.get(x.hash)!.used, costPico(20, 3));
    await until(() => x.store.data.get(`use:${x.hash}`) === String(costPico(20, 3)));
  });
  test("the budget refuses what could go over it, also with requests side by side", async () => {
    const bank = new FakeBank();
    const x = await paid(10_000, bank);
    node(x.port, "a", "good", { slots: 8 });
    await until(() => x.app.nodes.usable().length === 1);
    const live = (await x.app.ledger!.key(x.hash))!;
    const max = costPico(promptCeiling([{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: "hi" }]), 100);
    live.used = 10_000 * 1e6 - max * 2 - 1;
    // Four at the same moment, none finished yet: exactly two fit.
    const four = await Promise.all([1, 2, 3, 4].map(() => x.app.ledger!.reserve(x.key, max)));
    assert.deepEqual(four.map((q) => ("status" in q ? q.code : "taken")).sort(), ["budget_exceeded", "budget_exceeded", "taken", "taken"]);
    for (const q of four) if ("finish" in q) q.finish(0);
    // Over HTTP a request may already be finished when the next one is checked, so more than two can fit. The total never passes the budget.
    const r = await Promise.all([1, 2, 3, 4].map(() => chat(x.url, x.key, { max_tokens: 100 })));
    assert.ok(r.every((q) => q.status === 200 || q.status === 402) && r.filter((q) => q.status === 200).length >= 2);
    await Promise.all(r.map((q) => q.text()));
    assert.ok(live.used <= 10_000 * 1e6);
    live.used = 10_000 * 1e6;
    assert.equal((await chat(x.url, x.key, { max_tokens: 1 })).status, 402);
    assert.equal(live.held, 0);
  });
  test("two keys of one wallet cannot spend the same balance twice", async () => {
    const bank = new FakeBank();
    bank.balance = 100_000;
    const x = await paid(1_000_000, bank);
    const second = newKey();
    await fetch(`${x.url}/api/keys`, { method: "POST", body: JSON.stringify(await budgetFor(second, 1_000_000)) });
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    const live = (await x.app.ledger!.key(x.hash))!;
    live.used = 99_990 * 1e6;
    const r = await chat(x.url, second);
    assert.equal(r.status, 402);
    assert.equal(((await r.json()) as Any).error.code, "balance_too_low");
    bank.settled.set(x.hash, 99_990);
    bank.balance = 10;
    await wait(60);
    assert.equal((await chat(x.url, second)).status, 402, "settled use left the balance too");
  });
  test("unknown, stopped and cancelled keys", async () => {
    const x = await paid();
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    assert.equal((await chat(x.url, newKey())).status, 401);
    assert.equal((await chat(x.url, "x")).status, 401);
    assert.equal((await chat(x.url, x.key)).status, 200);
    x.bank.cancelled.set(x.hash, 1);
    await wait(60);
    assert.equal((await chat(x.url, x.key)).status, 401);
    x.bank.cancelled.clear();
    await wait(60);
    assert.equal((await fetch(`${x.url}/v1/key`, { method: "DELETE", headers: { authorization: `Bearer ${x.key}` } })).status, 200);
    assert.equal((await chat(x.url, x.key)).status, 401);
    assert.match(x.store.data.get(`key:${x.hash}`)!, /"stoppedAt":\d+/);
  });
  test("a stop signed by the wallet works, by a stranger it does not", async () => {
    const x = await paid();
    const { gatewayTypedData } = await import("../src/lib/balance.ts");
    const user = USER.address.toLowerCase();
    const typed = gatewayTypedData("StopKey", { user, keyHash: x.hash }) as Any;
    const post = (signature: string) => fetch(`${x.url}/api/keys/stop`, { method: "POST", body: JSON.stringify({ user, keyHash: x.hash, signature }) });
    assert.equal((await post(await OPERATOR.signTypedData(typed))).status, 401);
    assert.equal((await post(await USER.signTypedData(typed))).status, 200);
    assert.equal((await chat(x.url, x.key)).status, 401);
    const issuedAt = Math.floor(Date.now() / 1000);
    const read = async (at: number, who = USER) => fetch(`${x.url}/api/keys/list`, { method: "POST", body: JSON.stringify({ user, issuedAt: at, signature: await who.signTypedData(gatewayTypedData("ReadKeys", { user, issuedAt: at }) as Any) }) });
    const list = (await (await read(issuedAt)).json()) as Any;
    assert.deepEqual([list.keys.length, list.keys[0].status], [1, "stopped"]);
    assert.equal((await read(issuedAt - 50_000)).status, 401);
    assert.equal((await read(issuedAt, OPERATOR)).status, 401);
  });
  test("a withdrawal, a new epoch and a new operator pause the key", async () => {
    const x = await paid();
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    x.bank.exitAt = 1;
    await wait(60);
    assert.equal(((await (await chat(x.url, x.key)).json()) as Any).error.code, "exit_pending");
    x.bank.exitAt = 0;
    x.bank.epoch = 1;
    await wait(60);
    assert.equal(((await (await chat(x.url, x.key)).json()) as Any).error.code, "budget_ended");
    x.bank.epoch = 0;
    x.bank.operator = `0x${"99".repeat(20)}`;
    x.app.ledger!.pairNow = null;
    await wait(60);
    assert.equal((await chat(x.url, x.key)).status, 503, "an operator key that does not fit closes the API");
  });
  test("registering: contract says no, no balance, lower budget, someone else's key", async () => {
    const x = await paid();
    const post = async (b: object) => fetch(`${x.url}/api/keys`, { method: "POST", body: JSON.stringify(b) });
    assert.equal((await post(await budgetFor(x.key, 500_000))).status, 409);
    assert.equal((await post(await budgetFor(x.key, 2_000_000))).status, 200);
    assert.equal((await x.app.ledger!.key(x.hash))!.rec.budget.maxTotal, 2_000_000);
    const other = await budgetFor(x.key, 3_000_000, { user: OPERATOR.address.toLowerCase() as Any });
    assert.equal((await post(other)).status, 400, "signed by somebody else");
    const own = await OPERATOR.signTypedData(x.app.ledger!.typed(other.budget) as Any);
    assert.equal((await post({ budget: other.budget, signature: own })).status, 409);
    x.bank.refuse = "0x5cd5d233"; // BadSignature()
    assert.equal((await post(await budgetFor(newKey(), 1_000_000))).status, 400);
    x.bank.refuse = null;
    x.bank.balance = 0;
    assert.equal((await post(await budgetFor(newKey(), 1_000_000))).status, 402);
    for (const b of [{}, { budget: 1 }, { budget: {}, signature: "0x" }, await budgetFor(newKey(), 1), await budgetFor(newKey(), 1e9), await budgetFor(newKey(), 1_000_000, { validUntil: 5 })]) assert.equal((await post(b)).status, 400);
  });
  test("the store stops: the running answer ends, every later request is refused, the total is written afterwards", async () => {
    const x = await paid();
    const a = node(x.port, "a", "slow");
    await until(() => x.app.nodes.usable().length === 1);
    const running = chat(x.url, x.key);
    await until(() => a.jobs === 1);
    x.store.fail = true;
    for (let i = 0; i < 10; i++) assert.equal((await chat(x.url, x.key)).status, 503);
    assert.equal((await running).status, 200);
    assert.equal((await chat(x.url, x.key)).status, 503);
    assert.equal(a.jobs, 1, "no machine saw a request that could not be written down");
    a.mode = "good";
    x.store.fail = false;
    await x.app.ledger!.flush();
    assert.equal(x.store.data.get(`use:${x.hash}`), String(costPico(20, 3)));
    assert.equal((await chat(x.url, x.key)).status, 200);
  });
  test("the chain cannot be read: refused, not guessed", async () => {
    const x = await paid();
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    x.bank.down = true;
    await wait(60);
    assert.equal((await chat(x.url, x.key)).status, 503);
  });
  test("who leaves in the middle pays for what was written, and the machine is told to stop", async () => {
    const x = await paid();
    const a = node(x.port, "a", "slow");
    await until(() => x.app.nodes.usable().length === 1);
    const stop = new AbortController();
    const r = await chat(x.url, x.key, { stream: true }, { signal: stop.signal });
    await r.body!.getReader().read();
    stop.abort();
    await until(() => a.cancelled === 1);
    await until(() => x.app.ledger!.keys.get(x.hash)!.held === 0);
    const used = x.app.ledger!.keys.get(x.hash)!.used;
    assert.ok(used >= costPico(20, 1) && used < costPico(20, 3), String(used));
  });
  test("a restart keeps the total and the key", async () => {
    const x = await paid();
    const a = node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    await chat(x.url, x.key);
    await x.app.stop(1000);
    a.close();
    const y = await boot({ store: x.store, bank_: x.bank, limits: quick });
    node(y.port, "a");
    await until(() => y.app.nodes.usable().length === 1);
    assert.equal((await chat(y.url, x.key)).status, 200);
    assert.equal(y.app.ledger!.keys.get(x.hash)!.used, 2 * costPico(20, 3));
  });
  test("five hundred random requests: the total is the sum of the bills and never passes the budget", async () => {
    const bank = new FakeBank();
    const x = await paid(10_000, bank);
    const L = x.app.ledger!;
    let sum = 0;
    for (let i = 0; i < 100; i++) {
      const holds = await Promise.all([1, 2, 3, 4, 5].map(() => L.reserve(x.key, Math.floor(Math.random() * 4e9))));
      for (const h of holds) {
        const live = L.keys.get(x.hash)!;
        assert.ok(live.used + live.held <= 10_000 * 1e6);
        if ("status" in h) continue;
        const before = live.used;
        h.finish(Math.random() * 5e8);
        h.finish(1e9);
        sum += live.used - before;
      }
    }
    assert.equal(L.keys.get(x.hash)!.used, sum);
    assert.equal(L.keys.get(x.hash)!.held, 0);
  });
});

describe("free tries", () => {
  const ask = (url: string, content = "hi") => fetch(`${url}/api/try`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content }] }) });
  test("closed without a store", async () => {
    const x = await boot({ store: null });
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    assert.equal((await ask(x.url)).status, 503);
    assert.equal((await chat(x.url, newKey())).status, 503);
  });
  test("closed when the store is down", async () => {
    const x = await boot();
    node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    x.store.fail = true;
    const r = await ask(x.url);
    assert.equal(r.status, 503);
  });
  test("counted per visitor and for everyone, and given back when we fail", async () => {
    const x = await boot({ limits: quick });
    assert.equal((await ask(x.url)).status, 503);
    const a = node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    a.mode = "refuses";
    assert.equal((await ask(x.url)).status, 503);
    x.app.nodes.on.get("a")!.restUntil = 0;
    a.mode = "good";
    for (let i = 0; i < FREE.perVisitor; i++) assert.match(await (await ask(x.url)).text(), /Hello/);
    const over = await ask(x.url);
    assert.equal(over.status, 429);
    assert.equal(((await over.json()) as Any).code, "free_used_up");
    for (const [k] of x.store.data) if (k.includes(":v:") || k.includes(":b:")) x.store.data.delete(k);
    for (const [k] of x.store.data) if (k.endsWith(":all")) x.store.data.set(k, String(FREE.perDay));
    assert.equal((await ask(x.url)).status, 429);
    assert.equal((await ask(x.url, "x".repeat(FREE.maxChars + 100))).status, 400);
  });
});

test("nothing a person writes, and no key, reaches the log or the store", async () => {
  const x = await paid();
  const a = node(x.port, "a");
  await until(() => x.app.nodes.usable().length === 1);
  const canary = "CANARY-violet-otter-77";
  await (await chat(x.url, x.key, { messages: [{ role: "user", content: canary }] })).text();
  await (await fetch(`${x.url}/api/try`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: canary }] }) })).text();
  await fetch(`${x.url}/v1/${canary}?q=${canary}`);
  a.mode = "dies";
  await chat(x.url, x.key, { messages: [{ role: "user", content: canary }] });
  assert.ok(a.bodies.join().includes(canary), "the machine that answers does see it");
  const kept = [...x.store.data].flat().join("\n");
  assert.ok(kept.includes(x.hash));
  await fetch(`${x.url}/v1/${x.key}`);
  await fetch(`${x.url}/api/${x.key}`);
  for (const secret of [canary, x.key, x.key.slice(3, 20), "Hello from", "127.0.0.1"]) {
    assert.equal(kept.includes(secret), false, `store holds ${secret}`);
    assert.equal(x.lines.join("\n").includes(secret), false, `log holds ${secret}`);
  }
});
