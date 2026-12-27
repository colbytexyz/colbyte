import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { LIMITS, SETTLE } from "../src/config/network.ts";
import { budgetTypedData } from "../src/lib/balance.ts";
import { Bank, RpcError, type Snapshot } from "./chain.ts";
import { parseChat } from "./request.ts";
import { CONTRACT, FakeBank, FakeNode, MODEL, budgetFor, chat, newKey, sha, startApp, until, wait } from "./testkit.ts";

/* A second look at the gateway: one wallet, one request or one machine must not harm the others. */

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const cleanup: (() => unknown)[] = [];
after(async () => {
  for (const f of cleanup.reverse()) await f();
});
const people = [1, 2, 3, 4, 5, 6, 7].map((n) => privateKeyToAccount(`0x${String(n).repeat(64)}`));
const lower = (a: string) => a.toLowerCase() as Hex;
const nowSec = () => Math.floor(Date.now() / 1000);

async function boot() {
  const bank = new FakeBank();
  bank.balance = 20_000_000;
  const x = await startApp({ bank_: bank, limits: { firstTokenMs: 300, stallMs: 300, queueWaitMs: 300 } });
  cleanup.push(() => x.app.stop(50));
  const L = x.app.ledger!;
  const s = x.app.settler!;
  const sent: string[] = [];
  s.send = async (data) => {
    const l = [...L.keys.values()].find((k) => data.includes(k.rec.hash.slice(2)))!;
    sent.push(l.rec.hash);
    bank.settled.set(l.rec.hash, Math.floor(l.used / 1e6));
    return "0x1" as Hex;
  };
  (bank.chain as Any).rpc = async (m: string) => (m === "eth_blockNumber" ? "0x1" : { status: "0x1" });
  /** A registered key of one of the people, with something used on it. */
  const key = async (who: (typeof people)[number], used = 0, over: object = {}) => {
    const secret = newKey();
    const { budget } = await budgetFor(secret, 20_000_000, { user: lower(who.address), ...over });
    const r = await L.register(budget, await who.signTypedData(budgetTypedData(budget, CONTRACT) as Any));
    assert.ok("hash" in r, JSON.stringify(r));
    const l = (await L.key(budget.keyHash))!;
    if (used) {
      l.used = used * 1e6;
      L.dirty.add(l.rec.hash);
      await L.flush();
    }
    return { secret, l, hash: budget.keyHash as Hex, budget };
  };
  const fresh = () => L.snaps.clear();
  return { ...x, bank, L, s, sent, key, fresh };
}
const node = (...a: ConstructorParameters<typeof FakeNode>) => {
  const n = new FakeNode(...a);
  cleanup.push(() => n.close());
  return n;
};
/** The chain answers for everybody except these wallets. */
function unreadable(bank: FakeBank, users: string[]) {
  const real = bank.snapshot.bind(bank);
  const asked: string[] = [];
  bank.snapshot = async (user, hashes) => {
    asked.push(user);
    if (users.includes(user)) throw new RpcError("The chain answered only part of the question.");
    return real(user, hashes);
  };
  return asked;
}

describe("settling goes on for the others", () => {
  test("one wallet with many keys that cannot be read does not stop the round", async () => {
    const x = await boot();
    for (let i = 0; i < 8; i++) await x.key(people[0], 60_000);
    const good = await x.key(people[1], 60_000);
    x.fresh();
    const asked = unreadable(x.bank, [lower(people[0].address)]);
    assert.equal(await x.s.round(), 1);
    assert.deepEqual(x.sent, [good.hash]);
    assert.equal(asked.filter((u) => u === lower(people[0].address)).length, 1, "asked once, not once per key");
    x.fresh();
    await x.s.round();
    assert.equal(asked.filter((u) => u === lower(people[0].address)).length, 1, "and not again at once");
  });
  test("many wallets that cannot be read do not stop it either, while the chain answers", async () => {
    const x = await boot();
    for (const p of people.slice(0, 6)) await x.key(p, 60_000);
    const good = await x.key(people[6], 60_000);
    x.fresh();
    unreadable(x.bank, people.slice(0, 6).map((p) => lower(p.address)));
    assert.equal(await x.s.round(), 1);
    assert.deepEqual(x.sent, [good.hash]);
    assert.equal(x.s.last!.ok, true);
  });
  test("failures while settling do not add up with failures while reading", async () => {
    const x = await boot();
    const slow = [await x.key(people[3], 90_000), await x.key(people[4], 80_000)];
    const good = await x.key(people[5], 60_000);
    for (const p of people.slice(0, 3)) await x.key(p, 60_000);
    x.fresh();
    unreadable(x.bank, people.slice(0, 3).map((p) => lower(p.address)));
    const send = x.s.send.bind(x.s);
    x.s.send = async (d) => {
      if (slow.some((k) => d.includes(k.hash.slice(2)))) throw new Error("no answer");
      return send(d);
    };
    await x.s.round();
    assert.deepEqual(x.sent, [good.hash]);
  });
  test("when the chain is really gone the round stops early and says so", async () => {
    const x = await boot();
    for (const p of people) await x.key(p, 60_000);
    x.fresh();
    const asked = unreadable(x.bank, people.map((p) => lower(p.address)));
    (x.bank.chain as Any).rpc = async () => { throw new RpcError("The chain could not be reached."); };
    await x.s.round();
    assert.ok(asked.length <= 3, String(asked.length));
    assert.equal(x.s.last!.ok, false);
  });
  test("the same when the store goes away in the middle of a round", async () => {
    const x = await boot();
    for (const p of people) await x.key(p, 60_000);
    x.L.keys.clear();
    x.L.users.clear();
    x.fresh();
    let reads = 0;
    x.store.mget = async () => (reads++, (x.store.fail = true), Promise.reject(new Error("store down")));
    await x.s.round();
    x.store.fail = false;
    assert.equal(reads, 3);
    assert.equal(x.s.last!.ok, false);
  });
  test("a snapshot is read in pieces of a bounded size, the account last", async () => {
    const sizes: number[] = [];
    const word = (n: number) => n.toString(16).padStart(64, "0");
    const chain = { batch: async (calls: Any[]) => (sizes.push(calls.length), calls.map(() => `0x${word(7)}${word(0)}${word(0)}`)) };
    const s: Snapshot = await new Bank(chain as Any, CONTRACT).snapshot(CONTRACT, Array.from({ length: 120 }, (_, i) => `0x${word(i)}`));
    assert.equal(s.keys.size, 120);
    assert.ok(sizes.length > 1 && Math.max(...sizes) <= 51, String(sizes));
  });
  test("keys that are stopped and paid for are not read again; all keys of a wallet are limited", async () => {
    const x = await boot();
    const who = people[0];
    const first = await x.key(who, 60_000);
    x.bank.settled.set(first.hash, 60_000);
    await x.L.stopKey(first.l);
    x.fresh();
    await x.L.snapshot(lower(who.address), 0);
    let asked: string[] = [];
    const real = x.bank.snapshot.bind(x.bank);
    x.bank.snapshot = async (u, h) => ((asked = h), real(u, h));
    const s = await x.L.snapshot(lower(who.address), 0);
    assert.deepEqual(asked, []);
    assert.equal(s.keys.get(first.hash)!.settled, 60_000, "what is known about it stays");
    for (let i = 1; i < LIMITS.keysEver; i++) await x.L.stopKey((await x.key(who)).l);
    const { budget } = await budgetFor(newKey(), 1_000_000, { user: lower(who.address) });
    const r = (await x.L.register(budget, await who.signTypedData(budgetTypedData(budget, CONTRACT) as Any))) as Any;
    assert.deepEqual([r.status, r.code], [409, "too_many_keys"]);
  });
});

describe("use that would soon be lost", () => {
  for (const [name, closing] of [
    ["cancelled on the chain", (x: Any, k: Any) => x.bank.cancelled.set(k.hash, nowSec() - 600)],
    ["at the end of its time", (_x: Any, k: Any) => (k.l.rec.budget.validUntil = nowSec() + 1_800)],
  ] as const)
    test(`a key ${name} is settled first, past the daily share of its wallet and of small sums`, async () => {
      const x = await boot();
      const big = await x.key(people[1], 90_000);
      const k = await x.key(people[0], 30_000);
      closing(x, k);
      x.fresh();
      x.s.day = Math.floor(Date.now() / 86_400_000);
      x.s.sentFor.set(lower(people[0].address), SETTLE.txPerWallet);
      x.s.sent = ((SETTLE.txPerDay - SETTLE.lastPerDay) * 2) / 3 + 1;
      await x.s.round();
      assert.deepEqual(x.sent, [k.hash, big.hash]);
    });
  test("use that can never be charged any more still counts against the wallet, until a new signature makes it good", async () => {
    const x = await boot();
    const n = node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    const lost = await x.key(people[0], LIMITS.maxOpen - 1);
    const next = await x.key(people[0]);
    lost.l.rec = { ...lost.l.rec, budget: { ...lost.l.rec.budget, validUntil: nowSec() - 10 } };
    x.fresh();
    const r = await chat(x.url, next.secret);
    assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [402, "unpaid_use"]);
    assert.equal(n.jobs, 0);
    // Signed again: the old use can be charged, and the wallet goes on.
    await x.s.round();
    const again = { ...lost.budget, validUntil: nowSec() + 40 * 86_400 };
    assert.ok("hash" in (await x.L.register(again, await people[0].signTypedData(budgetTypedData(again, CONTRACT) as Any))));
    await x.L.flush();
    await x.s.round();
    assert.deepEqual(x.sent, [lost.hash]);
    x.fresh();
    assert.equal((await chat(x.url, next.secret)).status, 200);
  });
});

describe("nobody can use up what is there for all", () => {
  /** `rounds` rounds in which each of these keys has used `step` more and is in its last hour. */
  async function cycle(x: Awaited<ReturnType<typeof boot>>, keys: { l: Any; hash: Hex }[], rounds: number, step: number) {
    for (const k of keys) x.bank.cancelled.set(k.hash, nowSec() - 600);
    for (let i = 0; i < rounds; i++) {
      for (const k of keys) {
        k.l.used += step * 1e6;
        x.L.dirty.add(k.hash);
      }
      x.fresh();
      await x.s.round();
    }
  }
  test("one wallet gets a fixed number of transactions a day, also for keys in their last hour", async () => {
    const x = await boot();
    const k = await x.key(people[0]);
    await cycle(x, [k], 60, 30_000);
    assert.equal(x.sent.length, SETTLE.txPerWallet + SETTLE.lastPerWallet);
    // An exit that is asked for, cancelled and asked for again gives nothing new.
    x.bank.exitAt = nowSec() + 3_000;
    await cycle(x, [k], 5, 30_000);
    assert.equal(x.sent.length, SETTLE.txPerWallet + SETTLE.lastPerWallet);
  });
  test("many wallets in their last hour leave the ordinary settlements their share, and the other way round", async () => {
    const x = await boot();
    const crowd = [];
    for (let i = 0; i < 25; i++) crowd.push(await x.key(privateKeyToAccount(generatePrivateKey()) as Any));
    await cycle(x, crowd, 20, 30_000);
    assert.ok(x.sent.length < SETTLE.txPerDay);
    const ordinary = await x.key(people[0], 60_000);
    x.fresh();
    await x.s.round();
    assert.equal(x.sent.at(-1), ordinary.hash);
    // Ordinary ones have used up their part, and this wallet its share: who leaves is settled all the same.
    const y = await boot();
    const mine = [];
    for (let i = 0; i < 10; i++) mine.push(await y.key(people[0], 30_000));
    await y.s.round();
    y.s.sent = SETTLE.txPerDay - SETTLE.lastPerDay;
    y.s.sentFor.set(lower(people[0].address), SETTLE.txPerWallet);
    for (const k of mine) k.l.used += 30_000 * 1e6;
    y.bank.exitAt = nowSec() + 3_000;
    y.fresh();
    y.sent.length = 0;
    await y.s.round();
    assert.equal(y.sent.length, 10);
  });
  test("one wallet cannot fill every place and the waiting line with ten keys", async () => {
    const x = await boot();
    const n = node(x.port, "a", "silent");
    await until(() => x.app.nodes.usable().length === 1);
    const keys = [];
    for (let i = 0; i < 4; i++) keys.push(await x.key(people[0]));
    const all = keys.flatMap((k) => Array.from({ length: LIMITS.perKey }, () => chat(x.url, k.secret).then((r) => r.status)));
    await until(() => n.jobs > 0);
    await wait(30);
    assert.ok(keys.reduce((s, k) => s + k.l.running, 0) <= LIMITS.perWallet);
    assert.equal((await Promise.all(all)).filter((c) => c === 429).length >= 16 - LIMITS.perWallet, true);
  });
});

describe("a request the engine rejects", () => {
  const say = (roles: string, content = "x") => ({ messages: [...roles].map((r) => ({ role: { s: "system", u: "user", a: "assistant" }[r], content })) });
  test("only the role order a chat template takes is let through", () => {
    const code = (b: object) => ((parseChat({ model: MODEL.id, ...b }, MODEL.id) as Any).code ?? "ok");
    for (const good of ["u", "su", "uau", "suau"]) assert.equal(code(say(good)), "ok", good);
    for (const bad of ["uu", "au", "sau", "usu", "ssu", "uaau", "sauau"]) assert.equal(code(say(bad)), "invalid_messages", bad);
    assert.equal(code(say("u", "")), "invalid_messages");
  });
  test("it is answered with 400, and no machine has to rest for it", async () => {
    const x = await boot();
    const all = ["a", "b", "c"].map((id) => node(x.port, id, "bad-request"));
    await until(() => x.app.nodes.usable().length === 3);
    const k = await x.key(people[0]);
    const r = await chat(x.url, k.secret);
    assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [400, "request_rejected"]);
    assert.equal(x.app.nodes.usable().length, 3);
    assert.ok(all.reduce((n, m) => n + m.jobs, 0) <= 2, "a second machine confirms it, a third is not asked");
    assert.equal(k.l.used, 0);
  });
  test("a machine that only claims it is found out by the next one and rests", async () => {
    for (const claim of ["bad-request", "too-long"] as const) {
      const x = await boot();
      node(x.port, "a", claim);
      await until(() => x.app.nodes.usable().length === 1);
      const k = await x.key(people[0]);
      node(x.port, "b");
      await until(() => x.app.nodes.usable().length === 2);
      x.app.nodes.on.get("b")!.promised = 1; // so that the liar is asked first
      const r = await chat(x.url, k.secret);
      assert.equal(r.status, 200, claim);
      assert.equal(r.headers.get("x-colbyte-machine"), "b");
      assert.deepEqual(x.app.nodes.usable().map((n) => n.id), ["b"]);
    }
  });
  test("alone, only our own test can make a machine rest, however many callers got nothing", async () => {
    for (const mode of ["bad-request", "refuses", "empty"] as const) {
      const x = await boot();
      const n = node(x.port, "a", mode);
      await until(() => x.app.nodes.usable().length === 1);
      for (const p of people) await chat(x.url, (await x.key(p)).secret);
      await wait(50);
      assert.equal(x.app.nodes.usable().length, 1, `${mode}: it passes our test`);
      // The engine really is broken: the next doubt finds out.
      n.probes = false;
      x.app.nodes.on.get("a")!.askedAt = 0;
      await chat(x.url, (await x.key(people[0])).secret);
      await until(() => x.app.nodes.usable().length === 0);
    }
  });
  test("a prompt that may really be too long never counts against the machine; one that surely fits does", async () => {
    const x = await boot();
    node(x.port, "a", "too-long");
    await until(() => x.app.nodes.usable().length === 1);
    const long = { messages: [{ role: "user", content: "x".repeat(9_000) }], max_tokens: 16 };
    for (const p of people) assert.equal((await chat(x.url, (await x.key(p)).secret, long)).status, 400);
    assert.equal(x.app.nodes.on.get("a")!.askedAt, 0, "not even a test is needed");
    assert.equal(x.app.nodes.usable().length, 1);
    await chat(x.url, (await x.key(people[0])).secret);
    assert.equal(x.app.nodes.usable().length, 0, "it said that two letters are too long");
  });
  test("what cannot fit or cannot be read is refused before a machine sees it", async () => {
    const x = await boot();
    const n = node(x.port, "a");
    await until(() => x.app.nodes.usable().length === 1);
    const k = await x.key(people[0]);
    for (const [body, code] of [
      [{ messages: [{ role: "user", content: "word ".repeat(7_000) }], max_tokens: 2_000 }, "context_length_exceeded"],
      [{ messages: [{ role: "user", content: "a\ud800b" }] }, "invalid_messages"],
      [{ stop: ["\udc00"] }, "invalid_parameter"],
    ] as const) {
      const r = await chat(x.url, k.secret, body);
      assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [400, code]);
    }
    assert.equal(n.jobs, 0);
  });
  test("a machine that reads long prompts gets the time for it, a silent one does not", async () => {
    const x = await boot();
    node(x.port, "a", "silent");
    await until(() => x.app.nodes.usable().length === 1);
    const k = await x.key(people[0]);
    const took = async (body: object) => {
      const at = Date.now();
      assert.equal((await chat(x.url, k.secret, body)).status, 503);
      Object.assign(x.app.nodes.on.get("a")!, { restUntil: 0 });
      return Date.now() - at;
    };
    assert.ok((await took({})) < 700);
    assert.ok((await took({ messages: [{ role: "user", content: "1".repeat(400) }] })) >= 300 + 400 * LIMITS.readMs);
  });
  test("an answer that is still being written when its time is over ends there, is charged, and is no fault", async () => {
    const x = await boot();
    x.app.nodes.totalMs = 250;
    x.app.nodes.leastWords = 3;
    const n = node(x.port, "a", "endless");
    await until(() => x.app.nodes.usable().length === 1);
    const k = await x.key(people[0]);
    const j = (await (await chat(x.url, k.secret)).json()) as Any;
    assert.equal(j.choices[0].finish_reason, "length");
    assert.ok(k.l.used > 0);
    assert.equal(x.app.nodes.on.get("a")!.bad, 0);
    await until(() => n.cancelled === 1);
    // A machine that only drips stays a machine that does not work.
    x.app.nodes.leastWords = 1_000;
    await (await chat(x.url, k.secret)).text();
    assert.equal(x.app.nodes.on.get("a")!.bad, 1);
  });
});

describe("answers without a word", () => {
  test("a stop text that leaves nothing is not charged, and not endless", async () => {
    const x = await boot();
    const n = node(x.port, "a", "empty");
    await until(() => x.app.nodes.usable().length === 1);
    const k = await x.key(people[0]);
    const codes: number[] = [];
    for (let i = 0; i < 15; i++) codes.push((await chat(x.url, k.secret, { stop: ["a", "e", " "] })).status);
    assert.equal(n.jobs, LIMITS.unpaidPerMinute);
    assert.equal(codes.filter((c) => c === 429).length, 15 - LIMITS.unpaidPerMinute);
    assert.equal(k.l.used, 0, "a machine that lies about an empty answer earns nothing");
  });
  test("the day has a limit too", async () => {
    const x = await boot();
    node(x.port, "a", "empty");
    await until(() => x.app.nodes.usable().length === 1);
    const k = await x.key(people[0]);
    for (let i = 0; i < LIMITS.unpaidPerDay; i++) x.app.unpaid(lower(people[0].address));
    x.app.windows.table("unpaid").clear();
    const r = await chat(x.url, k.secret, { stop: "a" });
    assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [429, "too_many_unpaid"]);
  });
});

describe("a stopped key stays stopped", () => {
  test("a new signature that is being saved does not undo a stop", async () => {
    for (const slow of ["add", "set"] as const) {
      const x = await boot();
      const k = await x.key(people[0]);
      const more = { ...k.budget, maxTotal: 30_000_000 };
      const sig = await people[0].signTypedData(budgetTypedData(more, CONTRACT) as Any);
      const real = x.store[slow];
      let reached = false;
      x.store[slow] = (async (a: string, b: string, c?: number) => {
        if (!reached && (slow === "add" ? a.startsWith("user:") : a.startsWith("key:"))) {
          reached = true;
          await wait(80);
        }
        return real(a, b as never, c as never);
      }) as Any;
      const saving = x.L.register(more, sig);
      await until(() => reached);
      await x.L.stopKey(k.l);
      const r = (await saving) as Any;
      assert.equal(r.code, "key_stopped", slow);
      assert.ok((await x.L.key(k.hash))!.rec.stoppedAt, `${slow}: in memory`);
      assert.ok(JSON.parse(x.store.data.get(`key:${k.hash}`)!).stoppedAt, `${slow}: in the store`);
    }
  });
  test("the same signature again writes nothing", async () => {
    const x = await boot();
    const k = await x.key(people[0]);
    let writes = 0;
    for (const f of ["add", "set"] as const) {
      const real = x.store[f] as Any;
      x.store[f] = (async (...a: string[]) => {
        if (/^(user|key):/.test(a[0])) writes++;
        return real(...a);
      }) as Any;
    }
    assert.ok("hash" in (await x.L.register(k.budget, k.l.rec.sig)));
    assert.equal(writes, 0);
  });
  test("two wallets cannot take the same key at the same moment", async () => {
    const x = await boot();
    const hash = `0x${sha(newKey())}` as Hex;
    const tries = await Promise.all(people.slice(0, 2).map(async (p) => {
      const { budget } = await budgetFor(newKey(), 1_000_000, { user: lower(p.address), keyHash: hash });
      return [budget, await p.signTypedData(budgetTypedData(budget, CONTRACT) as Any)] as const;
    }));
    const real = x.store.set;
    x.store.set = async (a, b, c) => {
      await wait(30);
      return real(a, b, c);
    };
    const r = (await Promise.all(tries.map(([b, s]) => x.L.register(b, s)))) as Any[];
    assert.deepEqual(r.map((q) => q.code ?? "ok").sort(), ["key_taken", "ok"]);
  });
});
