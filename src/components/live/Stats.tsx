"use client";

import { useEffect, useRef, useState } from "react";
import { PRICE } from "@/config/network";
import { useNetwork } from "./useNetwork";

/** Counts up to a number that was read; shows a dash until then. */
function Count({ to }: { to: number | null }) {
  const [v, setV] = useState<number | null>(null);
  const from = useRef(0);
  useEffect(() => {
    if (to === null) return;
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden || to === from.current;
    const [a, t0] = [from.current, performance.now()];
    let raf = 0;
    const step = (now: number) => {
      const p = quick ? 1 : Math.min(1, (now - t0) / 900);
      setV(Math.round(a + (to - a) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = to;
    };
    raf = requestAnimationFrame(step);
    const late = setTimeout(() => setV(to), 1200);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
    };
  }, [to]);
  return <>{v === null ? "–" : v.toLocaleString("en-US")}</>;
}

export function Stats() {
  const n = useNetwork();
  const net = n && n !== "down" ? n : null;
  return (
    <dl className="stats" data-testid="stats">
      <div><dt>Machines online</dt><dd><Count to={net ? net.online : null} /></dd></div>
      <div><dt>Answers so far</dt><dd><Count to={net?.totals ? net.totals.requests : null} /></dd></div>
      <div><dt>{net?.online ? "Open models served" : "Open models planned"}</dt><dd>1</dd></div>
      <div><dt>USDG per million input tokens</dt><dd>{(PRICE.input / 1e6).toFixed(2)}</dd></div>
    </dl>
  );
}
