import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { WebSocket } from "ws";
import { LIMITS, MODEL, PROBE } from "../src/config/network.ts";
import { promptCeiling, promptRange, type Job, type PromptRange } from "./request.ts";
import type { Store } from "./store.ts";

/*
 * Machines dial in over a WebSocket, show their own token and wait for work. This file knows who is connected, sends each request to a
 * healthy machine, and measures every machine with a real request each minute.
 */

export type NodeRecord = { id: string; tokenHash: string; /** Requests at once, when it differs from the usual number. */ slots?: number };

/** COLBYTE_NODES = "a:<sha256 of the token>,b:<sha256>:2". The number at the end is optional: requests at once, 1 to 16. Removing an entry and restarting the gateway revokes that machine. */
export function parseNodes(v: string | undefined): NodeRecord[] {
  const out: NodeRecord[] = [];
  for (const part of (v ?? "").split(/[\s,]+/).filter(Boolean)) {
    const [id, hash, slots, ...rest] = part.split(":");
    if (rest.length || (slots !== undefined && !/^([1-9]|1[0-6])$/.test(slots)) || !/^[a-z0-9-]{1,24}$/.test(id) || !/^[0-9a-f]{64}$/.test(hash ?? "") || out.some((n) => n.id === id)) throw new Error("COLBYTE_NODES has a wrong entry. Expected name:sha256,name:sha256");
    out.push({ id, tokenHash: hash, ...(slots ? { slots: Number(slots) } : {}) });
  }
  return out;
}

export type JobResult =
  | { ok: true; finish: "stop" | "length"; input: number; output: number }
  | { ok: false; started: boolean; reason: "lost" | "slow" | "stalled" | "refused" | "aborted" | "too_long" | "bad_request"; input: number; output: number };
type Running = {
  onDelta: (text: string) => void;
  done: (r: JobResult) => void;
  started: boolean;
  input: number;
  output: number;
  /** Pieces and bytes of text that really arrived. */
  deltas: number;
  bytes: number;
  maxTokens: number;
  prompt: PromptRange;
  /** Its bytes alone show that the prompt has room, so it cannot be too long. */
  fits: boolean;
  /** A text of the caller may have ended the answer before its first word. */
  stop: boolean;
  at: number;
  /** Our own check of the machine. It says that the machine is there, not that it serves people. */
  test: boolean;
  timer: NodeJS.Timeout;
};
export type Probe = { at: number; ok: boolean; firstMs: number | null; ms: number | null; tokens: number | null };
type History = { first: number; last: Probe[]; hours: Record<string, [number, number]> };
export type Connected = {
  id: string;
  ws: WebSocket;
  since: number;
  ready: boolean;
  slots: number;
  engine: string;
  gpu: string;
  jobs: Map<string, Running>;
  /** Places given away and not yet filled by run(). */
  promised: number;
  seen: number;
  /** Failures in a row; a machine that just failed rests for a while. Only a real answer clears this, not a new connection or a test. */
  bad: number;
  restUntil: number;
  /** When our own test was last sent because a request had brought no word. */
  askedAt: number;
  /** Messages that belong to no running request, since the last beat. */
  stray: number;
};

const sha = (s: string) => createHash("sha256").update(s).digest();
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[^\w .,:()+/-]/g, "").slice(0, n) : "");
const count = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** More than the rest of all answers a machine can have running, within five seconds. */
const STRAY = 10_000;

type Wait = { exclude: Set<string>; give: (n: Connected | null) => void };
export type NodesOptions = { modelHash: string; accept: () => boolean; probeEveryMs?: number; limits?: { firstTokenMs?: number; stallMs?: number; queueWaitMs?: number } };

export class Nodes {
  records: NodeRecord[];
  store: Store | null;
  o: NodesOptions;
  on = new Map<string, Connected>();
  history = new Map<string, History>();
  queue: Wait[] = [];
  /** Failures of machines that are not connected right now. */
  marks = new Map<string, { bad: number; restUntil: number }>();
  freeRunning = 0;
  loops: NodeJS.Timeout[] = [];
  firstTokenMs: number;
  stallMs: number;
  queueWaitMs: number;
  totalMs: number = LIMITS.totalMs;
  leastWords: number = LIMITS.leastWords;

  constructor(records: NodeRecord[], store: Store | null, o: NodesOptions) {
    this.records = records;
    this.store = store;
    this.o = o;
    this.firstTokenMs = o.limits?.firstTokenMs ?? LIMITS.firstTokenMs;
    this.stallMs = o.limits?.stallMs ?? LIMITS.stallMs;
    this.queueWaitMs = o.limits?.queueWaitMs ?? LIMITS.queueWaitMs;
  }

  start() {
    this.loops.push(setInterval(() => this.beat(), 5_000), setInterval(() => void this.probeAll(), this.o.probeEveryMs ?? PROBE.everyMs));
  }
  stop() {
    this.loops.forEach(clearInterval);
    for (const n of this.on.values()) n.ws.close(1001, "gateway stops");
  }

  // ---------------------------------------------------------------------------------------------- connections

  accept(ws: WebSocket) {
    // First of all: a broken frame raises an error on the socket, and an error nobody listens to ends the whole program.
    ws.on("error", () => ws.terminate());
    if (!this.o.accept()) return ws.close(1013, "try again");
    const timer = setTimeout(() => ws.close(4001, "no hello"), 5_000);
    ws.once("close", () => clearTimeout(timer));
    ws.once("message", (raw) => {
      clearTimeout(timer);
      const m = read(raw);
      const hash = sha(typeof m?.token === "string" ? m.token : "");
      // Every record is compared, so the time taken says nothing about which one matched.
      let who: NodeRecord | null = null;
      for (const r of this.records) if (timingSafeEqual(hash, Buffer.from(r.tokenHash, "hex"))) who = r;
      if (m?.t !== "hello" || !who) return ws.close(4003, "unknown token");
      if (m.model !== this.o.modelHash) return ws.close(4004, "wrong model file");
      const before = this.on.get(who.id);
      before?.ws.close(4000, "replaced by a newer connection");
      const mark = before ?? this.marks.get(who.id);
      const n: Connected = {
        id: who.id,
        ws,
        since: Date.now(),
        ready: false,
        // A machine may offer less than its share, never more.
        slots: Math.min(who.slots ?? LIMITS.slotsPerMachine, Math.max(1, count(m.slots))),
        engine: clean(m.engine, 40),
        gpu: clean(m.gpu, 60),
        jobs: new Map(),
        promised: 0,
        seen: Date.now(),
        bad: mark?.bad ?? 0,
        restUntil: mark?.restUntil ?? 0,
        askedAt: 0,
        stray: 0,
      };
      this.on.set(who.id, n);
      ws.on("message", (x) => this.hear(n, read(x)));
      ws.on("close", () => this.lose(n));
      ws.send(JSON.stringify({ t: "welcome", id: who.id }));
    });
  }

  hear(n: Connected, m: Record<string, unknown> | null) {
    n.seen = Date.now();
    if (n.ws.readyState !== 1) return;
    if (!m) return this.cut(n, "not a message");
    if (m.t === "state") {
      const was = n.ready;
      n.ready = m.ready === true;
      if (n.ready && !was) {
        if (this.on.get(n.id) === n) void this.probe(n);
        this.pump();
      }
      if (++n.stray > STRAY) this.cut(n, "too many messages");
      return;
    }
    const j = typeof m.id === "string" ? n.jobs.get(m.id) : undefined;
    if (!j) {
      // The rest of a cancelled answer may still arrive; more than that is a flood.
      if (++n.stray > STRAY) this.cut(n, "too many messages");
      return;
    }
    const id = m.id as string;
    // Counts come from the machine; the gateway holds them against what it can see itself: the text it sent and the text it passed on.
    j.input = Math.min(j.prompt.most, Math.max(j.prompt.least, j.input, count(m.input)));
    const written = () => Math.min(j.maxTokens, j.bytes, Math.max(j.output, j.deltas, count(m.output)));
    if (m.t === "text" && typeof m.text === "string") {
      // An empty piece is no sign of life: the clock runs on.
      if (!m.text) return;
      const size = Buffer.byteLength(m.text);
      j.deltas++;
      j.bytes += size;
      // A piece holds at least one token, so there cannot be more pieces than tokens.
      if (size > LIMITS.pieceBytes || j.deltas > j.maxTokens + 8 || j.bytes > j.maxTokens * LIMITS.bytesPerToken + LIMITS.pieceBytes) return this.cut(n, "too much text");
      j.started = true;
      j.output = written();
      j.onDelta(m.text);
      clearTimeout(j.timer);
      j.timer = setTimeout(() => this.end(n, id, "stalled"), this.stallMs);
    } else if (m.t === "done") {
      // No text, no tokens: nobody pays for an empty answer.
      const output = written();
      n.jobs.delete(id);
      clearTimeout(j.timer);
      if (output && !j.test) [n.bad, n.restUntil] = [0, 0];
      else if (!output && !j.test && !j.stop) this.doubt(n);
      j.done({ ok: true, finish: m.finish === "length" ? "length" : "stop", input: output ? j.input : 0, output });
      this.pump();
    } else if (m.t === "fail") {
      // A machine may say that the request was the problem, but only before its first word, and never about our own test.
      const why = (m.why === "too_long" || m.why === "bad_request") && !j.started && !j.test ? m.why : "refused";
      const wrong = why === "too_long" && j.fits;
      if (wrong) this.blame(n);
      this.end(n, id, wrong ? "refused" : why, false);
    }
  }

  /** Ends a job without a result. `tell` also stops the machine from going on with it. */
  end(n: Connected, id: string, reason: Exclude<JobResult, { ok: true }>["reason"], tell = true) {
    const j = n.jobs.get(id);
    if (!j) return;
    n.jobs.delete(id);
    clearTimeout(j.timer);
    if (tell && n.ws.readyState === 1) n.ws.send(JSON.stringify({ t: "cancel", id }));
    // A request can be made so that the engine refuses it, so a refusal alone is no proof against the machine. See serve() and doubt().
    if (reason === "slow" || reason === "stalled" || (reason === "refused" && (j.started || j.test))) this.blame(n);
    j.done({ ok: false, started: j.started, reason, input: j.input, output: j.output });
    this.pump();
  }

  blame(n: Connected) {
    n.bad++;
    n.restUntil = Date.now() + Math.min(600_000, 2_000 * 2 ** n.bad);
  }
  /**
   * A request brought no word, and it is open whose fault that is. Users choose their requests, so theirs never decide it, however many
   * there are: the machine gets our own question, and rests only when it fails that.
   */
  doubt(n: Connected) {
    if (Date.now() - n.askedAt < LIMITS.doubtMs || n.jobs.size + n.promised >= n.slots) return;
    n.askedAt = Date.now();
    void this.probe(n);
  }
  /** The first word is late. Reading prompts takes time, also those of others on the same machine, so the limit grows with them. */
  late(n: Connected, id: string) {
    const j = n.jobs.get(id);
    if (!j) return;
    const reading = [...n.jobs.values()].reduce((s, x) => s + x.prompt.most, 0);
    const left = j.at + this.firstTokenMs + reading * LIMITS.readMs - Date.now();
    if (left > 0) j.timer = setTimeout(() => this.late(n, id), left);
    else this.end(n, id, "slow");
  }
  /** The time for one answer is over. A machine that wrote all along did nothing wrong: the answer ends here, like one that reached max_tokens. */
  over(n: Connected, id: string) {
    const j = n.jobs.get(id);
    if (!j) return;
    if (j.output < this.leastWords) return this.end(n, id, "stalled");
    n.jobs.delete(id);
    clearTimeout(j.timer);
    if (n.ws.readyState === 1) n.ws.send(JSON.stringify({ t: "cancel", id }));
    j.done({ ok: true, finish: "length", input: j.input, output: j.output });
    this.pump();
  }
  /** Drops a machine that breaks the rules. What it was writing ends as a broken-off answer. */
  cut(n: Connected, why: string) {
    if (n.ws.readyState !== 1) return;
    n.ws.close(4008, why);
    // It may not answer the close; this also stops reading what it still sends.
    n.ws.terminate();
    this.blame(n);
  }

  lose(n: Connected) {
    // Leaving in the middle of an answer counts once, however many answers ran. When the gateway itself hangs up it does not count.
    if (n.jobs.size && this.o.accept() && this.on.get(n.id) === n) this.blame(n);
    if (this.on.get(n.id) === n) {
      this.on.delete(n.id);
      this.marks.set(n.id, { bad: n.bad, restUntil: n.restUntil });
    }
    n.ready = false;
    for (const id of [...n.jobs.keys()]) this.end(n, id, "lost", false);
  }

  beat() {
    for (const n of this.on.values()) {
      n.stray = 0;
      if (Date.now() - n.seen > 25_000) n.ws.terminate();
      else if (n.ws.readyState === 1) n.ws.send('{"t":"ping"}');
    }
    this.pump();
  }

  // ---------------------------------------------------------------------------------------------- routing

  usable(exclude: Set<string> = new Set()): Connected[] {
    const now = Date.now();
    return [...this.on.values()].filter((n) => n.ready && n.ws.readyState === 1 && now >= n.restUntil && !exclude.has(n.id));
  }
  slots() {
    return this.usable().reduce((s, n) => s + n.slots, 0);
  }
  /** The least busy machine with a free place; between equals the one that answered its last probe fastest. */
  pick(exclude: Set<string>): Connected | null {
    const speed = (n: Connected) => this.history.get(n.id)?.last.findLast((p) => p.ok)?.firstMs ?? 1e9;
    const load = (n: Connected) => (n.jobs.size + n.promised) / n.slots;
    // After a failure a machine gets one request at a time until it has answered one.
    return this.usable(exclude).filter((n) => load(n) < 1 && !(n.bad && n.jobs.size + n.promised)).sort((a, b) => load(a) - load(b) || speed(a) - speed(b))[0] ?? null;
  }
  take(exclude: Set<string>): Connected | null {
    const n = this.pick(exclude);
    if (n) n.promised++;
    return n;
  }
  freeAllowed() {
    return this.queue.length === 0 && this.freeRunning < Math.max(1, Math.floor(this.slots() / 3)) && this.pick(new Set()) !== null;
  }
  /** Waits in line for a place. Null when the line is full, the wait is over, or the caller left. */
  place(exclude: Set<string>, signal: AbortSignal): Promise<Connected | null> {
    if (signal.aborted || this.usable(exclude).length === 0) return Promise.resolve(null);
    if (this.queue.length === 0) {
      const now = this.take(exclude);
      if (now) return Promise.resolve(now);
    }
    if (this.queue.length >= LIMITS.queue) return Promise.resolve(null);
    return new Promise((resolve) => {
      const w: Wait = {
        exclude,
        give: (n) => {
          clearTimeout(t);
          signal.removeEventListener("abort", leave);
          this.queue = this.queue.filter((x) => x !== w);
          resolve(n);
        },
      };
      const leave = () => w.give(null);
      const t = setTimeout(leave, this.queueWaitMs);
      signal.addEventListener("abort", leave);
      this.queue.push(w);
    });
  }
  /** Hands free places to those who wait. */
  pump() {
    for (const w of [...this.queue]) {
      const n = this.pick(w.exclude);
      if (n) {
        n.promised++;
        w.give(n);
      } else if (this.usable(w.exclude).length === 0) w.give(null);
    }
  }

  run(n: Connected, job: Job, prompt: PromptRange, onDelta: (t: string) => void, signal: AbortSignal, test = false): Promise<JobResult> {
    return new Promise((resolve) => {
      const id = randomBytes(9).toString("base64url");
      const total = setTimeout(() => this.over(n, id), this.totalMs);
      const leave = () => this.end(n, id, "aborted");
      const done = (r: JobResult) => {
        clearTimeout(total);
        signal.removeEventListener("abort", leave);
        resolve(r);
      };
      n.jobs.set(id, { onDelta, done, started: false, input: 0, output: 0, deltas: 0, bytes: 0, maxTokens: job.max_tokens, prompt, fits: promptCeiling(job.messages) < MODEL.context, stop: Boolean(job.stop), at: Date.now(), test, timer: setTimeout(() => this.late(n, id), this.firstTokenMs) });
      if (signal.aborted) return leave();
      signal.addEventListener("abort", leave);
      n.ws.send(JSON.stringify({ t: "job", id, job }), (e) => e && this.end(n, id, "lost", false));
    });
  }

  /**
   * One request from start to end. Before the first word a failed machine is replaced by another one; after it the answer stops,
   * because a second machine would begin a different text.
   *
   * When a machine says that the request itself cannot be answered, one other machine is asked. Engine and model are the same everywhere:
   * if it agrees, the request is the problem and no machine is blamed. Whoever refused a request that another machine then answers rests.
   */
  async serve(job: Job, prompt: PromptRange, onDelta: (t: string) => void, signal: AbortSignal): Promise<{ result: JobResult | null; node: string | null; tries: number }> {
    const exclude = new Set<string>();
    let result: JobResult | null = null;
    let node: string | null = null;
    let tries = 0;
    let claim: { by: Connected; result: JobResult } | null = null;
    const refused: Connected[] = [];
    while (tries < LIMITS.attempts) {
      // For a second opinion nobody waits in line.
      const n: Connected | null = claim ? this.take(exclude) : await this.place(exclude, signal);
      if (!n) break;
      n.promised--;
      tries++;
      node = n.id;
      result = await this.run(n, job, prompt, onDelta, signal);
      if (result.ok || result.started) {
        if (result.ok ? result.output : result.started) for (const m of refused) if (Date.now() >= m.restUntil) this.blame(m);
        return { result, node, tries };
      }
      if (result.reason === "aborted") break;
      if (["too_long", "bad_request", "refused"].includes(result.reason)) refused.push(n);
      if (result.reason === "too_long" || result.reason === "bad_request") {
        if (claim) return { result, node, tries };
        claim = { by: n, result };
      }
      exclude.add(n.id);
    }
    // Nobody could show who is right. A prompt that may be too long needs no further question.
    if (!signal.aborted) for (const m of refused) if (m !== claim?.by || (!claim.result.ok && claim.result.reason === "bad_request")) this.doubt(m);
    if (claim && !signal.aborted) {
      return { result: claim.result, node: claim.by.id, tries };
    }
    return { result, node, tries };
  }

  // ---------------------------------------------------------------------------------------------- measuring

  async load() {
    if (!this.store) return;
    for (const r of this.records) {
      const raw = await this.store.get(`hist:${r.id}`).catch(() => null);
      if (raw) this.history.set(r.id, JSON.parse(raw) as History);
    }
  }
  async note(id: string, p: Probe) {
    const h = this.history.get(id) ?? { first: 0, last: [], hours: {} };
    // A machine enters the record with its first answer; before that there is nothing to measure.
    if (!h.first && !p.ok) return;
    if (!h.first) h.first = p.at;
    h.last = [...h.last, p].slice(-PROBE.keepLast);
    const hour = Math.floor(p.at / 3_600_000);
    const cell = (h.hours[hour] ??= [0, 0]);
    cell[p.ok ? 0 : 1]++;
    for (const k of Object.keys(h.hours)) if (Number(k) <= hour - PROBE.keepHours) delete h.hours[k];
    this.history.set(id, h);
    await this.store?.set(`hist:${id}`, JSON.stringify(h)).catch(() => {});
  }
  async probeAll() {
    if (!this.o.accept()) return;
    await Promise.all(this.records.map((r) => {
      const n = this.on.get(r.id);
      return n ? this.probe(n) : this.note(r.id, { at: Date.now(), ok: false, firstMs: null, ms: null, tokens: null });
    }));
  }
  /** A real, short request to one machine. Skipped while all its places are taken: being busy is not a fault. */
  async probe(n: Connected) {
    if (n.jobs.size + n.promised >= n.slots) return;
    const at = Date.now();
    if (!n.ready || n.ws.readyState !== 1) return this.note(n.id, { at, ok: false, firstMs: null, ms: null, tokens: null });
    let first = 0;
    const job: Job = { messages: [{ role: "system", content: "Answer briefly." }, { role: "user", content: "Count from one to ten in words." }], max_tokens: 24, temperature: 0 };
    const r = await this.run(n, job, promptRange(job.messages), () => (first ||= Date.now()), new AbortController().signal, true);
    const ok = r.ok && first > 0;
    // Not a word to a question that has an answer.
    if (r.ok && !first) this.blame(n);
    await this.note(n.id, { at, ok, firstMs: ok ? first - at : null, ms: ok ? Date.now() - at : null, tokens: ok ? r.output : null });
  }

  view() {
    return this.records.flatMap((r) => {
      const h = this.history.get(r.id);
      const n = this.on.get(r.id);
      if (!h && !n) return [];
      const day = Math.floor(Date.now() / 3_600_000) - 24;
      const sum = (from: number) => Object.entries(h?.hours ?? {}).reduce((a, [k, [ok, bad]]) => (Number(k) > from ? [a[0] + ok, a[1] + ok + bad] : a), [0, 0]);
      return [{
        id: r.id,
        online: Boolean(n?.ready),
        since: n?.ready ? n.since : null,
        slots: n?.slots ?? null,
        busy: n?.jobs.size ?? 0,
        gpu: n?.gpu || null,
        engine: n?.engine || null,
        firstProbe: h?.first ?? null,
        last: h?.last.at(-1) ?? null,
        lastOk: h?.last.findLast((p) => p.ok) ?? null,
        recent: (h?.last ?? []).map((p) => [p.at, p.ok ? p.firstMs : null] as const),
        day: sum(day),
        week: sum(day - 144),
        hours: h?.hours ?? {},
      }];
    });
  }
}

function read(raw: unknown): Record<string, unknown> | null {
  try {
    const v = JSON.parse(String(raw)) as unknown;
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
