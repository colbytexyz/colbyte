"use client";

import { useState } from "react";
import Link from "next/link";
import { ART } from "@/config/assets";
import { contractLive } from "@/config/contracts";
import { LIMITS, MODEL } from "@/config/network";
import { Lines } from "@/components/site/Bits";

const L = [
  { name: "Gateway", sub: "one server", line: "checks the key, then picks a machine.", rows: [["Checks", "key, budget, balance"], ["Picks", "a free machine, fastest first"], ["Waits for a place", `${LIMITS.queueWaitMs / 1000} seconds at most`], ["Keeps", "token counts, no prompts"]] },
  { name: "Machines", sub: "llama.cpp", line: "run the model and send the words back.", rows: [["Model", MODEL.name], ["Connection", "dials out, no open port"], ["Tested", "every 60 seconds"], ["Holds", "one token, no wallet"]] },
  { name: "Money", sub: "Robinhood Chain", line: "is taken only inside a budget you signed.", rows: [["Contract", contractLive ? "ColbyteBalance" : "ColbyteBalance, not deployed yet"], ["Pays in", "USDG"], ["Per wallet", "25 USDG at most"], ["Withdrawal", "one hour after asking"]] },
] as const;
const face = (y: number) => `M410 ${y}l150 84l-150 84l-150 -84z`;
const cube = (x: number, y: number, lit = false) => (
  <g key={`${x}${y}`} stroke="#5d6b4a" strokeWidth="1.2">
    <path d={`M${x} ${y - 24}l24 13.5l-24 13.5l-24 -13.5z`} fill={lit ? "#c8f53c" : "#f7faf2"} />
    <path d={`M${x - 24} ${y - 10.5}v27l24 13.5v-27z`} fill={lit ? "#dff39a" : "#e6ecdc"} /><path d={`M${x + 24} ${y - 10.5}v27l-24 13.5v-27z`} fill={lit ? "#a5d118" : "#bccbab"} />
  </g>
);

export function Layers({ button = true }: { button?: boolean }) {
  const [at, setAt] = useState(0);
  const l = L[at];
  const left = [[78, 420, "Your app"], [130, 462, "This website"], [190, 504, "A script"]] as const;
  const right = [[742, 420, "Machine 1"], [690, 462, "Machine 2"], [630, 504, "Machine 3"]] as const;
  return (
    <>
      <div className="layers">
        <div className="layers-side" data-testid="layer-side">
          <h3>{l.name}<small>{l.sub}</small></h3>
          <Lines rows={l.rows as unknown as [string, string][]} />
          <p className="note" style={{ marginTop: "auto" }}>The three machines are the planned first set. {at === 1 ? <Link href="/status">Which ones are on</Link> : null}</p>
        </div>
        <div className="layers-pic">
          <img src={ART.layers} alt="" loading="lazy" />
          <svg viewBox="0 0 820 622" role="img" aria-label="Three layers: apps reach the gateway, the gateway reaches the machines, and the money layer settles below">
            {left.map(([x, y], i) => <path key={x} className={at === 0 ? "wire hot" : "wire"} d={`M${x} ${y - 24}V${250 - i * 4}L${275 + i * 24} ${162 + i * 14}`} />)}
            {right.map(([x, y], i) => <path key={x} className={at === 1 ? "wire hot" : "wire"} d={`M${x} ${y - 24}V${330 - i * 4}L${545 - i * 24} ${252 + i * 14}`} />)}
            {[2, 1, 0].map((i) => {
              const y = 66 + i * 96;
              return (
                <g key={i} className={`slab ${i === at ? "on" : ""}`} onClick={() => setAt(i)}>
                  <path className="side" d={`M260 ${y + 84}v18l150 84v-18z`} /><path className="side2" d={`M560 ${y + 84}v18l-150 84v-18z`} /><path className="face" d={face(y)} />
                  <text transform={`matrix(.866 .5 -.866 .5 296 ${y + 82})`} x="4" y="4" style={{ fontSize: 15 }}>{L[i].name}</text>
                  {i === at ? [[410, 40], [450, 62], [372, 70], [430, 100], [490, 84]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={y + cy} r="3.4" fill="#fff" stroke="#436a1e" strokeWidth="1.6" />) : null}
                </g>
              );
            })}
            <path className={at === 2 ? "wire hot" : "wire"} d="M410 444v72" />
            {left.map(([x, y, t], i) => <g key={t}>{cube(x, y, i === 0)}<text className="at-wide" x={x + 6} y={y + 46} textAnchor="end">{t}</text></g>)}
            {right.map(([x, y, t]) => <g key={t}>{cube(x, y)}<text className="at-wide" x={x - 24} y={y + 46}>{t}</text></g>)}
            {cube(410, 540)}<text className="at-wide" x={410} y={588} textAnchor="middle">USDG contract</text>
            {/* On a phone the drawing is less than half as large, so fewer and larger words. */}
            <text className="at-small" x={14} y={568}>Your apps</text><text className="at-small" x={806} y={568} textAnchor="end">Machines 1 to 3</text><text className="at-small" x={410} y={612} textAnchor="middle">USDG contract</text>
          </svg>
        </div>
      </div>
      <div className="strip">
        <div>{button ? <Link className="btn" href="/network">See the whole path</Link> : <Link className="btn" href="/status">Machine status</Link>}</div>
        {L.map((x, i) => <button key={x.name} type="button" aria-pressed={i === at} onClick={() => setAt(i)}><span><b>{x.name}</b> {x.line}</span></button>)}
      </div>
    </>
  );
}
