import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, isIP } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isAddress } from "../src/config/brand.ts";
import { DEPLOYED } from "../src/config/contracts.ts";
import { TEST_MODEL } from "../src/config/network.ts";
import { App } from "./app.ts";
import { parseNodes } from "./nodes.ts";
import { memoryStore, redisStore } from "./store.ts";

/*
 * Starts the website on a private port and the gateway in front of it. Names of the settings are in the README; a missing one closes the
 * part that needs it and nothing else.
 */
const env = process.env;
const LOCAL = env.COLBYTE_LOCAL_TEST === "1";
const port = Number(env.PORT || 7760);
// Local test mode uses a tiny model, a store in memory and a contract of a local chain. It can only listen on this computer.
// The owner's deploy page needs its own switch, and with it the server can only be reached from this computer too.
const DEPLOY_PAGE = env.COLBYTE_LOCAL_DEPLOY === "1" && env.TRUST_PROXY_HEADERS !== "1";
const host = LOCAL || env.COLBYTE_LOCAL_DEPLOY === "1" ? "127.0.0.1" : isIP(env.HOSTNAME ?? "") ? env.HOSTNAME! : "0.0.0.0";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
const store = LOCAL ? memoryStore() : url && token ? redisStore(url, token, env.STORE_KEY_PREFIX || "colbyte:") : null;
const sitePort = await new Promise<number>((ok) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as { port: number }).port;
    s.close(() => ok(p));
  });
});
const bank = LOCAL && isAddress(env.COLBYTE_LOCAL_BALANCE) ? env.COLBYTE_LOCAL_BALANCE : DEPLOYED.balance;

// The website gets what it needs by name and nothing else, so a setting added later cannot slip through to it.
const siteEnv = Object.fromEntries(["PATH", "HOME", "TMPDIR", "NODE_OPTIONS", "TRUST_PROXY_HEADERS"].flatMap((k) => (env[k] === undefined ? [] : [[k, env[k]]])));
if (DEPLOY_PAGE) siteEnv.COLBYTE_LOCAL_DEPLOY = "1";
const standalone = [join(root, "server.js"), join(root, ".next", "standalone", "server.js")].find(existsSync);
if (!standalone) {
  console.error("The website is not built. Run: npm run build");
  process.exit(1);
}
const site = spawn(process.execPath, [standalone], { cwd: dirname(standalone), env: { ...siteEnv, NODE_ENV: "production", PORT: String(sitePort), HOSTNAME: "127.0.0.1" } as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "inherit"] });

let ending = false;
// A mistake nobody caught: say its kind (never its text, which can hold a visitor's words), let running answers end, and take the website
// along. The container then starts again with a clean state.
for (const kind of ["uncaughtException", "unhandledRejection"] as const)
  process.on(kind, (e: unknown) => {
    log(`${kind} ${e instanceof Error ? `${e.name} ${(e as { code?: string }).code ?? ""}` : "unknown"}`);
    void end(1);
  });
process.on("exit", () => site.kill("SIGKILL"));

const app = new App({
  store,
  nodes: parseNodes(env.COLBYTE_NODES),
  bank,
  rpcUrl: env.ROBINHOOD_RPC_URL,
  operatorKey: env.COLBYTE_OPERATOR_KEY,
  site: { host: "127.0.0.1", port: sitePort },
  deployPage: DEPLOY_PAGE,
  log,
  ...(LOCAL ? { localTest: true, model: TEST_MODEL, probeEveryMs: Number(env.COLBYTE_LOCAL_PROBE_MS || 15_000) } : {}),
});
await app.start(port, host);
log(`gateway on ${host}:${port}${LOCAL ? " (local test mode)" : ""}`);

async function end(code: number) {
  if (ending) return;
  ending = true;
  // Also reached when the start itself failed; then there is nothing to stop.
  await (async () => app.stop())().catch(() => {});
  site.kill("SIGTERM");
  process.exit(code);
}
process.on("SIGTERM", () => void end(0));
process.on("SIGINT", () => void end(0));
site.on("exit", () => void end(1));
