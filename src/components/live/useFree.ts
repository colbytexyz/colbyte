"use client";

import { useCallback, useEffect, useState } from "react";
import { useNetwork } from "./useNetwork";

type Free = { left: number; perVisitor: number; open: boolean; why: "not_configured" | "no_machine" | "used_up" | null };

/** Whether a free question would be answered now, and if not, why. Asked again when machines come or go, and after each question. */
export function useFree() {
  const net = useNetwork();
  const online = net && net !== "down" ? net.online : null;
  const [free, setFree] = useState<Free | null | "down">(null);
  const again = useCallback(() => fetch("/api/free", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Free>) : null), () => null).then((v) => setFree(v ?? "down")), []);
  useEffect(() => {
    void again();
  }, [again, online]);
  const known = free !== null && free !== "down" ? free : null;
  const reason =
    free === null ? "Looking for a machine." : free === "down" ? "The gateway did not answer." : free.open ? null
      : free.why === "not_configured" ? "Free questions are not open yet." : free.why === "used_up" ? "The free questions for today are used up. They start again at 00:00 UTC." : "No machine is online, so nothing can answer yet.";
  return { free: known, reason, again };
}
