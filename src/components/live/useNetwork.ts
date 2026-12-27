"use client";

import { useSyncExternalStore } from "react";

type Test = { at: number; ok: boolean; firstMs: number | null; ms: number | null; tokens: number | null };
export type Machine = {
  id: string; online: boolean; since: number | null; slots: number | null; busy: number; gpu: string | null; engine: string | null;
  firstProbe: number | null; last: Test | null; lastOk: Test | null;
  day: [number, number]; week: [number, number]; hours: Record<string, [number, number]>;
};
export type Network = {
  at: number; localTest: boolean; model: string; machines: Machine[]; online: number; totals: { requests: number; output: number } | null;
  paidOpen: boolean; depositsOffered: boolean; contract: string | null;
};

/* One poll for the whole page, whatever number of parts read it. null: not read yet. "down": the gateway did not answer. */
let state: Network | null | "down" = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
export async function refreshNetwork() {
  if (document.hidden && state) return;
  const r = await fetch("/api/network", { cache: "no-store" }).then((x) => (x.ok ? (x.json() as Promise<Network>) : null), () => null);
  state = r ?? "down";
  listeners.forEach((f) => f());
}
function subscribe(f: () => void) {
  listeners.add(f);
  if (!timer) {
    timer = setInterval(refreshNetwork, 15_000);
    void refreshNetwork();
  }
  return () => {
    listeners.delete(f);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
export const useNetwork = () => useSyncExternalStore(subscribe, () => state, () => null);
