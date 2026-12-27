"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { FREE } from "@/config/network";
import { askFree } from "./ask";
import { useFree } from "./useFree";

/** The box in the first scene: a real question to the network, without a wallet. */
export function TryBox() {
  const { reason, again } = useFree();
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState("");
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return stop.current?.abort();
    if (!q.trim() || reason) return;
    setBusy(true);
    setAnswer("");
    setSay("");
    stop.current = new AbortController();
    const r = await askFree([{ role: "user", content: q.trim() }], setAnswer, stop.current.signal);
    setSay(r.error ?? (r.machine ? `Written by ${r.machine}. ${r.output} tokens.` : ""));
    setBusy(false);
    void again();
  };
  return (
    <form className="try" onSubmit={send} data-testid="try">
      <label htmlFor="try-q">Give the model a question</label>
      <div className="try-line">
        <input id="try-q" value={q} maxLength={FREE.maxChars} onChange={(e) => setQ(e.target.value)} placeholder="Why is the sky blue?" autoComplete="off" />
        <button className="btn" type="submit" disabled={Boolean(reason) && !busy} aria-describedby="try-why" data-testid="try-send">{busy ? "Stop" : "Ask"}</button>
      </div>
      {answer ? <div className="answer" aria-live="polite" data-testid="try-answer">{answer}</div> : null}
      {say ? <p className="note" role="status" data-testid="try-say">{say}</p> : null}
      <p className="note" data-testid="try-note">
        <span id="try-why">{reason ? <>{reason} <Link href="/evidence#recording">See a recorded test run</Link>. </> : `Free, ${FREE.perVisitor} questions a day, no wallet. `}</span>
        Leave out secrets: whoever runs a machine could read them. <Link href="/privacy">What we keep</Link>
      </p>
    </form>
  );
}
