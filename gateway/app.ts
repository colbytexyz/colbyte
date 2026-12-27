import { createHash, createHmac, randomBytes } from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { DEPOSITS_OFFERED } from "../src/config/contracts.ts";
import { isAddress } from "../src/config/brand.ts";
import { isHash } from "../src/lib/balance.ts";
import { FREE, LIMITS, MODEL, PRICE, costPico } from "../src/config/network.ts";
import { Bank, Chain } from "./chain.ts";
import { Windows, clientOf, type Caller } from "./ip.ts";
import { Ledger } from "./ledger.ts";
import { Nodes, type JobResult, type NodeRecord, type NodesOptions } from "./nodes.ts";
import { answerCalls, checkCalls } from "./relay.ts";
import { parseChat, promptCeiling, promptRange, type Parsed } from "./request.ts";
import { Settler } from "./settle.ts";
import { Lease, type Store } from "./store.ts";

/*
 * The public door. It answers /v1 (the API), /api (what the pages need) and /node (machines dial in here), and hands everything else to the
 * website behind it.
 *
 * Nothing a person writes, and no answer, is logged or stored. A log line holds the time, the route, the status and the duration.
 */
export type AppOptions = {
  store: Store | null;
  nodes: NodeRecord[];
  bank: string;
  rpcUrl?: string;
  operatorKey?: string;
  model?: { id: string; sha256: string };
  /** Runs with a tiny model on this computer. The pages say so. */
  localTest?: boolean;
  site?: { host: string; port: number };
  /** Opens /deploy. Only the start on the owner's computer sets it, and that one listens on this computer only. */
  deployPage?: boolean;
  probeEveryMs?: number;
  limits?: NodesOptions["limits"];
  freshMs?: number;
  log?: (line: string) => void;
};
type Totals = { requests: number; input: number; output: number; since: number };

export class App {
  o: AppOptions;
  model: { id: string; sha256: string };
  lease: Lease | null;
  nodes: Nodes;
  chain: Chain;
  ledger: Ledger | null;
  settler: Settler | null;
  windows = new Windows();
  server: http.Server;
  /** A piece of an answer is at most 4 KB of text; written as JSON that can be six times as long. */
  wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024, perMessageDeflate: false });
  running = new Set<Promise<unknown>>();
  closing = false;
  totals: Totals | null = null;
  me = randomBytes(8).toString("hex");

  constructor(o: AppOptions) {
    this.o = o;
    this.model = o.model ?? MODEL;
    this.chain = new Chain(o.rpcUrl);
    this.lease = o.store ? new Lease(o.store, this.me) : null;
    this.nodes = new Nodes(o.nodes, o.store, { modelHash: this.model.sha256, accept: () => this.active(), probeEveryMs: o.probeEveryMs, limits: o.limits });
    this.ledger = o.store && isAddress(o.bank) ? new Ledger(o.store, new Bank(this.chain, o.bank), o.freshMs) : null;
    this.settler = this.ledger ? new Settler(this.ledger, o.operatorKey, () => this.lease!.held()) : null;
    if (this.ledger) this.ledger.mayWrite = () => this.lease!.held();
    this.server = http.createServer((q, s) => this.handle(q, s));
    this.server.requestTimeout = 60_000;
    this.server.headersTimeout = 15_000;
    this.server.maxConnections = 2_000;
    this.server.on("upgrade", (q, socket, head) => {
      socket.on("error", () => socket.destroy());
      if ((q.url ?? "").split("?")[0] !== "/node" || !this.windows.hit("node", clientOf(q), 1, 30, 60)) return socket.destroy();
      this.wss.handleUpgrade(q, socket, head, (ws) => this.nodes.accept(ws));
    });
  }

  /** This server may take work: no other one holds the lease, and it is not shutting down. Without a store there is only one server. */
  active() {
    return !this.closing && (!this.lease || this.lease.held());
  }
  async start(port: number, host: string) {
    if (this.lease) {
      this.lease.onChange = (held) => {
        if (held) {
          void this.nodes.load();
          void this.ledger?.flush();
        }
        else {
          this.ledger?.forget();
          this.totals = null;
          for (const n of this.nodes.on.values()) n.ws.close(1013, "another server took over");
        }
      };
      await this.lease.start();
    }
    this.nodes.start();
    this.ledger?.start();
    this.settler?.start();
    void this.lookAtChain();
    await new Promise<void>((ok, bad) => this.server.once("error", bad).listen(port, host, ok));
  }
  /** Lets running answers end, writes what was used, then lets the next server take over. */
  async stop(graceMs = 25_000) {
    this.closing = true;
    this.server.close();
    await Promise.race([Promise.allSettled([...this.running]), new Promise((r) => setTimeout(r, graceMs))]);
    await this.ledger?.flush();
    this.settler?.stop();
    this.ledger?.stop();
    this.nodes.stop();
    if (this.chainTimer) clearTimeout(this.chainTimer);
    await this.lease?.stop();
    this.server.closeAllConnections();
  }

  // ---------------------------------------------------------------------------------------------- http

  handle(req: IncomingMessage, res: ServerResponse) {
    const path = (req.url ?? "/").split("?")[0];
    const own = path === "/v1" || path.startsWith("/v1/") || path.startsWith("/api/");
    if (!own) return this.toSite(req, res, path);
    const at = Date.now();
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    const work = this.route(req, res, path)
      .catch((e) => {
        this.o.log?.(`error ${routeName(path)} ${e instanceof Error ? e.name : "unknown"}`);
        if (!res.headersSent) fail(res, path, 503, "unavailable", "Something is not available right now. Try again in a minute.");
        else res.end();
      })
      .finally(() => {
        this.running.delete(work);
        this.o.log?.(`${/^[A-Z]{1,10}$/.test(req.method ?? "") ? req.method : "?"} ${routeName(path)} ${res.statusCode} ${Date.now() - at}ms`);
      });
    this.running.add(work);
  }

  async route(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const who = clientOf(req);
    const m = req.method ?? "GET";
    const is = (method: string, p: string) => m === method && path === p;

    if (is("GET", "/api/health")) return json(res, 200, this.health());
    // An API key has its own limits; programs behind one address may send many small requests.
    if (!this.windows.hit(path.startsWith("/v1/") ? "v1" : "site", who, 1, path.startsWith("/v1/") ? 1_200 : 240, 60)) return fail(res, path, 429, "too_many_requests", "Too many requests from your network. Wait a minute.");
    if (is("GET", "/api/network")) return json(res, 200, await this.network());
    if (is("GET", "/v1/models")) return json(res, 200, { object: "list", data: [{ id: this.model.id, object: "model", created: 1764633600, owned_by: this.o.localTest ? "local-test" : "mistralai" }] });

    if (is("POST", "/api/rpc")) {
      const body = await readJson(req, 60_000);
      if (body === undefined) return fail(res, path, 400, "bad_body", "The body must be JSON of a sensible size.");
      const c = checkCalls(body, this.o.bank);
      if (typeof c === "string") return fail(res, path, 400, "bad_call", c);
      if (!this.windows.hit("rpc", who, c.units, 1_500, 600)) return fail(res, path, 429, "too_many_requests", "Too many chain reads from your network. Wait a few minutes.");
      return json(res, 200, await answerCalls(body, c.calls, this.chain));
    }

    if (!this.active()) return fail(res, path, 503, "restarting", "The gateway is changing over. Try again in a few seconds.");
    if (is("GET", "/api/free")) return json(res, 200, await this.freeState(who.key, who.block));
    if (is("POST", "/api/try")) return this.free(req, res, who);

    if (path.startsWith("/api/keys")) {
      if (!this.ledger) return fail(res, path, 503, "not_configured", "Paid keys are not open yet: the balance contract or the store is not set up.");
      if (!this.windows.hit("keys", who, 1, 30, 600)) return fail(res, path, 429, "too_many_requests", "Too many key changes from your network. Wait a few minutes.");
      const b = (await readJson(req, 16_000)) as Record<string, unknown> | undefined;
      if (m !== "POST" || !b || typeof b !== "object") return fail(res, path, 400, "bad_body", "Send JSON with POST.");
      let r: unknown;
      if (path === "/api/keys") {
        if (!(await this.paid())) return fail(res, path, 503, "not_configured", "Paid keys are not open yet.");
        r = await this.ledger.register(b.budget, b.signature);
      } else if (typeof b.signature !== "string" || !isAddress(b.user)) return fail(res, path, 400, "bad_body", "user and signature are needed.");
      else {
        const user = b.user.toLowerCase() as `0x${string}`;
        if (path === "/api/keys/stop" && isHash(b.keyHash)) r = await this.ledger.stopBySignature(user, b.keyHash, b.signature);
        else if (path === "/api/keys/list") r = await this.ledger.listFor(user, Number(b.issuedAt), b.signature);
        else return fail(res, path, 404, "not_found", "No such route.");
      }
      const d = r as { status?: unknown; code?: string; message?: string };
      if (typeof d.status === "number") return fail(res, path, d.status, d.code!, d.message!);
      return json(res, 200, "hash" in (r as object) ? { ok: true } : r);
    }

    if (is("GET", "/v1/key") || is("DELETE", "/v1/key")) {
      const secret = bearer(req);
      if (!this.ledger) return fail(res, path, 503, "not_configured", "Paid keys are not open yet.");
      const live = /^cb_[A-Za-z0-9_-]{43}$/.test(secret) ? await this.ledger.key(`0x${createHash("sha256").update(secret).digest("hex")}`) : null;
      if (!live) return fail(res, path, 401, "invalid_api_key", "This key is not known here.");
      if (m === "DELETE") {
        await this.ledger.stopKey(live);
        return json(res, 200, { stopped: true });
      }
      const v = this.ledger.view(live, await this.ledger.snapshot(live.rec.budget.user));
      return json(res, 200, { status: v.status, budget_usdg: v.budget / 1e6, used_usdg: live.used / 1e12, valid_until: v.validUntil });
    }
    if (is("POST", "/v1/chat/completions")) return this.chat(req, res);
    return fail(res, path, 404, "not_found", "No such route.");
  }

  // ---------------------------------------------------------------------------------------------- answers

  /** Paid requests are taken only when they could also be settled. */
  async paid(): Promise<boolean> {
    if (!this.ledger || !this.settler) return false;
    return this.settler.fits().catch(() => false);
  }

  async chat(req: IncomingMessage, res: ServerResponse) {
    const path = "/v1/chat/completions";
    if (!this.ledger || !(await this.paid())) return fail(res, path, 503, "not_configured", "Paid requests are not open yet.");
    const secret = bearer(req);
    if (!secret) return fail(res, path, 401, "invalid_api_key", "Send your key as: Authorization: Bearer cb_…");
    const body = await readJson(req, LIMITS.bodyBytes);
    if (body === undefined) return fail(res, path, 400, "invalid_json", `The body must be JSON of at most ${LIMITS.bodyBytes / 1024} KB.`);
    const p = parseChat(body, this.model.id);
    if ("status" in p) return fail(res, path, p.status, p.code, p.message, p.param);
    const hold = await this.ledger.reserve(secret, costPico(promptCeiling(p.job.messages), p.job.max_tokens));
    if ("status" in hold) return fail(res, path, hold.status, hold.code, hold.message);
    const user = hold.live.rec.budget.user;
    if (!this.windows.one("unpaid", user, 0, LIMITS.unpaidPerMinute - 1, 60) || !this.windows.one("unpaidDay", user, 0, LIMITS.unpaidPerDay - 1, 86_400)) {
      hold.finish(0);
      return fail(res, path, 429, "too_many_unpaid", `Too many requests of this wallet ended without a word to charge for. The limit is ${LIMITS.unpaidPerMinute} a minute and ${LIMITS.unpaidPerDay} a day.`);
    }
    let result: JobResult | null = null;
    try {
      result = await this.answer(res, p, path);
    } finally {
      // Nothing is charged where no text can be seen, because only the machine's word would stand for it. So these are counted instead.
      if (result && (result.ok ? !result.output : !result.started && ["aborted", "bad_request", "too_long"].includes(result.reason))) this.unpaid(user);
      // Charged: a finished answer, and the part that was written before the caller left. Not charged: an answer a machine broke off.
      const pay = result && (result.ok || result.reason === "aborted");
      hold.finish(pay && result ? costPico(result.output ? result.input : 0, result.output) : 0);
    }
  }

  /** One more request that put a machine to work and brought nothing. */
  unpaid(user: string) {
    this.windows.one("unpaid", user, 1, 0, 60);
    this.windows.one("unpaidDay", user, 1, 0, 86_400);
  }

  async free(req: IncomingMessage, res: ServerResponse, who: Caller) {
    const path = "/api/try";
    const store = this.o.store;
    if (!store) return fail(res, path, 503, "not_configured", "Free questions are not open yet.");
    if (!/^application\/json/i.test(req.headers["content-type"] ?? "")) return fail(res, path, 415, "bad_body", "Send JSON.");
    const body = (await readJson(req, 16_000)) as { messages?: unknown } | undefined;
    const p = parseChat({ model: this.model.id, messages: body?.messages, max_tokens: FREE.maxTokens, stream: true }, this.model.id);
    if ("status" in p) return fail(res, path, p.status, p.code, p.message);
    if (p.job.messages.length > FREE.messages + 1 || p.job.messages.reduce((n, m) => n + m.content.length, 0) > FREE.maxChars + 40) return fail(res, path, 400, "too_long", `A free try takes up to ${FREE.maxChars} characters.`);
    if (!this.nodes.usable().length) return fail(res, path, 503, "no_machine", "No machine is online right now. Nothing was counted.");
    if (!this.nodes.freeAllowed()) return fail(res, path, 429, "busy", "All free places are taken right now. Nothing was counted. Try again shortly.");
    const caps = [FREE.perVisitor, FREE.perBlock, FREE.perDay];
    const taken: string[] = [];
    const giveBack = () => Promise.all(taken.map((k) => store.count(k, -1, 172_800))).catch(() => {});
    // Taken here and given back in `finally`, whatever happens in between. Nothing waits between the check above and this line.
    this.nodes.freeRunning++;
    try {
      const names = await this.freeKeys(who.key, who.block);
      for (let i = 0; i < names.length; i++) {
        const n = await store.count(names[i], 1, 172_800);
        taken.push(names[i]);
        if (n > caps[i]) {
          await giveBack();
          return fail(res, path, 429, "free_used_up", i === 2 ? "Today's free tries for everyone are used up. They start again at 00:00 UTC." : "Your free tries for today are used up. They start again at 00:00 UTC.");
        }
      }
      const r = await this.answer(res, { ...p, includeUsage: true }, path);
      // Someone who leaves early used the machine, so that try counts. A try that failed on our side does not.
      // One the model rejects counts: it is not our side that failed.
      if (!res.destroyed && (!r || (!r.ok && !r.started && r.reason !== "bad_request"))) await giveBack();
    } finally {
      this.nodes.freeRunning--;
    }
  }
  /** Counters of the day. Addresses are stored only as a keyed hash whose key is thrown away after two days. */
  salt: { day: string; value: string } | null = null;
  async freeKeys(key: string, block: string) {
    const day = new Date().toISOString().slice(0, 10);
    if (this.salt?.day !== day) {
      await this.o.store!.setNx(`salt:${day}`, randomBytes(24).toString("hex"), 172_800);
      const value = await this.o.store!.get(`salt:${day}`);
      if (!value) throw new Error("no value for today");
      this.salt = { day, value };
    }
    const h = (v: string) => createHmac("sha256", this.salt!.value).update(v).digest("base64url").slice(0, 22);
    return [`free:${day}:v:${h(key)}`, `free:${day}:b:${h(block)}`, `free:${day}:all`];
  }
  async freeState(key: string, block: string) {
    const base = { perVisitor: FREE.perVisitor, maxTokens: FREE.maxTokens, maxChars: FREE.maxChars };
    if (!this.o.store) return { ...base, open: false, left: 0, why: "not_configured" };
    const n = (await this.o.store.mget(await this.freeKeys(key, block))).map((v) => Number(v ?? 0));
    const left = Math.max(0, Math.min(FREE.perVisitor - n[0], FREE.perBlock - n[1], FREE.perDay - n[2]));
    const machines = this.nodes.usable().length > 0;
    return { ...base, open: machines && left > 0, left, why: !machines ? "no_machine" : left ? null : "used_up" };
  }

  /** Runs a job and writes the answer in the OpenAI form. Headers leave only with the first word, so a failure before it has a real status. */
  async answer(res: ServerResponse, p: Parsed, path: string): Promise<JobResult | null> {
    const id = `chatcmpl-${randomBytes(12).toString("base64url")}`;
    const created = Math.floor(Date.now() / 1000);
    const left = new AbortController();
    res.on("close", () => left.abort());
    const chunk = (delta: object, finish: string | null, extra = {}) => `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model: p.model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
    let text = "";
    const onDelta = (t: string) => {
      if (!p.stream) return void (text += t);
      if (!res.headersSent) {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "x-accel-buffering": "no" });
        res.write(chunk({ role: "assistant", content: "" }, null));
      }
      res.write(chunk({ content: t }, null));
    };
    const { result: r, node } = await this.nodes.serve(p.job, promptRange(p.job.messages), onDelta, left.signal);
    if (node && !res.headersSent) res.setHeader("x-colbyte-machine", node);
    if (r && (r.ok || r.reason === "aborted") && r.output) this.tally(r.input, r.output);
    if (left.signal.aborted) return r;
    if (!r) {
      const any = this.nodes.usable().length > 0;
      fail(res, path, any ? 429 : 503, any ? "queue_full" : "no_machine", any ? "All machines are busy. Nothing was charged. Try again in a few seconds." : "No machine is online right now. Nothing was charged.");
      return r;
    }
    const usage = { prompt_tokens: r.input, completion_tokens: r.output, total_tokens: r.input + r.output };
    if (r.ok) {
      if (p.stream) {
        if (!res.headersSent) onDelta("");
        res.write(chunk({}, r.finish));
        if (p.includeUsage) res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model: p.model, choices: [], usage, colbyte: { machine: node } })}\n\n`);
        res.end("data: [DONE]\n\n");
      } else json(res, 200, { id, object: "chat.completion", created, model: p.model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: r.finish }], usage });
      return r;
    }
    if (r.reason === "too_long") fail(res, path, 400, "context_length_exceeded", `Prompt and answer together can use ${MODEL.context} tokens. Nothing was charged.`);
    else if (r.reason === "bad_request") fail(res, path, 400, "request_rejected", "The model cannot read this request in its present form. Nothing was charged.");
    else if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: { message: "The machine stopped in the middle of the answer. This request was not charged.", type: "server_error", code: "machine_lost" } })}\n\n`);
      res.end();
    } else fail(res, path, 503, "machine_lost", "The machines that were tried did not answer. Nothing was charged.");
    return r;
  }

  // ---------------------------------------------------------------------------------------------- numbers

  async readTotals(): Promise<Totals | null> {
    if (!this.o.store || !this.active()) return this.totals;
    if (!this.totals) {
      const raw = await this.o.store.get("totals");
      this.totals ??= raw ? (JSON.parse(raw) as Totals) : { requests: 0, input: 0, output: 0, since: Date.now() };
    }
    return this.totals;
  }
  tally(input: number, output: number) {
    void this.readTotals().then((t) => {
      if (!t) return;
      t.requests++;
      t.input += input;
      t.output += output;
      return this.o.store!.set("totals", JSON.stringify(t));
    }).catch(() => {});
  }
  async network() {
    const totals = await this.readTotals().catch(() => null);
    const machines = this.nodes.view();
    return {
      at: Date.now(),
      localTest: Boolean(this.o.localTest),
      model: this.model.id,
      price: { inputPerMillion: PRICE.input / 1e6, outputPerMillion: PRICE.output / 1e6 },
      machines,
      online: machines.filter((n) => n.online).length,
      totals: totals && { requests: totals.requests, output: totals.output },
      paidOpen: this.onChain.fits,
      depositsOffered: DEPOSITS_OFFERED || Boolean(this.o.localTest),
      contract: isAddress(this.o.bank) ? this.o.bank : null,
    };
  }
  /** What the chain said last. Read once a minute in the background, so that no visitor can cause a read and no page waits for one. */
  onChain: { at: number | null; fits: boolean; eth: string | null } = { at: null, fits: false, eth: null };
  chainTimer: NodeJS.Timeout | null = null;
  async lookAtChain() {
    const account = this.settler?.account;
    let ok = true;
    if (this.settler && account) {
      const [pair, wei] = await Promise.all([this.ledger!.pair().catch(() => null), this.chain.rpc<string>("eth_getBalance", [account.address, "latest"]).catch(() => null)]);
      ok = pair !== null && wei !== null;
      this.onChain = { at: ok ? Date.now() : this.onChain.at, fits: pair?.operator === account.address.toLowerCase(), eth: wei === null ? "unreadable" : (Number(BigInt(wei)) / 1e18).toFixed(5) };
    }
    if (!this.closing) this.chainTimer = setTimeout(() => void this.lookAtChain(), ok ? 60_000 : 10_000);
  }
  /** Answers from memory at once: the container is healthy when this program answers, whatever the chain does. */
  health() {
    return {
      ok: true,
      configured: { store: Boolean(this.o.store), machines: this.o.nodes.length, contract: isAddress(this.o.bank), operator: Boolean(this.settler?.account) },
      holdsLease: this.lease?.held() ?? null,
      machinesOnline: this.nodes.usable().length,
      operatorFits: this.onChain.fits,
      operatorEth: this.onChain.eth,
      chainReadAt: this.onChain.at,
      storeTakesWrites: this.ledger ? !this.ledger.unsure : null,
      lastSettleRound: this.settler?.last ?? null,
      localTest: Boolean(this.o.localTest),
    };
  }

  // ---------------------------------------------------------------------------------------------- website

  toSite(req: IncomingMessage, res: ServerResponse, path: string) {
    const plain = (status: number, text: string) => {
      if (res.headersSent) return void res.destroy();
      res.writeHead(status, { "content-type": "text/plain" });
      res.end(text);
    };
    // The owner's deploy page is closed unless this computer was told to open it. The Host a visitor sends decides nothing here.
    if (!this.o.site || (!this.o.deployPage && /^\/deploy(?![a-z0-9-])/i.test(decodeSafe(path)))) return plain(404, "Not found");
    try {
      const up = http.request({ host: this.o.site.host, port: this.o.site.port, method: req.method, path: req.url, headers: passOn(req.headers) }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.on("error", () => res.destroy());
        r.pipe(res);
      });
      up.on("error", () => plain(502, "The website is starting. Reload in a moment."));
      res.on("close", () => up.destroy());
      req.on("error", () => up.destroy());
      req.pipe(up);
    } catch {
      // Something in this request cannot be written to the website. That is the visitor's request, not a reason to stop.
      plain(400, "Bad request");
    }
  }
}

/** Headers that belong to one connection and are never handed on (RFC 9110, 7.6.1), and the ones the Connection header names. */
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "expect"]);
function passOn(h: IncomingMessage["headers"]): http.OutgoingHttpHeaders {
  const named = new Set(String(h.connection ?? "").toLowerCase().split(",").map((x) => x.trim()));
  // The length says how much body follows and decides how the website reads it, so nobody can name it away.
  const out = Object.fromEntries(Object.entries(h).filter(([k]) => !HOP.has(k) && (!named.has(k) || k === "content-length" || k === "host")));
  // A body without a length is sent on in pieces again, so the website must not read it as a request without a body.
  if (h["transfer-encoding"]) out["transfer-encoding"] = "chunked";
  return { ...out, connection: "close" };
}
/** Only names we know go into the log: people paste keys into addresses. */
const ROUTES = new Set(["/v1/models", "/v1/key", "/v1/chat/completions", "/api/health", "/api/network", "/api/free", "/api/try", "/api/rpc", "/api/keys", "/api/keys/stop", "/api/keys/list"]);
const routeName = (path: string) => (ROUTES.has(path) ? path : path.startsWith("/v1") ? "/v1/?" : "/api/?");

const decodeSafe = (p: string) => {
  try {
    return decodeURIComponent(p).replace(/\/{2,}/g, "/");
  } catch {
    return "/deploy";
  }
};
const bearer = (req: IncomingMessage) => (/^Bearer (\S{1,200})$/i.exec(req.headers.authorization ?? "") ?? ["", ""])[1];

export function json(res: ServerResponse, status: number, body: unknown) {
  const s = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(s) });
  res.end(s);
}
function fail(res: ServerResponse, path: string, status: number, code: string, message: string, param?: string) {
  if (status === 429 || status === 503) res.setHeader("retry-after", "5");
  const type = status === 401 ? "authentication_error" : status >= 500 ? "server_error" : "invalid_request_error";
  // The API answers in the OpenAI error form; the pages only need the sentence.
  json(res, status, path.startsWith("/v1") ? { error: { message, type, code, param: param ?? null } } : { error: message, code });
}

/** Reads a JSON body up to `max` bytes. Undefined when it is larger, broken, or not JSON. */
async function readJson(req: IncomingMessage, max: number): Promise<unknown> {
  if (Number(req.headers["content-length"] ?? 0) > max) return undefined;
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    n += c.length;
    if (n > max) return undefined;
    parts.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    return undefined;
  }
}
