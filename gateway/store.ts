/*
 * Storage for key hashes, budgets, use totals, free-try counters and probe results. Never for prompts or answers: nothing in this
 * program passes them to a store.
 *
 * Production uses Redis over its REST API: KV_REST_API_URL + KV_REST_API_TOKEN (or the UPSTASH_REDIS_REST_ pair). Every key gets the prefix
 * "colbyte:" (or STORE_KEY_PREFIX). Without a store the free tries and the paid API are closed.
 */
export type Store = {
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  /** Sets only when the key is free; true when it was set. */
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Adds to a counter that ends `ttlSec` after it began. */
  count(key: string, by: number, ttlSec: number): Promise<number>;
  add(key: string, member: string): Promise<void>;
  drop(key: string, member: string): Promise<void>;
  members(key: string): Promise<string[]>;
};

export function redisStore(url: string, token: string, prefix: string): Store {
  const base = url.replace(/\/$/, "");
  const run = async (...commands: (string | number)[][]): Promise<unknown[]> => {
    const res = await fetch(`${base}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(commands.map((c) => c.map(String))),
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) throw new Error(`store ${res.status}`);
    return ((await res.json()) as { result?: unknown; error?: string }[]).map((e) => {
      if (e.error) throw new Error("store refused a command");
      return e.result;
    });
  };
  const k = (key: string) => prefix + key;
  return {
    get: async (key) => (await run(["GET", k(key)]))[0] as string | null,
    mget: async (keys) => (keys.length ? ((await run(["MGET", ...keys.map(k)]))[0] as (string | null)[]) : []),
    set: async (key, value, ttl) => void (await run(ttl ? ["SET", k(key), value, "EX", ttl] : ["SET", k(key), value])),
    setNx: async (key, value, ttl) => (await run(["SET", k(key), value, "NX", "EX", ttl]))[0] === "OK",
    del: async (key) => void (await run(["DEL", k(key)])),
    count: async (key, by, ttl) => Number((await run(["INCRBY", k(key), Math.trunc(by)], ["EXPIRE", k(key), ttl, "NX"]))[0]),
    add: async (key, m) => void (await run(["SADD", k(key), m])),
    drop: async (key, m) => void (await run(["SREM", k(key), m])),
    members: async (key) => ((await run(["SMEMBERS", k(key)]))[0] as string[] | null) ?? [],
  };
}

/** For tests and local test mode. `fail` makes every call reject, like a store that is down. */
export function memoryStore(): Store & { fail: boolean; data: Map<string, string> } {
  const data = new Map<string, string>();
  const until = new Map<string, number>();
  const sets = new Map<string, Set<string>>();
  const live = (key: string) => {
    if ((until.get(key) ?? Infinity) <= Date.now()) {
      data.delete(key);
      until.delete(key);
    }
    return data.get(key) ?? null;
  };
  const s = {
    fail: false,
    data,
    async get(key: string) {
      guard();
      return live(key);
    },
    async mget(keys: string[]) {
      guard();
      return keys.map(live);
    },
    async set(key: string, value: string, ttl?: number) {
      guard();
      data.set(key, value);
      if (ttl) until.set(key, Date.now() + ttl * 1000);
      else until.delete(key);
    },
    async setNx(key: string, value: string, ttl: number) {
      guard();
      if (live(key) !== null) return false;
      data.set(key, value);
      until.set(key, Date.now() + ttl * 1000);
      return true;
    },
    async del(key: string) {
      guard();
      data.delete(key);
      until.delete(key);
    },
    async count(key: string, by: number, ttl: number) {
      guard();
      const had = live(key);
      const n = Number(had ?? 0) + Math.trunc(by);
      data.set(key, String(n));
      if (had === null) until.set(key, Date.now() + ttl * 1000);
      return n;
    },
    async add(key: string, m: string) {
      guard();
      sets.set(key, (sets.get(key) ?? new Set()).add(m));
    },
    async drop(key: string, m: string) {
      guard();
      sets.get(key)?.delete(m);
    },
    async members(key: string) {
      guard();
      return [...(sets.get(key) ?? [])];
    },
  };
  function guard() {
    if (s.fail) throw new Error("store down");
  }
  return s;
}

/**
 * One gateway writes at a time. During a deployment two servers can run side by side; only the one that holds the lease takes requests,
 * so totals kept in memory are never written over by another server. `held` ends before the lease in the store does.
 */
export class Lease {
  store: Store;
  me: string;
  ttl: number;
  goodUntil = 0;
  timer: NodeJS.Timeout | null = null;
  onChange: (held: boolean) => void = () => {};
  was = false;
  constructor(store: Store, me: string, ttlSec = 15) {
    this.store = store;
    this.me = me;
    this.ttl = ttlSec;
  }
  held() {
    return Date.now() < this.goodUntil;
  }
  async renew() {
    const start = Date.now();
    try {
      const now = await this.store.get("lease");
      let mine = false;
      if (now === this.me) {
        await this.store.set("lease", this.me, this.ttl);
        mine = true;
      } else if (now === null) mine = await this.store.setNx("lease", this.me, this.ttl);
      // A third of the time is left over: a write that began while we held the lease has ended before another server can get it.
      this.goodUntil = mine ? start + (this.ttl * 2_000) / 3 : 0;
    } catch {
      // Unknown answer: keep what we had until it runs out by itself.
    }
    this.notify();
  }
  notify() {
    const h = this.held();
    if (h !== this.was) {
      this.was = h;
      this.onChange(h);
    }
  }
  async start() {
    await this.renew();
    this.timer = setInterval(() => void this.renew(), (this.ttl * 1000) / 5);
  }
  async stop() {
    if (this.timer) clearInterval(this.timer);
    const mine = this.held();
    this.goodUntil = 0;
    this.notify();
    if (mine) await this.store.del("lease").catch(() => {});
  }
}
