import Link from "next/link";
import { Layers } from "@/components/home/Layers";
import { Finish, Gap, H2, Lines, PageTop, Rails } from "@/components/site/Bits";
import { EyeOffIcon, GaugeIcon, LockIcon, ServerIcon } from "@/components/site/Icons";
import { Lean } from "@/components/site/Lean";
import { Reveal } from "@/components/site/Reveal";
import { ART } from "@/config/assets";
import { MACHINES_LIVE } from "@/config/brand";
import { LIMITS } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = "A request goes to one gateway, from there to a machine that is free, and the answer streams back the same way. This page shows each part and what it cannot do.";
export const metadata = pageMeta("/network", "Path of a request", TEXT);
export default function Network() {
  return (
    <>
      <PageTop eyebrow="Path of a request" a="From your app" b="to a machine and back." text={TEXT} art={ART.machines}><Link className="btn" href="/docs/quickstart">Send a first request</Link></PageTop>
      <Rails>
        <section className="block sec state">
          <p className="eyebrow">In short</p>
          <div>
            <p className="big">One open model, several computers, one address to call.</p>
            <p className="lead" style={{ marginTop: 14 }}>A single small computer is cheap but goes down now and then. Several of them with the same model can stand in for each other. That is the whole idea.</p>
            <p className="lead">What it is not: a network without a centre. The gateway is one server run by us, and {MACHINES_LIVE ? "today the machines are ours too" : "the first machines will be ours too"}.</p>
          </div>
        </section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack"><H2 a="Take it apart:" b="three layers." /><p className="lead">Pick a layer to see its job.</p></Reveal></section>
        <section className="sec"><Layers button={false} /></section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack right-side"><H2 a="The path of a request," b="step by step." /></Reveal></section>
        <section className="sec half" style={{ padding: "0 var(--pad) 118px" }}>
          <ol className="steps">
            <li><div><b>The key is checked</b>The gateway turns your key into its SHA-256 sum and looks that up. It holds only the sum.</div></li>
            <li><div><b>The highest possible cost is set aside</b>Prompt size and max_tokens give an upper limit. If budget or balance cannot carry it, the answer is 402 and no machine is asked.</div></li>
            <li><div><b>A machine is picked</b>Among those with a free place, the one that did best in its last tests. If all are busy, you wait {LIMITS.queueWaitMs / 1000} seconds at most.</div></li>
          </ol>
          <ol className="steps" style={{ counterReset: "s 3" }}>
            <li><div><b>Words stream back</b>If the first one is not there after {LIMITS.firstTokenMs / 1000} seconds, somewhat later for long prompts, or the machine is gone, another machine starts from the beginning. That can happen twice.</div></li>
            <li><div><b>The real cost is written down</b>What was set aside too much is free again. An answer a machine breaks off counts as zero.</div></li>
            <li><div><b>Now and then it is settled</b>When enough has come together, the gateway sends the new total and your signature to the contract, which checks both.</div></li>
          </ol>
        </section>
        <section className="block" style={{ paddingBottom: 56, textAlign: "center" }}><Reveal className="stack"><div style={{ justifySelf: "center" }}><H2 a="Who holds" b="which piece." /></div></Reveal></section>
        <section className="three sec">
          {([
            [ART.panels[2], "On the chain", [["Your USDG", "yes"], ["Charged totals", "yes"], ["Prompts", "never"]], "Anyone can read your address, your balance and the charged total of each key sum. Not what you asked."],
            [ART.panels[1], "In a machine", [["The model file", "yes"], ["Prompt, while it answers", "yes"], ["Your address or key", "never"]], "A machine sees the text it works on and a random number for the job, nothing about who sent it."],
            [ART.panels[0], "In the gateway", [["Key sums and budgets", "yes"], ["Token counts", "yes"], ["Prompts, stored", "never"]], "Text passes through its memory. The database holds the numbers it needs to bill, and nothing you wrote."],
          ] as const).map(([art, t, rows, text]) => (
            <Reveal className="card" key={t}>
              <Lean className="art"><img src={art} alt="" loading="lazy" /><div className="tag" style={{ left: "12%", right: "12%", top: "50%", translate: "0 -50%" }}><Lines rows={rows as unknown as [string, string][]} /></div></Lean>
              <p><strong style={{ color: "var(--strong)" }}>{t}.</strong> {text}</p>
            </Reveal>
          ))}
        </section>
        <section className="split sec">
          <Reveal className="words stack">
            <H2 a="What we cannot prove" b="to you today." />
            <p className="lead">Good to know before you build something on it.</p>
            <ul className="ticks">
              <li><EyeOffIcon size={20} /><span><strong>That nobody looks.</strong> Our code writes no prompts down, but you have to take our word for what runs on the server.</span></li>
              <li><ServerIcon size={20} /><span><strong>That the right model runs.</strong> A machine reports the checksum of its file. A dishonest one could report a false sum. A real check is planned.</span></li>
              <li><GaugeIcon size={20} /><span><strong>That every token is counted right.</strong> The gateway holds the numbers of a machine against the text it saw, so they cannot be far off. It does not recount them.</span></li>
              <li><LockIcon size={20} /><span><strong>That it will always be there.</strong> One gateway, and three machines to begin with. There is no promise of uptime.</span></li>
            </ul>
            <Link className="link" href="/security">Everything that can go wrong →</Link>
          </Reveal>
          <div className="pic"><img src={ART.chat} alt="" loading="lazy" /><div className="win"><div className="win-body"><h4>One job, as a machine sees it</h4><div className="code"><pre>{`{ "t": "job",\n  "id": "k3Yd0w",\n  "job": {\n    "messages": [ … ],\n    "max_tokens": 200 } }`}</pre></div><p className="note">No key, no wallet, no address on the internet.</p></div></div></div>
        </section>
        <Gap />
        <section className="block sec half">
          <Reveal className="stack"><H2 a="Read on," b="part by part." /><div className="row" style={{ marginTop: 10 }}><Link className="btn" href="/docs">Open the docs</Link><Link className="btn ghost" href="/evidence">See the evidence</Link></div></Reveal>
          <div className="rowlist">
            {([["/docs/api", "The API", "Fields, answers, streaming"], ["/docs/budgets", "Money", "Budgets, settling, leaving"], ["/docs/contract", "The contract", "Its functions and its limits"], ["/docs/node", "The node app", "What runs on a machine"], ["/docs/verify", "Checks", "How to test our claims"]] as const).map(([h, a, b]) => <Link key={h} href={h}><span><b>{a}</b><span className="note">{b}</span></span><span aria-hidden="true">→</span></Link>)}
          </div>
        </section>
        <Finish />
      </Rails>
    </>
  );
}
