"use client";

import { useState } from "react";
import { PRICE, costPico } from "@/config/network";
import { Lines } from "@/components/site/Bits";

export function PriceSum() {
  const [a, setA] = useState("400");
  const [b, setB] = useState("300");
  const [c, setC] = useState("1000");
  const num = (v: string) => (/^\d{1,8}$/.test(v) ? Number(v) : 0);
  const one = costPico(num(a), num(b)) / 1e12;
  return (
    <div className="panel" data-testid="sum">
      <h2>Work it out</h2>
      {([["Tokens you send", a, setA, "sum-in"], ["Tokens in the answer", b, setB, "sum-out"], ["Number of requests", c, setC, "sum-n"]] as const).map(([l, v, f, id]) => <label key={id} className="field"><span>{l}</span><input inputMode="numeric" value={v} onChange={(e) => f(e.target.value.replace(/\D/g, "").slice(0, 8))} data-testid={id} /></label>)}
      <Lines rows={[["One request", `${one.toFixed(8)} USDG`], ["All of them", <span key="t" data-testid="sum-all">{(one * num(c)).toFixed(4)} USDG</span>]]} />
      <p className="note">Input at {(PRICE.input / 1e6).toFixed(2)} and output at {(PRICE.output / 1e6).toFixed(2)} USDG per million tokens. A token is a piece of a word, in English about three quarters of one.</p>
    </div>
  );
}
