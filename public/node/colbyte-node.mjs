#!/usr/bin/env node
/*
 * COLBYTE node app. Runs one open model on this machine and answers requests that the COLBYTE gateway sends.
 *
 *   COLBYTE_NODE_TOKEN=… node colbyte-node.mjs
 *
 * - It dials OUT to the gateway over TLS. No port has to be open on this machine.
 * - It holds one secret: its own token, which the team can revoke at any time. No wallet, no API key, no customer data.
 * - The inference engine (llama.cpp) and the model are downloaded once and checked against the SHA-256 sums written below.
 * - Requests are kept in memory while they are answered. This program and the engine it starts write no prompt and no answer to disk or log.
 *   Whoever controls this machine could still read them. That is why the website asks people not to send secrets.
 *
 * Settings: COLBYTE_NODE_TOKEN (or COLBYTE_NODE_TOKEN_FILE), COLBYTE_GATEWAY (default wss://colbyte.xyz/node), COLBYTE_DATA (default
 * ~/.colbyte), COLBYTE_SLOTS (requests at once, default 3), COLBYTE_CPU=1 (no graphics card; slow, for tests).
 * Needs Node.js 22 or newer. MIT License.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const VERSION = "1.0.0";
const ENGINE = "b13368";
const REL = `https://github.com/ggml-org/llama.cpp/releases/download/${ENGINE}/`;
/** Files of each build of the engine: name and SHA-256. */
const ENGINES = {
  "linux-x64-cuda": [
    ["llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz", "ded84158a9ea5af84349398dee449a17ab266584a2aa77ddfd1cf8dd7729cf82"],
    ["cudart-llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz", "c9bd3c9415eecbd5295e160845264d153e6715977be83b3469130d2900f5bc22"],
  ],
  "linux-x64-cpu": [["llama-b13368-bin-ubuntu-x64.tar.gz", "20bc773e5520fd593df1cd7f51d9845f4b7e565296fbda940db739727358ba83"]],
  "darwin-arm64-cpu": [["llama-b13368-bin-macos-arm64.tar.gz", "615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c"]],
};
const MODELS = {
  main: {
    url: "https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512-GGUF/resolve/0102285ad796bd99af90f58de616092e5630e970/Ministral-3-8B-Instruct-2512-Q5_K_M.gguf",
    sha256: "7a5454127ec772e2389f0e71a77fedb88b83d4366d8a69facd0cfd0898f04d35",
    context: 8192,
  },
  // For tests on a laptop. The public gateway refuses a machine with this model.
  tiny: {
    url: "https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/09816acd5d99df7be770d85ea30822623dab342c/SmolLM2-135M-Instruct-Q8_0.gguf",
    sha256: "5a1395716f7913741cc51d98581b9b1228d80987a9f7d3664106742eb06bba83",
    context: 4096,
  },
};

const env = process.env;
const say = (s) => console.log(`${new Date().toISOString()} ${s}`);
const die = (s) => {
  say(`stopped: ${s}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const token = (env.COLBYTE_NODE_TOKEN || (env.COLBYTE_NODE_TOKEN_FILE ? readFileSync(env.COLBYTE_NODE_TOKEN_FILE, "utf8") : "")).trim();
if (!token) die("COLBYTE_NODE_TOKEN is missing.");
const gateway = env.COLBYTE_GATEWAY || "wss://colbyte.xyz/node";
if (!/^wss:\/\//.test(gateway) && !/^ws:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(gateway)) die("COLBYTE_GATEWAY must start with wss://");
const model = MODELS[env.COLBYTE_MODEL || "main"] ?? die("COLBYTE_MODEL can be main or tiny.");
const slots = Math.min(16, Math.max(1, Number(env.COLBYTE_SLOTS) || 3));
const cpu = env.COLBYTE_CPU === "1" || process.platform === "darwin";
const kind = `${process.platform}-${process.arch}-${cpu ? "cpu" : "cuda"}`;
const files = ENGINES[kind] ?? die(`No engine build for ${kind}.`);
const data = env.COLBYTE_DATA || join(homedir(), ".colbyte");
mkdirSync(data, { recursive: true });

// ------------------------------------------------------------------------------------------------ downloads

async function sha256(path) {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), h);
  return h.digest("hex");
}
/** Downloads a file once, goes on where a broken download stopped, and accepts it only with the right SHA-256. */
async function fetchFile(url, path, want) {
  if (existsSync(path)) {
    if ((await sha256(path)) === want) return;
    rmSync(path);
  }
  const part = `${path}.part`;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const have = existsSync(part) ? statSync(part).size : 0;
      say(`download ${path.split("/").pop()}${have ? ` from ${Math.round(have / 1e6)} MB` : ""}`);
      const r = await fetch(url, { headers: have ? { range: `bytes=${have}-` } : {} });
      if (r.status !== 416) {
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        await pipeline(Readable.fromWeb(r.body), createWriteStream(part, { flags: r.status === 206 ? "a" : "w" }));
      }
      if ((await sha256(part)) !== want) {
        rmSync(part);
        throw new Error("wrong SHA-256, file removed");
      }
      renameSync(part, path);
      return;
    } catch (e) {
      say(`download failed (${attempt} of 6): ${e.message}`);
      await sleep(3000 * attempt);
    }
  }
  die("a file could not be downloaded.");
}

async function prepare() {
  const home = join(data, `engine-${ENGINE}-${kind}`);
  if (!existsSync(join(home, "ok"))) {
    rmSync(home, { recursive: true, force: true });
    mkdirSync(home, { recursive: true });
    for (const [name, sum] of files) {
      const tar = join(data, name);
      await fetchFile(REL + name, tar, sum);
      execFileSync("tar", ["xzf", tar, "-C", home, "--strip-components=1"]);
      rmSync(tar);
    }
    writeFileSync(join(home, "ok"), "");
  }
  const file = join(data, `${model.sha256.slice(0, 16)}.gguf`);
  // The sum is computed at every start: the gateway is told what is really on this disk.
  await fetchFile(model.url, file, model.sha256);
  return { home, file };
}

// ------------------------------------------------------------------------------------------------ engine

const inner = randomBytes(24).toString("hex");
let port = 0;
let ready = false;
let engine = null;
let stopping = false;

const freePort = () =>
  new Promise((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
  });

/** If this app was killed the hard way, its engine lives on and keeps the memory of the card. Its number is noted, so the next start can end it. */
const note = join(data, `engine-${createHash("sha256").update(token).digest("hex").slice(0, 12)}.pid`);
function commandOf(pid) {
  try {
    if (existsSync("/proc/self/cmdline")) return readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
    return execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  } catch {
    return "";
  }
}
async function endOldEngine(home) {
  const pid = existsSync(note) ? Number(readFileSync(note, "utf8")) : 0;
  // Only a process that is still our own engine: the number may belong to something else by now.
  const ours = () => Number.isInteger(pid) && pid > 1 && commandOf(pid).startsWith(join(home, "llama-server"));
  if (!ours()) return;
  say("ending the engine of an earlier start");
  process.kill(pid, "SIGKILL");
  for (let i = 0; i < 50 && ours(); i++) await sleep(100);
}

async function runEngine({ home, file }) {
  await endOldEngine(home);
  for (let fails = 0; !stopping; fails++) {
    port = await freePort();
    const args = ["-m", file, "--host", "127.0.0.1", "--port", String(port), "-c", String(model.context * slots), "-np", String(slots), "--no-ui", "--no-slots", "--cache-ram", "0", "--log-disable"];
    if (cpu) args.push("--device", "none", "-t", env.COLBYTE_THREADS || "4");
    else args.push("-ngl", "999");
    const { COLBYTE_NODE_TOKEN, ...clean } = env;
    void COLBYTE_NODE_TOKEN;
    engine = spawn(join(home, "llama-server"), args, {
      stdio: "ignore",
      env: { ...clean, LLAMA_API_KEY: inner, LD_LIBRARY_PATH: [home, env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
    });
    if (engine.pid) writeFileSync(note, String(engine.pid));
    const gone = new Promise((r) => {
      engine.on("exit", r);
      engine.on("error", r);
    });
    const began = Date.now();
    await gone;
    ready = false;
    tellState();
    if (stopping) return;
    if (Date.now() - began > 600_000) fails = 0;
    const wait = Math.min(60_000, 2000 * 2 ** fails);
    say(`the engine ended, start again in ${wait / 1000} s`);
    await sleep(wait);
  }
}
async function watchEngine() {
  while (!stopping) {
    const ok = port ? await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false) : false;
    if (ok !== ready) {
      ready = ok;
      say(ok ? "the model is ready" : "the model is not answering");
      tellState();
    }
    await sleep(ready ? 5000 : 500);
  }
}

function gpuName() {
  if (cpu) return "CPU only";
  try {
    return execFileSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"], { timeout: 8000 }).toString().trim().split("\n")[0];
  } catch {
    return die("nvidia-smi did not answer. This machine shows no NVIDIA card.");
  }
}

// ------------------------------------------------------------------------------------------------ requests

const jobs = new Map();
let ws = null;
const send = (m) => {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
};
const tellState = () => send({ t: "state", ready });

/** What the engine said about a request it did not take: too long, not readable for the model, or a fault of its own. */
const whyNot = (status, type) => (type === "exceed_context_size_error" ? "too_long" : status === 400 && type === "invalid_request_error" ? "bad_request" : "engine");

async function answer(id, job) {
  const stop = new AbortController();
  jobs.set(id, stop);
  let input = 0;
  let output = 0;
  let finish = null;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${inner}` },
      // The gateway already checked the request. Prompts of different people never share a cache.
      body: JSON.stringify({ temperature: 0.2, ...job, stream: true, stream_options: { include_usage: true }, timings_per_token: true, cache_prompt: false }),
      signal: stop.signal,
    });
    if (!r.ok) {
      const e = await r.json().catch(() => null);
      return send({ t: "fail", id, why: whyNot(r.status, e?.error?.type) });
    }
    let rest = "";
    const text = new TextDecoder();
    for await (const part of r.body) {
      rest += text.decode(part, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
        const d = JSON.parse(line.slice(6));
        if (d.error) return send({ t: "fail", id, why: "engine" });
        if (d.timings) [input, output] = [d.timings.cache_n + d.timings.prompt_n, d.timings.predicted_n];
        if (d.usage) [input, output] = [d.usage.prompt_tokens, d.usage.completion_tokens];
        const c = d.choices?.[0];
        if (c?.finish_reason) finish = c.finish_reason;
        if (c?.delta?.content) send({ t: "text", id, text: c.delta.content, input, output });
      }
    }
    send(finish ? { t: "done", id, finish, input, output } : { t: "fail", id, why: "engine" });
  } catch {
    if (!stop.signal.aborted) send({ t: "fail", id, why: "engine" });
  } finally {
    jobs.delete(id);
  }
}

// ------------------------------------------------------------------------------------------------ gateway

async function connect(gpu) {
  for (let fails = 0; !stopping; fails++) {
    const why = await new Promise((over) => {
      let heard = Date.now();
      const sock = new WebSocket(gateway);
      ws = sock;
      const quiet = setInterval(() => {
        if (Date.now() - heard > 30_000) {
          sock.close();
          finish("no sign of life");
        }
      }, 5000);
      const finish = (w) => {
        clearInterval(quiet);
        for (const s of jobs.values()) s.abort();
        over(w);
      };
      sock.onopen = () => sock.send(JSON.stringify({ t: "hello", token, model: model.sha256, slots, engine: `llama.cpp ${ENGINE}`, gpu, version: VERSION }));
      sock.onmessage = (e) => {
        heard = Date.now();
        const m = JSON.parse(e.data);
        if (m.t === "welcome") {
          fails = 0;
          say(`connected as ${m.id}`);
          tellState();
        } else if (m.t === "ping") tellState();
        else if (m.t === "job") void answer(m.id, m.job);
        else if (m.t === "cancel") jobs.get(m.id)?.abort();
      };
      sock.onclose = (e) => finish(e.reason || `closed ${e.code}`);
      sock.onerror = () => {};
    });
    ws = null;
    if (stopping) return;
    if (/unknown token|wrong model/.test(why)) say(`the gateway refused this machine: ${why}`);
    const wait = Math.min(60_000, 1000 * 2 ** Math.min(fails, 6)) * (0.7 + Math.random() * 0.6);
    say(`not connected (${why}), next try in ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
}

for (const s of ["SIGTERM", "SIGINT"])
  process.on(s, () => {
    stopping = true;
    ws?.close();
    engine?.kill("SIGTERM");
    setTimeout(() => process.exit(0), 1500);
  });

say(`COLBYTE node ${VERSION}, ${kind}, ${slots} requests at once`);
const gpu = gpuName();
const ready_ = await prepare();
void watchEngine();
void connect(gpu);
await runEngine(ready_);
