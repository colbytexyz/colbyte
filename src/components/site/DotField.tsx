"use client";

import { useEffect, useRef } from "react";

/** Dots around the edge of a block. A few light up on their own, and the ones near the pointer light up with it. */
export function DotField({ tone, gap = 12 }: { tone: "dark" | "light"; gap?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const x = c?.getContext("2d");
    if (!c || !x) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dots: { x: number; y: number; a: number; k: number; t: number }[] = [];
    let [w, h, raf, mx, my, seen] = [0, 0, 0, -999, -999, true];
    const size = () => {
      const r = c.getBoundingClientRect();
      [w, h] = [r.width, r.height];
      const d = Math.min(2, devicePixelRatio);
      c.width = w * d;
      c.height = h * d;
      x.setTransform(d, 0, 0, d, 0, 0);
      dots = [];
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let py = gap / 2; py < h; py += gap)
        for (let px = gap / 2; px < w; px += gap) {
          const edge = Math.min(px, w - px, py, h - py) / Math.min(150, w / 5);
          const keep = rnd();
          if (keep < edge) continue;
          dots.push({ x: px, y: py, a: 0.16 + (1 - Math.min(1, edge)) * 0.36 * rnd(), k: rnd(), t: rnd() * 9 });
        }
      draw(0);
    };
    const draw = (now: number) => {
      x.clearRect(0, 0, w, h);
      const light = document.documentElement.dataset.theme !== "dark" && tone === "light";
      for (const d of dots) {
        const near = Math.max(0, 1 - Math.hypot(d.x - mx, d.y - my) / 120);
        const own = d.k > 0.975 ? Math.max(0, Math.sin(now / 900 + d.t)) : 0;
        const lit = Math.max(near * 0.95, own);
        x.globalAlpha = Math.min(1, d.a + lit);
        x.fillStyle = lit > 0.12 ? (light ? "#4f7a24" : "#c8f53c") : light ? "#8f9c87" : "#7f8b83";
        x.beginPath();
        x.arc(d.x, d.y, 1.7 + lit * 1.1, 0, 7);
        x.fill();
      }
      x.globalAlpha = 1;
    };
    const loop = (now: number) => {
      if (seen) draw(now);
      raf = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      [mx, my] = [e.clientX - r.left, e.clientY - r.top];
    };
    const ro = new ResizeObserver(size);
    ro.observe(c);
    const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    io.observe(c);
    if (!still) {
      addEventListener("pointermove", move, { passive: true });
      raf = requestAnimationFrame(loop);
    }
    return () => {
      ro.disconnect();
      io.disconnect();
      removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, [tone, gap]);
  return <canvas ref={ref} className="dots" aria-hidden="true" />;
}
