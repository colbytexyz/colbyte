"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FREE } from "@/config/network";
import { askFree, type Said } from "./ask";
import { useFree } from "./useFree";

type Line = Said & { foot?: string };

/** The free chat. Nothing is saved: the talk lives in this page and is gone when it closes. */
export function ChatRoom({ small }: { small?: boolean }) {
  const { free, reason, again } = useFree();
  const [talk, setTalk] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [now, setNow] = useState<string | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [talk, now]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (now !== null) return stop.current?.abort();
    const content = q.trim();
    if (!content || reason) return;
    setError("");
    // Only as much of the talk goes along as a free try can carry.
    let past = [...talk.map(({ role, content: c }) => ({ role, content: c })), { role: "user" as const, content }];
    while (past.length > 1 && (past.length > FREE.messages - 1 || past.reduce((n, m) => n + m.content.length, 0) > FREE.maxChars)) past = past.slice(2);
    setTalk([...talk, { role: "user", content }]);
    setQ("");
    setNow("");
    stop.current = new AbortController();
    let text = "";
    const r = await askFree(past, (t) => setNow((text = t)), stop.current.signal);
    if (text) setTalk((x) => [...x, { role: "assistant", content: text, foot: r.error ? "Not complete." : r.machine ? `Machine ${r.machine}, ${r.input} tokens read, ${r.output} written` : "Stopped by you." }]);
    else {
      setTalk((x) => x.slice(0, -1));
      setQ(content);
    }
    setError(r.error ?? "");
    setNow(null);
    void again();
  };
  return (
    <div className={small ? "win" : "panel"} data-testid="chat">
      {small ? <div className="win-top" aria-hidden="true"><i /><i /><i /><span>chat</span></div> : null}
      <div className={small ? "win-body" : "stack"} style={small ? { minHeight: 380 } : { width: "100%", justifyItems: "stretch" }}>
        <div className="talk" ref={end} style={{ minHeight: small ? 200 : 260 }} aria-live="polite">
          {!talk.length && now === null ? <p className="note" data-testid="chat-empty">{reason ? <>{reason} <Link className="link" href="/evidence#recording">See a recorded test run</Link></> : "Say something. The answer comes from one of the machines in the network."}</p> : null}
          {talk.map((l, i) => <div key={i} className={`say ${l.role === "user" ? "me" : "it"}`}>{l.content}{l.foot ? <small>{l.foot}</small> : null}</div>)}
          {now !== null ? <div className="say it">{now || "Waiting for the first word"}</div> : null}
        </div>
        {error ? <p className="note bad" role="alert" data-testid="chat-error">{error}</p> : null}
        <form onSubmit={send} className="stack" style={{ justifyItems: "stretch", gap: 10 }}>
          <label className="field"><span>Your message</span><textarea rows={small ? 2 : 3} maxLength={FREE.maxChars} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e); }} placeholder="Enter sends, Shift and Enter makes a new line" data-testid="chat-input" /></label>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="note" data-testid="chat-left">{reason ?? `${free?.left} of ${free?.perVisitor} free questions left today`}</span>
            <button className="btn" type="submit" disabled={Boolean(reason) && now === null} data-testid="chat-send">{now !== null ? "Stop" : "Send"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
