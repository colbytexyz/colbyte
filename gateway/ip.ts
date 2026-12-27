import type { IncomingMessage } from "node:http";
import { BlockList, isIP } from "node:net";

/*
 * Who is asking, for limits only. Forwarded headers count only with TRUST_PROXY_HEADERS=1 (the site then has to be reachable through the
 * proxy alone). IPv6 is counted per /64, because one home has a whole /64. `block` is the /24 or /48 around it.
 */
export type Caller = { key: string; block: string };

export function callerOf(ip: string): Caller {
  const raw = ip.trim().replace(/^\[|\]$/g, "").split("%")[0].replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIP(raw) === 4) return { key: raw, block: raw.split(".").slice(0, 3).join(".") + ".0/24" };
  if (isIP(raw) !== 6) return { key: "unknown", block: "unknown" };
  const [head, tail] = raw.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  const g = all.map((x) => (parseInt(x, 16) || 0).toString(16));
  return { key: `${g.slice(0, 4).join(":")}::/64`, block: `${g.slice(0, 3).join(":")}::/48` };
}

/** Address ranges of Cloudflare, from https://www.cloudflare.com/ips/ on 27 December 2026. */
const CLOUDFLARE = "173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32";
/** A container network or this computer: the proxy could not see who called it, so the header is all there is. */
const PRIVATE = "10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 fc00::/7 ::1/128";
const listOf = (ranges: string) => {
  const l = new BlockList();
  for (const r of ranges.split(" ")) {
    const [net, bits] = r.split("/");
    l.addSubnet(net, Number(bits), net.includes(":") ? "ipv6" : "ipv4");
  }
  return l;
};
const [edge, inside] = [listOf(CLOUDFLARE), listOf(PRIVATE)];
const plain = (ip: string) => ip.trim().replace(/^::ffff:(?=\d+\.)/i, "");
const isIn = (l: BlockList, ip: string) => isIP(ip) > 0 && l.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
const lastOf = (v: string | string[] | undefined) => plain(String(Array.isArray(v) ? v.at(-1) : (v ?? "")).split(",").at(-1) ?? "");

export function clientOf(req: IncomingMessage): Caller {
  const socket = plain(req.socket.remoteAddress ?? "");
  if (process.env.TRUST_PROXY_HEADERS !== "1") return callerOf(socket);
  const name = (process.env.CLIENT_IP_HEADER || "x-forwarded-for").toLowerCase();
  // The hop next to us is the last one; a header the proxy overwrites has only one.
  const named = lastOf(req.headers[name]);
  if (name !== "cf-connecting-ip") return callerOf(named);
  // Anyone who finds the server's own address can write this header. Our proxy always adds the address that called it; the header counts
  // only when that was Cloudflare. Without the proxy's line nobody vouches for the header.
  const hop = lastOf(req.headers["x-forwarded-for"]);
  if (!hop) return callerOf(socket);
  return callerOf(isIn(edge, hop) || isIn(inside, hop) ? named || hop : hop);
}

/**
 * Fixed windows in memory. One gateway runs at a time, so nothing has to be shared. Each kind of request has a table of its own, so one
 * that is flooded does not touch the others. A full table drops its oldest entry; it never turns a newcomer away.
 */
export class Windows {
  tables = new Map<string, Map<string, { n: number; until: number }>>();
  /** Single addresses seen per block, so that one block cannot fill a table. */
  size: number;
  perBlock: number;
  constructor(size = 20_000, perBlock = 64) {
    this.size = size;
    this.perBlock = perBlock;
  }
  hit(bucket: string, who: Caller, units: number, max: number, windowSec: number): boolean {
    // The block first: once it is over, its single addresses leave no trace. A caller over the own limit does not use up the block's.
    const block = this.at(`${bucket}|b`, who.block, windowSec);
    if (block.n + units > max * 8) return false;
    const table = this.table(bucket);
    const known = table.get(who.key);
    if ((!known || known.until <= Date.now()) && (block.keys = (block.keys ?? 0) + 1) > this.perBlock) {
      block.n += units;
      return true;
    }
    const own = this.at(bucket, who.key, windowSec);
    if (own.n + units > max) return false;
    own.n += units;
    block.n += units;
    return true;
  }
  /** Counts without a block around it. */
  one(bucket: string, key: string, units: number, max: number, windowSec: number): boolean {
    const e = this.at(bucket, key, windowSec);
    e.n += units;
    return e.n <= max;
  }
  table(bucket: string) {
    let t = this.tables.get(bucket);
    if (!t) this.tables.set(bucket, (t = new Map()));
    return t;
  }
  at(bucket: string, key: string, windowSec: number): { n: number; until: number; keys?: number } {
    const t = this.table(bucket);
    const now = Date.now();
    let e = t.get(key);
    if (!e || e.until <= now) {
      // Entries of a table all live equally long, so the first one is always the oldest.
      t.delete(key);
      while (t.size >= this.size) t.delete(t.keys().next().value!);
      t.set(key, (e = { n: 0, until: now + windowSec * 1000 }));
    }
    return e;
  }
}
