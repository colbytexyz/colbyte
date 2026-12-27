"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ART } from "@/config/assets";
import { LIMITS } from "@/config/network";
import { DotField } from "@/components/site/DotField";
import { H2, Lines } from "@/components/site/Bits";
import { LockIcon, ServerIcon, StopIcon } from "@/components/site/Icons";

const FACTS = [
  {
    pick: "If a machine drops out", intro: "Before the first word, another one gets the request.",
    title: ["The first one is silent.", "The next one answers."],
    body: (
      <>
        <div className="flow"><span>Machine A<br />no reply</span><span className="path stopped" /><StopIcon size={26} /></div>
        <div className="flow" style={{ marginTop: 14 }}><span>Machine B<br />answers</span><span className="path" /><ServerIcon size={26} /></div>
        <p>If the first word takes longer than {LIMITS.firstTokenMs / 1000} seconds (more while long prompts are being read), or the connection ends, the request moves on, to {LIMITS.attempts} machines at most. Once words arrive nothing is repeated, and an answer a machine breaks off costs nothing.</p>
        <Link className="link" href="/network">The way of a request →</Link>
      </>
    ),
  },
  {
    pick: "What a budget means", intro: "You sign the most a key may ever cost.",
    title: ["You sign the ceiling.", "The contract checks it."],
    body: (
      <>
        <Lines className="dl" rows={[["Ceiling of the key", "Set by you"], ["Charged above it", "Refused by the contract"], ["Runs out", "After 90 days at most"], ["USDG you did not use", "Yours to take back"]]} />
        <p>The gateway also counts before it calls a machine: if a request could pass the ceiling, it is turned down first.</p>
        <Link className="link" href="/docs/budgets">Budgets in detail →</Link>
      </>
    ),
  },
  {
    pick: "Who can see a prompt", intro: "Encrypted on the way, readable where it is answered.",
    title: ["A model has to read", "what it answers."],
    body: (
      <>
        <div className="boxes"><div><LockIcon size={18} /><b>On the way</b>Encrypted with TLS</div><div><ServerIcon size={18} /><b>In the machine</b>Readable in memory</div></div>
        <p>The gateway and our node app write no prompt to a log or database. Still, whoever controls a machine could read what it works on, and we cannot prove otherwise. Do not send passwords, keys or private records.</p>
        <Link className="link" href="/privacy">What is kept, and for how long →</Link>
      </>
    ),
  },
  {
    pick: "Stopping a key", intro: "The next request with it is refused.",
    title: ["One click,", "and the key is dead."],
    body: (
      <>
        <div className="flow"><span>Your key</span><span className="path stopped" /><StopIcon size={26} /></div>
        <p>The gateway refuses a stopped key at once. What was used before can still be charged within the budget. If you also cancel in the contract, that ends one hour later, whatever we do.</p>
        <Link className="link" href="/docs/budgets#stop">Two ways to stop →</Link>
      </>
    ),
  },
];

function Pane({ i, on }: { i: number; on: boolean }) {
  const f = FACTS[i];
  return <div className={`pane ${on ? "on" : ""}`} aria-hidden={!on}><h3 className="px">{f.title[0]}<br />{f.title[1]}</h3>{f.body}</div>;
}

/** Stays in view while the page scrolls and turns to the next fact. On small screens the four facts simply follow each other. */
export function Story() {
  const [at, setAt] = useState(0);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r || r.height < innerHeight * 1.5) return;
      const p = Math.min(0.999, Math.max(0, -r.top / (r.height - innerHeight)));
      setAt(Math.floor(p * FACTS.length));
    };
    addEventListener("scroll", on, { passive: true });
    on();
    return () => removeEventListener("scroll", on);
  }, []);
  const go = (i: number) => {
    const el = box.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top + ((el.offsetHeight - innerHeight) * (i + 0.5)) / FACTS.length, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <section className="dark-zone story" ref={box}>
      <div className="story-in">
        <DotField tone="dark" gap={14} />
        <div className="top">
          <Link className="eyebrow" href="/network">Behind the answer</Link>
          <H2 a="What happens" b="after you press send." one />
          <p className="lead" style={{ maxWidth: 480 }}>Four facts about machines, money and who can read along.</p>
        </div>
        <div className="story-grid">
          <div className="stage">
            <img className="sitter" src={ART.shades} alt="" width={480} height={540} loading="lazy" />
            <div className="sceneclip">{ART.facts.map((s, i) => <img key={s} src={s} alt="" className={i === at ? "on" : ""} loading="lazy" />)}</div>
            {FACTS.map((f, i) => <Pane key={f.pick} i={i} on={i === at} />)}
          </div>
          <div className="picks">
            {FACTS.map((f, i) => (
              <div key={f.pick} className={i === at ? "on" : ""}>
                <button type="button" aria-expanded={i === at} onClick={() => go(i)}>{f.pick}</button>
                <div className="more"><p>{f.intro}</p></div>
              </div>
            ))}
          </div>
          <div className="story-list" style={{ display: "none" }}>
            {FACTS.map((f, i) => (
              <div key={f.pick}>
                <h3>{f.pick}</h3>
                <p className="intro">{f.intro}</p>
                <div className="stage"><div className="sceneclip"><img src={ART.facts[i]} alt="" className="on" loading="lazy" /></div><Pane i={i} on /></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
