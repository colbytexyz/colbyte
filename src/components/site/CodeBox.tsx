"use client";

import { useState } from "react";

export function CodeBox({ title, code }: { title: string; code: string }) {
  const [done, setDone] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(code).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }, () => undefined);
  return (
    <div className="code">
      <div className="code-top"><span>{title}</span><button type="button" onClick={copy}>{done ? "Copied" : "Copy"}</button></div>
      <pre>{code}</pre>
    </div>
  );
}
