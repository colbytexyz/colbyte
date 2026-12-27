"use client";

import { useEffect, useRef } from "react";
import { ART } from "@/config/assets";

/** The little computer in the first scene. Its eyes follow the pointer; without one they look around on their own. */
export function Colby() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = 0;
    const look = (x: number, y: number) => {
      const r = el.getBoundingClientRect();
      const [dx, dy] = [x - (r.left + r.width * 0.48), y - (r.top + r.height * 0.48)];
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 260) * r.width * 0.052;
      el.style.setProperty("--ex", String((dx / d) * reach));
      el.style.setProperty("--ey", String((dy / d) * reach));
    };
    const move = (e: PointerEvent) => {
      last = Date.now();
      look(e.clientX, e.clientY);
    };
    const idle = setInterval(() => {
      if (Date.now() - last > 4000) look(Math.random() * innerWidth, Math.random() * innerHeight * 0.8);
    }, 2200);
    addEventListener("pointermove", move, { passive: true });
    return () => {
      removeEventListener("pointermove", move);
      clearInterval(idle);
    };
  }, []);
  return (
    <div className="colby" ref={ref} aria-hidden="true">
      <img src={ART.heroBody} alt="" width={1040} height={1280} />
      {[34.95, 61.2].map((left) => (
        <span key={left}>
          <span className="pupil" style={{ left: `${left}%`, top: "49%" }} />
          <span className="lid" style={{ left: `${left}%`, top: "49%" }} />
        </span>
      ))}
    </div>
  );
}
