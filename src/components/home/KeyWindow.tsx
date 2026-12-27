"use client";

import { useEffect, useState } from "react";
import { CodeBox } from "@/components/site/CodeBox";
import { Lines } from "@/components/site/Bits";
import { BRAND } from "@/config/brand";
import { MODEL, PRICE, costPico } from "@/config/network";
import { useNetwork } from "@/components/live/useNetwork";

const TABS = ["Budget", "Call it", "Machines", "Refusals"] as const;

/** A window with four views. It moves on by itself until somebody touches it. */
export function KeyWindow() {
  const [tab, setTab] = useState(0);
  const [auto, setAuto] = useState(false);
  const [usd, setUsd] = useState(2);
  const n = useNetwork();
  const net = n && n !== "down" ? n : null;
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setAuto(true), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => setTab((x) => (x + 1) % TABS.length), 6000);
    return () => clearTimeout(t);
  }, [auto, tab]);
  const answers = Math.floor((usd * 1e12) / costPico(400, 300));
  return (
    <div className="win" onPointerDown={() => setAuto(false)} onFocus={() => setAuto(false)}>
      <div className="win-top" aria-hidden="true"><i /><i /><i /><span>{BRAND.domain}/keys</span></div>
      <div className="win-body" role="tabpanel" id="kw" aria-labelledby={`kw-${tab}`}>
        {tab === 0 ? (
          <>
            <h4>What does a budget buy?</h4>
            <label className="field"><span>Budget of the key: {usd.toFixed(2)} USDG</span><input type="range" min={0.5} max={25} step={0.5} value={usd} onChange={(e) => setUsd(Number(e.target.value))} data-testid="budget-range" /></label>
            <div className="meter"><i style={{ width: `${(usd / 25) * 100}%` }} /></div>
            <Lines rows={[["Question of 400 tokens, answer of 300", `${(costPico(400, 300) / 1e12).toFixed(6)} USDG`], ["This budget covers about", <span key="a" data-testid="budget-buys">{answers.toLocaleString("en-US")} of them</span>], ["After that", "Refused, not billed"]]} />
          </>
        ) : tab === 1 ? (
          <>
            <h4>Same request format as OpenAI chat</h4>
            <CodeBox title="Shell" code={`curl ${BRAND.url}/v1/chat/completions \\\n  -H "Authorization: Bearer $COLBYTE_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${MODEL.id}","max_tokens":200,\n       "messages":[{"role":"user","content":"Hello"}]}'`} />
          </>
        ) : tab === 2 ? (
          <>
            <h4>Connected right now</h4>
            {net?.machines.length ? <Lines rows={net.machines.map((m) => [m.id, <span key={m.id}><i className={`dot ${m.online ? "on" : ""}`} />{m.online ? `online, ${m.busy} of ${m.slots} places in use` : "offline"}</span>])} /> : <p className="note" data-testid="kw-none">{n === "down" ? "The gateway did not answer." : net ? "None. The first machines have not been started yet, so there is nothing to show." : "Reading the gateway."}</p>}
          </>
        ) : (
          <>
            <h4>When a request is turned down</h4>
            <Lines rows={[["402 budget_exceeded", "It could pass the budget"], ["402 balance_too_low", "Not enough USDG behind it"], ["401 invalid_api_key", "Unknown or stopped"], ["503 no_machine", "Nobody is online"], ["Cost of a refusal", "0"]]} />
            <p className="note">Input {(PRICE.input / 1e6).toFixed(2)}, output {(PRICE.output / 1e6).toFixed(2)} USDG per million tokens.</p>
          </>
        )}
      </div>
      <div className={`win-tabs ${auto ? "auto" : ""}`} role="tablist" aria-label="Views">
        {TABS.map((t, i) => <button key={t} id={`kw-${i}`} type="button" role="tab" aria-controls="kw" aria-selected={i === tab} onClick={() => { setAuto(false); setTab(i); }}>{t}</button>)}
      </div>
    </div>
  );
}
