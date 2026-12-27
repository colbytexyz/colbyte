import { createHash, randomBytes } from "node:crypto";
import { WebSocket } from "ws";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { budgetTypedData, type KeyBudget } from "../src/lib/balance.ts";
import { App, type AppOptions } from "./app.ts";
import type { Bank, Snapshot } from "./chain.ts";
import { Ledger } from "./ledger.ts";
import { Settler } from "./settle.ts";
import { memoryStore } from "./store.ts";

/* Helpers for the tests: a machine that behaves as told, and a contract held in memory. */

export const MODEL = { id: "test-model", sha256: "ab".repeat(32) };
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(f: () => boolean | Promise<boolean>, ms = 5_000) {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("waited too long");
    await wait(10);
  }
}

export type Behaviour = "good" | "silent" | "dies" | "dies-later" | "refuses" | "stalls" | "liar" | "slow" | "too-long" | "bad-request" | "empty" | "endless";
export class FakeNode {
  id: string;
  mode: Behaviour;
  ws: WebSocket;
  jobs = 0;
  /** False: also our own test gets no answer. */
  probes = true;
  cancelled = 0;
  closed: { code: number; reason: string } | null = null;
  bodies: string[] = [];
  constructor(port: number, id: string, mode: Behaviour = "good", o: { token?: string; model?: string; slots?: number } = {}) {
    this.id = id;
    this.mode = mode;
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/node`);
    const send = (m: object) => this.ws.readyState === 1 && this.ws.send(JSON.stringify(m));
    const off = new Set<string>();
    this.ws.on("error", () => {});
    this.ws.on("close", (code, reason) => (this.closed = { code, reason: String(reason) }));
    this.ws.on("open", () => send({ t: "hello", token: o.token ?? `token-${id}`, model: o.model ?? MODEL.sha256, slots: o.slots ?? 2, engine: "fake", gpu: "none" }));
    this.ws.on("message", async (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === "welcome" || m.t === "ping") send({ t: "state", ready: true });
      if (m.t === "cancel") {
        this.cancelled++;
        off.add(m.id);
      }
      if (m.t !== "job") return;
      const probe = JSON.stringify(m.job).includes("Count from one");
      if (!probe) {
        this.jobs++;
        this.bodies.push(JSON.stringify(m.job));
      }
      const mode = probe && this.probes ? "good" : this.mode;
      if (mode === "silent") return;
      if (mode === "refuses") return send({ t: "fail", id: m.id, why: "engine" });
      if (mode === "too-long") return send({ t: "fail", id: m.id, why: "too_long" });
      if (mode === "bad-request") return send({ t: "fail", id: m.id, why: "bad_request" });
      if (mode === "empty") return send({ t: "done", id: m.id, finish: "stop", input: 20, output: 1 });
      if (mode === "dies") return this.ws.terminate();
      if (mode === "endless") {
        for (let i = 1; !off.has(m.id) && i < 400; i++, await wait(20)) send({ t: "text", id: m.id, text: "la ", input: 20, output: i });
        return;
      }
      const words = ["Hello", " from", ` ${id}`];
      for (let i = 0; i < words.length; i++) {
        if (off.has(m.id)) return;
        send({ t: "text", id: m.id, text: words[i], input: mode === "liar" ? 1e9 : 20, output: mode === "liar" ? 1e9 : i + 1 });
        if (mode === "dies-later") return void setTimeout(() => this.ws.terminate(), 20);
        if (mode === "stalls") return;
        if (mode === "slow") await wait(60);
      }
      send({ t: "done", id: m.id, finish: "stop", input: mode === "liar" ? 1e9 : 20, output: mode === "liar" ? 1e9 : 3 });
    });
  }
  close() {
    this.ws.terminate();
  }
}

export const OPERATOR = privateKeyToAccount(`0x${"11".repeat(32)}`);
export const USER = privateKeyToAccount(`0x${"22".repeat(32)}`);
export const PAYEE = `0x${"33".repeat(20)}` as Hex;
export const CONTRACT = `0x${"44".repeat(20)}` as Hex;

/** The contract as the gateway sees it, without a chain. */
export class FakeBank {
  address = CONTRACT;
  balance = 5_000_000;
  exitAt = 0;
  epoch = 0;
  settled = new Map<string, number>();
  cancelled = new Map<string, number>();
  operator = OPERATOR.address.toLowerCase() as Hex;
  refuse: string | null = null;
  reads = 0;
  down = false;
  chain = { rpc: async () => "0x" };
  async pair() {
    if (this.down) throw new Error("down");
    return { operator: this.operator, payee: PAYEE, depositsOpen: true };
  }
  async snapshot(_user: Hex, hashes: string[]): Promise<Snapshot> {
    this.reads++;
    await wait(2);
    if (this.down) throw new Error("down");
    return { balance: this.balance, exitAt: this.exitAt, epoch: this.epoch, keys: new Map(hashes.map((h) => [h, { settled: this.settled.get(h) ?? 0, cancelledAt: this.cancelled.get(h) ?? 0 }])), at: Date.now() };
  }
  async refusal() {
    return this.refuse;
  }
}

export const newKey = () => `cb_${randomBytes(32).toString("base64url")}`;
export async function budgetFor(secret: string, maxTotal: number, over: Partial<KeyBudget> = {}) {
  const budget: KeyBudget = { user: USER.address.toLowerCase() as Hex, keyHash: `0x${sha(secret)}`, maxTotal, validUntil: Math.floor(Date.now() / 1000) + 30 * 86_400, epoch: 0, operator: OPERATOR.address.toLowerCase() as Hex, payee: PAYEE, ...over };
  const typed = budgetTypedData(budget, CONTRACT) as unknown as Parameters<typeof USER.signTypedData>[0];
  return { budget, signature: await USER.signTypedData(typed) };
}

export async function startApp(o: Partial<AppOptions> & { bank_?: FakeBank } = {}) {
  const store = o.store === undefined ? memoryStore() : o.store;
  const lines: string[] = [];
  const app = new App({ nodes: ["a", "b", "c"].map((id) => ({ id, tokenHash: sha(`token-${id}`) })), bank: "", model: MODEL, probeEveryMs: 1e6, log: (l) => lines.push(l), ...o, store });
  if (o.bank_ && store) {
    app.o.bank = CONTRACT;
    app.ledger = new Ledger(store, o.bank_ as unknown as Bank, 50);
    app.ledger.mayWrite = () => app.lease!.held();
    app.settler = new Settler(app.ledger, `0x${"11".repeat(32)}`, () => app.lease!.held());
  }
  await app.start(0, "127.0.0.1");
  const port = (app.server.address() as { port: number }).port;
  return { app, port, url: `http://127.0.0.1:${port}`, store: store as ReturnType<typeof memoryStore>, lines };
}
export const chat = (url: string, key: string, body: object = {}, init: RequestInit = {}) =>
  fetch(`${url}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model: MODEL.id, messages: [{ role: "user", content: "hi" }], ...body }), ...init });
