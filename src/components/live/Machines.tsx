"use client";

import { useNetwork, type Machine } from "./useNetwork";

const ago = (ms: number, now: number) => {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  return m < 1 ? "just now" : m < 90 ? `${m} minutes ago` : m < 2_880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`;
};
const pace = (t: NonNullable<Machine["lastOk"]>) => (t.tokens && t.tokens > 1 && t.ms && t.firstMs !== null && t.ms > t.firstMs ? `, ${(((t.tokens - 1) * 1000) / (t.ms - t.firstMs)).toFixed(0)} tokens a second` : "");
const share = ([ok, all]: [number, number]) => (all ? `${ok} of ${all}` : "none yet");

function One({ m, now }: { m: Machine; now: number }) {
  const hour = Math.floor(now / 3_600_000);
  return (
    <section className="panel" data-testid="machine">
      <h3><i className={`dot ${m.online ? "on" : ""}`} />{m.id}: {m.online ? "online" : "offline"}</h3>
      <dl className="lines">
        <div><dt>Reported card</dt><dd>{m.gpu ?? "not connected"}</dd></div>
        <div><dt>Places in use</dt><dd>{m.slots ? `${m.busy} of ${m.slots}` : "none"}</dd></div>
        <div><dt>Last good test</dt><dd>{m.lastOk ? `first word ${m.lastOk.firstMs} ms${pace(m.lastOk)}, ${ago(m.lastOk.at, now)}` : "none yet"}</dd></div>
        <div><dt>Tests passed, last 24 hours</dt><dd>{share(m.day)}</dd></div>
        <div><dt>Tests passed, last 7 days</dt><dd>{share(m.week)}</dd></div>
        <div><dt>First test</dt><dd>{m.firstProbe ? new Date(m.firstProbe).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "none yet"}</dd></div>
      </dl>
      <div>
        <div className="hours" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => {
            const h = m.hours[String(hour - 23 + i)];
            return <i key={i} className={!h ? "" : h[1] === 0 ? "ok" : h[0] === 0 ? "no" : "mid"} />;
          })}
        </div>
        <p className="note">Last 24 hours, newest on the right. An empty box means no test in that hour.</p>
      </div>
    </section>
  );
}

export function Machines() {
  const n = useNetwork();
  if (n === null) return <p className="note" data-testid="machines-wait">Reading the gateway.</p>;
  if (n === "down") return <div className="callout warn"><b>The gateway did not answer</b><p>Without it nothing is known about the machines. The page asks again every 15 seconds.</p></div>;
  if (!n.machines.length)
    return (
      <div className="callout" data-testid="machines-none">
        <b>No machine has been connected so far</b>
        <p>The first three are not rented yet. From the first connection on, each machine gets its own box here, with every failed test counted. Nothing on this page is an example.</p>
      </div>
    );
  return (
    <>
      {n.localTest ? <div className="callout warn" style={{ marginBottom: 20 }}><b>Local test</b><p>These are test processes on this computer with a tiny model.</p></div> : null}
      <div className="half" style={{ gap: 22 }}>{n.machines.map((m) => <One key={m.id} m={m} now={n.at} />)}</div>
    </>
  );
}
