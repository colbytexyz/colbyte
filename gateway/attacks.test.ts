import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { after, describe, test } from "node:test";
import { WebSocket } from "ws";
import type { Hex } from "viem";
import { FREE, LIMITS, SETTLE, costPico } from "../src/config/network.ts";
import { budgetTypedData } from "../src/lib/balance.ts";
import { App } from "./app.ts";
import { RpcError } from "./chain.ts";
import { Windows, callerOf, clientOf } from "./ip.ts";
import { parseNodes } from "./nodes.ts";
import { promptCeiling, promptRange } from "./request.ts";
import { memoryStore } from "./store.ts";
import { CONTRACT, FakeBank, FakeNode, MODEL, OPERATOR, PAYEE, USER, budgetFor, chat, newKey, sha, startApp, until, wait } from "./testkit.ts";

/* Every test here is an attack or a failure that once worked. The names say what must not happen any more. */

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const cleanup: (() => unknown)[] = [];
after(async () => {
  for (const f of cleanup.reverse()) await f();
});
const boot = async (o: Parameters<typeof startApp>[0] = {}) => {
  const x = await startApp(o);
  cleanup.push(() => x.app.stop(50));
  return x;
};
const node = (...a: ConstructorParameters<typeof FakeNode>) => {
  const n = new FakeNode(...a);
  cleanup.push(() => n.close());
  return n;
};
const register = async (url: string, b: object) => {
  const r = await fetch(`${url}/api/keys`, { method: "POST", body: JSON.stringify(b) });
  return { status: r.status, body: (await r.json()) as Any };
};
async function paid(max = 1_000_000, o: Parameters<typeof startApp>[0] = {}) {
  const bank = new FakeBank();
  const x = await boot({ bank_: bank, limits: { firstTokenMs: 200, stallMs: 200, queueWaitMs: 300 }, ...o });
  const key = newKey();
  assert.equal((await register(x.url, await budgetFor(key, max))).status, 200);
  return { ...x, key, bank, hash: `0x${sha(key)}`, live: (await x.app.ledger!.key(`0x${sha(key)}`))! };
}
/** A machine whose every message is written by the test. */
function rogue(port: number, id: string, onJob: (m: Any, tx: (m: object) => void, ws: WebSocket) => void, slots = 16, probes = true) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/node`);
  const seen = { jobs: 0, closed: 0, ws };
  const tx = (m: object) => void (ws.readyState === 1 && ws.send(JSON.stringify(m)));
  ws.on("error", () => {});
  ws.on("close", (code) => (seen.closed = code || 1));
  ws.on("open", () => tx({ t: "hello", token: `token-${id}`, model: MODEL.sha256, slots }));
  ws.on("message", (r) => {
    const m = JSON.parse(String(r));
    if (m.t !== "job") return tx({ t: "state", ready: true });
    if (probes && JSON.stringify(m.job).includes("Count from one")) {
      tx({ t: "text", id: m.id, text: "one" });
      return tx({ t: "done", id: m.id, output: 1 });
    }
    seen.jobs++;
    onJob(m, tx, ws);
  });
  cleanup.push(() => ws.terminate());
  return seen;
}
const usable = (app: App, n = 1) => until(() => app.nodes.usable().length === n);
const raw = (port: number, text: string | Buffer, ms = 1_500) =>
  new Promise<string>((ok) => {
    let out = "";
    const s = net.connect(port, "127.0.0.1", () => s.write(text));
    s.on("data", (d) => (out += d.toString("latin1")));
    s.on("error", () => {});
    s.on("close", () => ok(out));
    setTimeout(() => s.destroy(), ms).unref();
  });
/** The gateway with a website of the test behind it. */
async function withSite(site: http.RequestListener, o: Partial<ConstructorParameters<typeof App>[0]> = {}) {
  const s = http.createServer(site).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  cleanup.push(() => (s.closeAllConnections(), s.close()));
  return boot({ site: { host: "127.0.0.1", port: (s.address() as net.AddressInfo).port }, ...o });
}

describe("1. settling", () => {
  test("a contract wallet cannot register, even when chain and wallet say yes", async () => {
    const x = await paid();
    // `refuse` is null and the stand-in chain answers every question with the ERC-1271 yes.
    (x.bank.chain as Any).rpc = async (m: string) => (m === "eth_getCode" ? "0x6001" : "0x1626ba7e" + "0".repeat(56));
    const wallet = `0x${"77".repeat(20)}` as Hex;
    for (const signature of ["0x01", (await budgetFor(newKey(), 1_000_000)).signature]) {
      const r = await register(x.url, { budget: (await budgetFor(newKey(), 1_000_000, { user: wallet })).budget, signature });
      assert.deepEqual([r.status, r.body.code], [400, "bad_signature"]);
      assert.match(r.body.error, /Contract wallets/);
    }
    assert.equal(x.app.ledger!.users.has(wallet), false);
  });
  test("the high-s twin and a zero signature are refused", async () => {
    const x = await paid();
    const { budget, signature: s } = await budgetFor(newKey(), 1_000_000);
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const twin = `${s.slice(0, 66)}${(N - BigInt(`0x${s.slice(66, 130)}`)).toString(16).padStart(64, "0")}${s.endsWith("1b") ? "1c" : "1b"}`;
    for (const signature of [twin, `0x${"0".repeat(130)}`]) assert.equal((await register(x.url, { budget, signature })).status, 400);
    assert.equal((await register(x.url, { budget, signature: s })).status, 200);
  });

  /** Two wallets: the test key's owner, and a second plain wallet. `send` decides per key. */
  async function two(fail: () => never) {
    const x = await paid(20_000_000);
    const secret = newKey();
    const budget = { ...(await budgetFor(secret, 20_000_000)).budget, user: OPERATOR.address.toLowerCase() as Hex };
    const signature = await OPERATOR.signTypedData(budgetTypedData(budget, CONTRACT) as Any);
    assert.equal((await register(x.url, { budget, signature })).status, 200);
    const other = (await x.app.ledger!.key(budget.keyHash))!;
    const L = x.app.ledger!;
    // The bad key comes first on the list.
    for (const [l, used] of [[x.live, 150_000], [other, 100_000]] as const) {
      l.used = used * 1e6;
      L.dirty.add(l.rec.hash);
      await L.flush();
    }
    const sent: string[] = [];
    x.app.settler!.send = async (data) => {
      if (data.includes(x.hash.slice(2))) fail();
      sent.push(other.rec.hash);
      x.bank.settled.set(other.rec.hash, 100_000);
      return "0x1" as Hex;
    };
    (x.bank.chain as Any).rpc = async () => ({ status: "0x1" });
    return { ...x, other, secret, sent };
  }
  for (const [name, fail] of [
    ["costs too much gas", () => { throw new Error("gas too high"); }],
    ["is refused by the contract", () => { throw new RpcError("execution reverted", true); }],
    ["fails in a way nobody thought of", () => { throw new TypeError("x"); }],
  ] as [string, () => never][])
    test(`one key that ${name} does not hold up the others`, async () => {
      const x = await two(fail);
      assert.equal(await x.app.settler!.round(), 1);
      assert.deepEqual(x.sent, [x.other.rec.hash]);
    });
  test("a wallet whose settlement is refused is not served, and is tried again later and later", async () => {
    let calls = 0;
    const x = await two(() => {
      calls++;
      throw new RpcError("execution reverted", true);
    });
    node(x.port, "a");
    await usable(x.app);
    for (let i = 0; i < 5; i++) await x.app.settler!.round();
    assert.equal(calls, 1, "five rounds, one try");
    const r = await chat(x.url, x.key);
    assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [402, "settlement_refused"]);
    assert.equal((await chat(x.url, x.secret)).status, 200, "the other wallet goes on");
    // It works again: the wallet is served again.
    x.app.settler!.failed.get(x.hash)!.until = 0;
    x.app.settler!.send = async () => (x.bank.settled.set(x.hash, 150_000), "0x2" as Hex);
    assert.equal(await x.app.settler!.round(), 1);
    await wait(60);
    assert.equal((await chat(x.url, x.key)).status, 200);
  });
  test("a settlement that fails on the chain is not sent again every round", async () => {
    const x = await two(() => { throw new Error("unused"); });
    let sent = 0;
    x.app.settler!.send = async () => (sent++, "0x1" as Hex);
    (x.bank.chain as Any).rpc = async () => ({ status: "0x0" });
    for (let i = 0; i < 5; i++) await x.app.settler!.round();
    assert.equal(sent, 2, "one per key");
  });
  test("use that is not settled yet is capped per wallet, over all its keys", async () => {
    const x = await paid(20_000_000);
    const second = newKey();
    await register(x.url, await budgetFor(second, 20_000_000));
    node(x.port, "a");
    await usable(x.app);
    x.live.used = (LIMITS.maxOpen - 1) * 1e6;
    for (const k of [x.key, second]) {
      const r = await chat(x.url, k);
      assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [429, "settling_behind"]);
    }
    x.bank.settled.set(x.hash, LIMITS.maxOpen - 1);
    await wait(60);
    assert.equal((await chat(x.url, x.key)).status, 200);
  });
  test("many small keys are settled before they lock their own wallet", async () => {
    const x = await paid(1_000_000);
    const L = x.app.ledger!;
    for (let i = 0; i < 9; i++) await register(x.url, await budgetFor(newKey(), 1_000_000));
    for (const l of L.keys.values()) {
      l.used = 15_000 * 1e6;
      L.dirty.add(l.rec.hash);
    }
    let sent = 0;
    x.app.settler!.send = async () => (sent++, "0x1" as Hex);
    (x.bank.chain as Any).rpc = async () => ({ status: "0x1" });
    await x.app.settler!.round();
    assert.ok(sent > 0, "0.15 USDG open in pieces of 0.015");
  });
});

describe("2. requests that cannot be handed to the website", () => {
  const send = (extra: string) => `GET /hello HTTP/1.1\r\nHost: x\r\n${extra}Connection: close\r\n\r\n`;
  test("connection headers are not passed on and stop nothing", async () => {
    let seen: http.IncomingHttpHeaders = {};
    const x = await withSite((q, s) => {
      seen = q.headers;
      s.end("site");
    });
    const died: unknown[] = [];
    const note = (e: unknown) => died.push(e);
    process.on("uncaughtException", note);
    assert.match(await raw(x.port, send("Trailer: x\r\nTE: trailers\r\nKeep-Alive: 1\r\nProxy-Authorization: x\r\nX-Good: 1\r\n")), /^HTTP\/1.1 200[^]*site/);
    process.off("uncaughtException", note);
    assert.deepEqual(died, []);
    for (const h of ["trailer", "te", "keep-alive", "proxy-authorization"]) assert.equal(h in seen, false, h);
    assert.equal(seen["x-good"], "1");
  });
  test("a body sent in pieces arrives whole, and is not read as a second request", async () => {
    const got: string[] = [];
    const x = await withSite((q, s) => {
      let b = "";
      q.on("data", (d) => (b += d));
      q.on("end", () => {
        got.push(`${q.method} ${q.url} ${b}`);
        s.end("ok");
      });
    });
    await raw(x.port, "POST /a HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\nTrailer: a\r\n\r\n5\r\nhello\r\n0\r\na: b\r\n\r\n", 500);
    assert.deepEqual(got, ["POST /a hello"]);
  });
  test("/deploy is closed whatever Host is sent, and open only with its own switch", async () => {
    const shut = await withSite((_q, s) => void s.end("deploy page"));
    for (const p of ["/deploy", "/deploy/", "/DEPLOY", "/%64eploy", "//deploy", "/deploy?x=1", "/deploy.rsc", "/deploy%2f", "/%zz"])
      assert.match(await raw(shut.port, `GET ${p} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`), /^HTTP\/1.1 404/, p);
    const open = await withSite((_q, s) => void s.end("deploy page"), { deployPage: true });
    assert.match(await raw(open.port, `GET /deploy HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`), /^HTTP\/1.1 200/);
  });
});

describe("3. a machine that floods", () => {
  const flood = (text: string, times: number) => async (x: Awaited<ReturnType<typeof paid>>) => {
    const bad = rogue(x.port, "a", (m, tx) => {
      for (let i = 0; i < times; i++) tx({ t: "text", id: m.id, text });
    });
    await usable(x.app);
    const r = await chat(x.url, x.key, { max_tokens: 16 });
    const body = await r.text();
    return { bad, r, body };
  };
  for (const [name, text, times] of [["pieces that are too large", "x".repeat(20_000), 5], ["more pieces than tokens", "x", 200], ["more text than tokens can hold", "x".repeat(4_000), 12]] as const)
    test(`${name}: the machine is cut off and nothing is charged`, async () => {
      const x = await paid();
      const { bad, r, body } = await flood(text, times)(x);
      assert.equal(r.status, 503);
      assert.ok(body.length < 1_000);
      await until(() => bad.closed > 0);
      assert.equal(x.live.used, 0);
      // Coming back does not make it welcome.
      rogue(x.port, "a", () => {});
      await until(() => x.app.nodes.on.size === 1);
      await wait(50);
      assert.equal(x.app.nodes.usable().length, 0);
    });
  test("a message larger than a piece can be ends the connection", async () => {
    const x = await paid();
    const bad = rogue(x.port, "a", (m, tx) => tx({ t: "text", id: m.id, text: "x".repeat(200_000) }));
    await usable(x.app);
    assert.equal((await chat(x.url, x.key)).status, 503);
    await until(() => bad.closed > 0);
  });
  test("messages that belong to nothing end the connection", async () => {
    const x = await paid();
    const bad = rogue(x.port, "a", () => {});
    await usable(x.app);
    for (let i = 0; i < 10_100; i++) bad.ws.send('{"t":"text","id":"none","text":"x"}');
    await until(() => bad.closed > 0);
  });
});

describe("4. limits per visitor", () => {
  test("one /48 cannot lock out others, nor fill the table", () => {
    const w = new Windows();
    for (let i = 0; i < 25_000; i++) w.hit("site", callerOf(`2001:db8:1:${i.toString(16)}::1`), 1, 1_200, 60);
    assert.equal(w.hit("site", callerOf("203.0.113.99"), 1, 240, 60), true);
    assert.ok([...w.tables.values()].reduce((n, t) => n + t.size, 0) < 100);
    assert.equal(w.hit("site", callerOf("2001:db8:1:ffff::1"), 1, 1_200, 60), false, "the block itself is over its limit");
  });
  test("a table that is full drops the oldest entry instead of refusing new visitors", () => {
    const w = new Windows(100);
    for (let i = 0; i < 1_000; i++) assert.equal(w.hit("site", callerOf(`2001:${i.toString(16)}::1`), 1, 5, 60), true);
    assert.ok([...w.tables.values()].every((t) => t.size <= 100));
  });
  test("each kind of request has its own table; one caller over the limit leaves the neighbours alone", () => {
    const w = new Windows(10);
    const me = callerOf("198.51.100.7");
    for (let i = 0; i < 5; i++) w.hit("keys", me, 1, 5, 60);
    for (let i = 0; i < 200; i++) w.hit("node", callerOf(`2001:${i.toString(16)}::1`), 1, 5, 60);
    assert.equal(w.hit("keys", me, 1, 5, 60), false, "still counted after another table overflowed");
    for (let i = 0; i < 100; i++) w.hit("keys", me, 1, 5, 60);
    assert.equal(w.hit("keys", callerOf("198.51.100.8"), 1, 5, 60), true);
  });
});

test("5. a broken frame does not stop a server that waits for its turn", async () => {
  const store = memoryStore();
  await store.set("lease", "someone-else", 9_999);
  const x = await boot({ store });
  const died: unknown[] = [];
  const note = (e: unknown) => died.push(e);
  process.on("uncaughtException", note);
  const s = net.connect(x.port, "127.0.0.1");
  s.on("error", () => {});
  s.write(`GET /node HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n\r\n`);
  await new Promise((r) => s.once("data", r));
  s.write(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
  await wait(200);
  process.off("uncaughtException", note);
  s.destroy();
  assert.deepEqual(died, []);
});

describe("6. a machine that lies", () => {
  test("an empty answer costs nothing, whatever the machine says", async () => {
    const x = await paid();
    rogue(x.port, "a", (m, tx) => tx({ t: "done", id: m.id, finish: "stop", input: 1e9, output: 1e9 }));
    await usable(x.app);
    const j = (await (await chat(x.url, x.key, { max_tokens: 2_048 })).json()) as Any;
    assert.deepEqual(j.usage, { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 });
    assert.equal(x.live.used, 0);
  });
  test("tokens are never more than the bytes of the answer, and never fewer than its pieces", async () => {
    const x = await paid();
    let claim = 1e9;
    rogue(x.port, "a", (m, tx) => {
      for (let i = 0; i < 10; i++) tx({ t: "text", id: m.id, text: "ab ", output: claim });
      tx({ t: "done", id: m.id, output: claim, input: claim });
    });
    await usable(x.app);
    const ask = async () => ((await (await chat(x.url, x.key, { max_tokens: 2_048 })).json()) as Any).usage;
    assert.equal((await ask()).completion_tokens, 30);
    claim = 0;
    const low = await ask();
    assert.equal(low.completion_tokens, 10);
    assert.equal(low.prompt_tokens, 6, "at least one per word");
  });
  test("the prompt count stays near what the text can be", () => {
    const m = [{ role: "user" as const, content: "The quick brown fox jumps over the lazy dog. ".repeat(50) }];
    const r = promptRange(m);
    assert.ok(r.least >= 450 && r.most < promptCeiling(m) * 0.65, JSON.stringify(r));
    for (const content of ["1234567890", "日本語のテキスト", "🙂🙂", "a", "", "x\n\n\ny"]) {
      const q = promptRange([{ role: "user", content }]);
      assert.ok(q.least <= q.most && q.most <= promptCeiling([{ role: "user", content }]), content);
    }
  });
  test("a machine gets the places the gateway gives it, not the ones it claims", async () => {
    const x = await paid();
    rogue(x.port, "a", () => {});
    await until(() => x.app.nodes.on.size === 1);
    assert.equal(x.app.nodes.on.get("a")!.slots, LIMITS.slotsPerMachine);
    assert.equal(parseNodes(`a:${"0".repeat(64)}:2`)[0].slots, 2);
    assert.throws(() => parseNodes(`a:${"0".repeat(64)}:17`));
  });
  test("a silent machine cannot end its rest by saying it is ready, passing a test, or coming back", async () => {
    const x = await paid();
    const mute = () => rogue(x.port, "a", (m, tx) => {
      setTimeout(() => (tx({ t: "state", ready: false }), tx({ t: "state", ready: true })), 210);
    });
    const bad = mute();
    await usable(x.app);
    assert.equal((await chat(x.url, x.key)).status, 503);
    await wait(100);
    assert.equal(x.app.nodes.usable().length, 0);
    bad.ws.terminate();
    await until(() => x.app.nodes.on.size === 0);
    mute();
    await until(() => x.app.nodes.on.get("a")?.ready === true);
    await wait(50);
    assert.equal(x.app.nodes.usable().length, 0);
    // After the rest: one request at a time until it has answered one.
    const n = x.app.nodes.on.get("a")!;
    n.restUntil = 0;
    n.jobs.set("x", { done() {}, timer: setTimeout(() => {}, 0) } as Any);
    assert.equal(x.app.nodes.pick(new Set()), null);
    n.jobs.clear();
    assert.equal(x.app.nodes.pick(new Set()), n);
  });
  test("empty pieces do not keep a request waiting", async () => {
    const x = await paid();
    rogue(x.port, "a", (m, tx) => {
      const t = setInterval(() => tx({ t: "text", id: m.id, text: "" }), 50);
      cleanup.push(() => clearInterval(t));
    });
    await usable(x.app);
    const at = Date.now();
    assert.equal((await chat(x.url, x.key)).status, 503);
    assert.ok(Date.now() - at < 1_500);
  });
});

test("7. a key that was saved in part cannot pass the balance", async () => {
  const bank = new FakeBank();
  bank.balance = 100_000;
  const x = await boot({ bank_: bank });
  node(x.port, "a");
  await usable(x.app);
  const [add, set] = [x.store.add, x.store.set];
  for (const broken of ["add", "set"] as const) {
    const s = newKey();
    const b = await budgetFor(s, 100_000_000);
    x.store[broken] = async () => { throw new Error("store down"); };
    assert.equal((await register(x.url, b)).status, 503);
    [x.store.add, x.store.set] = [add, set];
    assert.equal((await register(x.url, b)).status, 200);
    const L = x.app.ledger!;
    assert.ok((await L.family(b.budget.user)).some((k) => k.rec.hash === b.budget.keyHash), broken);
    const l = (await L.key(b.budget.keyHash))!;
    l.used = 50_000_000 * 1e6;
    assert.equal((await chat(x.url, s)).status, 402, broken);
    l.used = 0;
  }
  // Left behind by an older version: the key exists and its wallet does not know it.
  const s = newKey();
  const b = await budgetFor(s, 1_000_000);
  await x.store.set(`key:${b.budget.keyHash}`, JSON.stringify({ hash: b.budget.keyHash, budget: b.budget, sig: b.signature, createdAt: 1, stoppedAt: null }));
  const r = await chat(x.url, s);
  assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [409, "key_incomplete"]);
});

test("8. health answers from memory: no chain read per call, no waiting for a chain that hangs", async () => {
  let reads = 0;
  let hang = false;
  const rpc = http.createServer((q, s) => {
    q.resume();
    reads++;
    if (!hang) s.end('{"jsonrpc":"2.0","id":1,"result":"0x1"}');
  }).listen(0, "127.0.0.1");
  await new Promise((r) => rpc.once("listening", r));
  cleanup.push(() => (rpc.closeAllConnections(), rpc.close()));
  const x = await boot({ bank: CONTRACT, rpcUrl: `http://127.0.0.1:${(rpc.address() as net.AddressInfo).port}`, operatorKey: `0x${"11".repeat(32)}` });
  await until(() => reads > 0);
  await wait(100);
  const before = reads;
  for (let i = 0; i < 5; i++) await Promise.all(Array.from({ length: 40 }, () => fetch(`${x.url}/api/health`).then((r) => r.text())));
  assert.ok(reads - before <= 1, `${reads - before} reads`);
  hang = true;
  x.app.ledger!.pairNow = null;
  const at = Date.now();
  for (const p of ["/api/health", "/api/network"]) assert.equal((await fetch(`${x.url}${p}`, { signal: AbortSignal.timeout(3_000) })).status, 200);
  assert.ok(Date.now() - at < 1_000);
});

test("9. a Cloudflare header counts only when Cloudflare called our proxy", () => {
  const before = { ...process.env };
  Object.assign(process.env, { TRUST_PROXY_HEADERS: "1", CLIENT_IP_HEADER: "cf-connecting-ip" });
  const who = (h: object, remoteAddress = "172.18.0.5") => clientOf({ headers: h, socket: { remoteAddress } } as Any).key;
  try {
    assert.equal(who({ "cf-connecting-ip": "203.0.113.5", "x-forwarded-for": "9.9.9.9, 172.68.1.1" }), "203.0.113.5");
    assert.equal(who({ "cf-connecting-ip": "2001:db8:5:5::1", "x-forwarded-for": "2606:4700::1" }), "2001:db8:5:5::/64");
    assert.equal(who({ "cf-connecting-ip": "203.0.113.5", "x-forwarded-for": "172.68.1.1, 198.51.100.9" }), "198.51.100.9", "called directly, with both headers forged");
    assert.equal(who({ "cf-connecting-ip": "203.0.113.5" }, "198.51.100.9"), "198.51.100.9", "no proxy at all");
    assert.equal(who({ "cf-connecting-ip": "203.0.113.5", "x-forwarded-for": "10.0.1.1" }), "203.0.113.5", "a tunnel or container network");
  } finally {
    for (const k of ["TRUST_PROXY_HEADERS", "CLIENT_IP_HEADER"]) if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
  }
});

describe("10. the store or the lease is gone", () => {
  test("no request is answered while the store does not take writes", async () => {
    const x = await paid();
    const a = node(x.port, "a");
    await usable(x.app);
    x.store.fail = true;
    const r = await Promise.all(Array.from({ length: 20 }, () => chat(x.url, x.key).then((q) => q.status)));
    assert.deepEqual([...new Set(r)], [503]);
    assert.equal(a.jobs, 0);
  });
  test("the lease goes and comes back: the total from before is written, the larger one counts", async () => {
    const x = await paid();
    const L = x.app.ledger!;
    const lease = x.app.lease!;
    const lose = () => ((lease.goodUntil = 0), lease.notify());
    const hold = (await L.reserve(x.key, 1e9)) as { finish: (n: number) => void };
    lose();
    hold.finish(5e8);
    await L.flush();
    assert.equal((await chat(x.url, x.key)).status, 503);
    await lease.renew();
    await until(() => x.store.data.get(`use:${x.hash}`) === String(5e8));
    assert.equal((await L.key(x.hash))!.used, 5e8);
    assert.equal((await L.key(x.hash))!.held, 0);
    // Another server went further meanwhile: its total stays.
    const again = (await L.reserve(x.key, 1e9)) as { finish: (n: number) => void };
    lose();
    again.finish(1e8);
    await x.store.set(`use:${x.hash}`, String(9e8));
    await lease.renew();
    await until(async () => (await L.key(x.hash))!.used === 9e8);
    // A total nobody can write must not close the API for everybody else.
    const second = newKey();
    assert.equal((await register(x.url, await budgetFor(second, 1_000_000))).status, 200);
    node(x.port, "a");
    await usable(x.app);
    assert.equal((await chat(x.url, second)).status, 200);
  });
  test("a request that began under the old lease does not run under the new one", async () => {
    const x = await paid();
    const L = x.app.ledger!;
    const [mget, lease] = [x.store.mget, x.app.lease!];
    L.forget();
    x.store.mget = async (k) => {
      lease.goodUntil = 0;
      lease.notify();
      await lease.renew();
      return mget(k);
    };
    assert.equal(((await L.reserve(x.key, 1e6)) as Any).code, "store_unavailable");
  });
});

describe("the small ones", () => {
  const ask = (url: string) => fetch(`${url}/api/try`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) });
  test("11. a store that fails takes no free place away", async () => {
    const x = await boot();
    node(x.port, "a");
    await usable(x.app);
    x.store.fail = true;
    for (let i = 0; i < 5; i++) assert.equal((await ask(x.url)).status, 503);
    x.store.fail = false;
    assert.equal(x.app.nodes.freeRunning, 0);
    assert.match(await (await ask(x.url)).text(), /\[DONE\]/);
    assert.ok(FREE.perVisitor > 1);
  });
  test("12. a wallet that keeps dropping requests before the first word has to wait", async () => {
    const x = await paid(1_000_000, { limits: { firstTokenMs: 5_000 } });
    const a = node(x.port, "a", "silent");
    await usable(x.app);
    const drop = async () => {
      const c = new AbortController();
      const n = a.jobs;
      const p = chat(x.url, x.key, {}, { signal: c.signal }).then((r) => r.status, () => 0);
      await Promise.race([until(() => a.jobs > n), p]);
      c.abort();
      await p;
      await until(() => x.live.running === 0);
    };
    for (let i = 0; i < 15; i++) await drop();
    assert.equal(a.jobs, LIMITS.unpaidPerMinute);
    const r = await chat(x.url, x.key);
    assert.deepEqual([r.status, ((await r.json()) as Any).error.code], [429, "too_many_unpaid"]);
  });
  test("13. who is leaving comes first, then the largest; one wallet and small sums cannot use up the day", async () => {
    const x = await paid();
    const L = x.app.ledger!;
    const all = [x.live];
    for (let i = 0; i < 2; i++) {
      const k = newKey();
      await register(x.url, await budgetFor(k, 1_000_000));
      all.push((await L.key(`0x${sha(k)}`))!);
    }
    all.forEach((l, i) => {
      l.used = [60_000, 90_000, 70_000][i] * 1e6;
      L.dirty.add(l.rec.hash);
    });
    const order: string[] = [];
    const s = x.app.settler!;
    s.send = async (data) => (order.push(all.find((l) => data.includes(l.rec.hash.slice(2)))!.rec.hash), "0x1" as Hex);
    (x.bank.chain as Any).rpc = async () => ({ status: "0x1" });
    await s.round();
    assert.deepEqual(order, [all[1], all[2], all[0]].map((l) => l.rec.hash));
    s.sentFor.set(USER.address.toLowerCase(), SETTLE.txPerWallet);
    await s.round();
    assert.equal(order.length, 3, "this wallet had its share of the day");
    x.bank.exitAt = Math.floor(Date.now() / 1000) + 3_000;
    L.snaps.clear();
    await s.round();
    assert.equal(order.length, 6, "unless it is leaving");
  });
  test("14. a store that forgot does not give a settled key a new start", async () => {
    const x = await boot({ bank_: new FakeBank() });
    const L = x.app.ledger!;
    const s = newKey();
    const b = await budgetFor(s, 1_000_000);
    (L.bank as Any).settled.set(b.budget.keyHash, 900_000);
    assert.equal((await register(x.url, b)).status, 200);
    assert.equal((await L.key(b.budget.keyHash))!.used, 900_000 * 1e6);
    (L.bank as Any).settled.set(b.budget.keyHash, 950_000);
    await L.snapshot(USER.address.toLowerCase() as Hex, 0);
    assert.equal((await L.key(b.budget.keyHash))!.used, 950_000 * 1e6);
    assert.equal(b.budget.payee, PAYEE);
    assert.ok(costPico(1, 1) > 0);
  });
});
