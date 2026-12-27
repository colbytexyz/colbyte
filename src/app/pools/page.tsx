import Link from "next/link";
import { Finish, H2, PageTop, Rails } from "@/components/site/Bits";
import { DotField } from "@/components/site/DotField";
import { Faq } from "@/components/site/Faq";
import { Lean } from "@/components/site/Lean";
import { Reveal } from "@/components/site/Reveal";
import { ART } from "@/config/assets";
import { pageMeta } from "@/lib/page";

const TEXT = "The plan: computers of many people behind the same address. This page says what is missing. There is nothing to join and nothing to pay.";
export const metadata = pageMeta("/pools", "Shared pools (planned)", TEXT);
export default function Pools() {
  return (
    <>
      <PageTop eyebrow="Shared pools. Planned" a="Lift it" b="together, one day." text={TEXT} art={ART.pools}><Link className="btn" href="/roadmap">See the roadmap</Link></PageTop>
      <Rails>
        <section className="block sec state"><p className="eyebrow">The idea</p><div><p className="big">Many good graphics cards do nothing all day.</p><p className="lead" style={{ marginTop: 14 }}>If their owners could lend them out for an hour, one model could be served from many homes and offices. The hard part is not the software for that. It is trust: a stranger must not be able to cheat you, and you must not be able to cheat the stranger.</p></div></section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack right-side"><p className="eyebrow">Two roles</p><H2 a="Who would do what." b="On paper only." /></Reveal></section>
        <section className="two sec">
          <Reveal className="card"><Lean className="art"><img src={ART.pool} alt="" loading="lazy" /></Lean><h3 className="px h3">Lend a computer. <span>Planned</span></h3><p>Run the node app, serve requests, and be paid in USDG for the tokens your machine wrote.</p></Reveal>
          <Reveal className="card"><Lean className="art"><img src={ART.own} alt="" loading="lazy" /></Lean><h3 className="px h3">Lead a pool. <span>Planned</span></h3><p>Bring several computers under one name, keep them running and answer for their quality.</p></Reveal>
        </section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack"><p className="eyebrow">The missing parts</p><H2 a="Four things" b="have to exist first." /></Reveal></section>
        <img className="wide-pic" src={ART.wide} alt="Five little computers in a field, joined by one cable" loading="lazy" width={2496} height={1180} />
        <section className="four sec">
          {[["A model check", "Hidden test questions whose answers show whether the promised model is running. Not built."], ["A score", "Speed, failures and test results of each provider, open for everyone. Not built."], ["Payouts", "A second contract that pays providers. The present one can only pay the team's payee. Not built."], ["Rules for prompts", "A stranger's machine can read what it answers. Users must be able to say no to that. Not built."]].map(([a, b]) => <div key={a}><h3>{a}</h3>{b}</div>)}
        </section>
        <section className="block sec half">
          <Reveal className="stack"><p className="eyebrow">Order of work</p><H2 a="First ours," b="then yours." /><p className="lead">No dates. Each step starts when the one before has held up in daily use.</p></Reveal>
          <ol className="steps"><li><div><b>Three machines of our own</b>Real requests, small budgets, an open status page.</div></li><li><div><b>Invited testers</b>A few people we know run the node app, with free requests only.</div></li><li><div><b>Open pools</b>After an outside review of the payout contract.</div></li></ol>
        </section>
      </Rails>
      <section className="dark-zone" style={{ padding: "110px 0 120px", isolation: "isolate", position: "relative" }}>
        <DotField tone="dark" gap={14} />
        <Reveal className="col-dark">
          <div style={{ textAlign: "center", display: "grid", gap: 10, justifyItems: "center", padding: "0 20px 60px" }}><p className="eyebrow">Be careful</p><H2 a="Signs that somebody" b="is lying to you." /></div>
          <div className="three" style={{ width: "min(1200px, 100%)", margin: "0 auto", padding: "0 24px" }}>
            {([["A place for sale", [["Fee to join", "there is none"], ["Deposit", "there is none"]], "Nobody can buy a place, a slot or a node in this network."], ["Earnings on show", [["Provider payouts so far", "none"], ["Provider payouts today", "none"]], "Providers earn nothing at present, because there are no outside providers."], ["A message first", [["Direct messages", "we send none"], ["Waiting list", "there is none"]], "We never write to you first, and we collect no addresses."]] as const).map(([t, rows, x], i) => (
              <div className="card" key={t}><Lean className="art"><img src={ART.facts[i]} alt="" loading="lazy" style={{ filter: "brightness(.55)" }} /><div className="tag" style={{ left: "10%", right: "10%", top: "50%", translate: "0 -50%", background: "#2c3732f2", color: "#eceee9" }}><dl className="dl">{rows.map(([a, b]) => <div key={a} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "4px 0" }}><dt>{a}</dt><dd style={{ color: "#dcf59a" }}>{b}</dd></div>)}</dl></div></Lean><p style={{ color: "#c3ccc5" }}><strong style={{ color: "#fff" }}>{t}.</strong> {x}</p></div>
            ))}
          </div>
        </Reveal>
      </section>
      <Rails>
        <div className="sec">
          <Faq a="About pools," b="answered plainly." list={[
            ["Can I join now?", "No. There is no date either. When it opens, this page changes and says how."],
            ["Can I run the node app at home?", <>Yes, for yourself, with a gateway of your own. <Link href="/docs/node">The docs</Link> show how. The public gateway will not accept it.</>],
            ["Which card would I need?", "Our plan starts with 12 GB of video memory. We have not measured it on a real card yet."],
            ["Would a provider see prompts?", "Yes, the ones that machine answers. That is why pools will need consent from the user, per key."],
            ["Do I need $COLBYTE for it?", <>Nothing needs it today. A deposit by providers is one of the concepts on the <Link href="/token">token page</Link>.</>],
          ]} />
        </div>
        <Finish />
      </Rails>
    </>
  );
}
