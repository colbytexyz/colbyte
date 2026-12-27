import Link from "next/link";
import { Belt } from "@/components/home/Belt";
import { HeroPill } from "@/components/home/HeroPill";
import { KeyWindow } from "@/components/home/KeyWindow";
import { Layers } from "@/components/home/Layers";
import { Story } from "@/components/home/Story";
import { ChatRoom } from "@/components/live/ChatRoom";
import { KeyCta } from "@/components/live/KeyCta";
import { Stats } from "@/components/live/Stats";
import { TryBox } from "@/components/live/TryBox";
import { Finish, Gap, H2, Rails } from "@/components/site/Bits";
import { Colby } from "@/components/site/Colby";
import { Faq } from "@/components/site/Faq";
import { BookIcon, EyeOffIcon, GaugeIcon, LockIcon, PersonIcon, PlugIcon, StopIcon, WarnIcon } from "@/components/site/Icons";
import { Lean } from "@/components/site/Lean";
import { Reveal } from "@/components/site/Reveal";
import { ART } from "@/config/assets";
import { BRAND, MACHINES_LIVE } from "@/config/brand";
import { FREE, MODEL } from "@/config/network";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("/", `${BRAND.name}. ${BRAND.tagline}`, BRAND.description);

export default function Home() {
  return (
    <>
      <div className="hero-wrap">
        <section className="hero">
          <picture>
            <source media="(max-width: 580px)" srcSet={ART.heroPhone} width={1080} height={1620} />
            <img className="scene" src={ART.hero} alt="" width={2816} height={1514} fetchPriority="high" />
          </picture>
          <HeroPill />
          <h1 className="px h1">Many machines. <span>One AI network</span></h1>
          <TryBox />
          <Colby />
        </section>
      </div>
      <Rails>
        <section className="sec"><Stats /></section>
        <section className="block" style={{ paddingBottom: 40 }}>
          <Reveal className="stack right-side"><H2 a="One open model." b="Priced by the token." /></Reveal>
        </section>
      </Rails>
      <Belt />
      <Rails>
        <section className="sec" style={{ padding: "20px var(--pad) 118px", textAlign: "right" }}>
          <p className="note" style={{ marginBottom: 14 }}>Sizes are examples. The cost of each follows from the price list.</p>
          <Link className="link" href="/prices">Open the price list →</Link>
        </section>
        <section className="split sec">
          <div className="pic"><img src={ART.console} alt="" loading="lazy" /><KeyWindow /></div>
          <Reveal className="words stack">
            <Link className="eyebrow" href="/keys">API keys</Link>
            <H2 a="A key that knows" b="when to stop." />
            <p className="lead">Give every key a spending budget and sign it with your wallet. When the budget is gone, the next call is turned away instead of billed.</p>
            <ul className="ticks">
              <li><LockIcon size={20} />Its own ceiling and its own last day</li>
              <li><GaugeIcon size={20} />Counted before a machine starts to work</li>
              <li><StopIcon size={20} />Stopped with one click, or by the key itself</li>
              <li><PlugIcon size={20} />Fits apps that speak the OpenAI chat format</li>
            </ul>
            <div className="row"><KeyCta /><Link className="btn ghost" href="/docs/budgets">How budgets work</Link></div>
          </Reveal>
        </section>
        <Gap />
        <section className="split sec">
          <Reveal className="words stack">
            <Link className="eyebrow" href="/chat">In the browser</Link>
            <H2 a="Type a question," b="see who answered." />
            <p className="lead">The page names the machine that wrote the answer and counts the tokens it took.</p>
            <ul className="ticks">
              <li><PersonIcon size={20} />{FREE.perVisitor} questions a day without an account</li>
              <li><EyeOffIcon size={20} />Your text goes into no log and no database of ours</li>
              <li><BookIcon size={20} />A public model file with a published checksum</li>
              <li><WarnIcon size={20} />It can be wrong, so check what matters</li>
            </ul>
            <div className="row"><Link className="btn" href="/chat">Open the chat</Link><Link className="btn ghost" href="/prices#model">About the model</Link></div>
            <p className="note">{MODEL.name}, {MODEL.license} license.</p>
          </Reveal>
          <div className="pic"><img src={ART.chat} alt="" loading="lazy" /><ChatRoom small /></div>
        </section>
        <Gap />
      </Rails>
      <Story />
      <Rails>
        <section className="block" style={{ paddingBottom: 56 }}>
          <Reveal className="stack right-side">
            <Link className="eyebrow" href="/status">Machines</Link>
            <H2 a="Three to begin with." b="Yours, maybe, later." />
            <p className="lead">{MACHINES_LIVE ? "We start small and run the first computers ourselves." : "We will start small and run the first computers ourselves. None is running yet."}</p>
          </Reveal>
        </section>
        <section className="two sec">
          <Reveal className="card">
            <Lean className="art">
              <img src={ART.pool} alt="Three little computers joined by a cable in a field" width={1176} height={660} loading="lazy" />
              <div className="tag top"><b>Shared pools</b><br /><small>Planned. Nothing to join yet</small></div>
            </Lean>
            <h3 className="px h3">Machines from strangers. <span>Planned</span></h3>
            <p>Before other people can bring a computer, the network needs a check that the right model runs, a score for each provider and a way to pay them. None of this exists yet.</p>
            <Link className="btn" href="/pools">Read the plan →</Link>
          </Reveal>
          <Reveal className="card">
            <Lean className="art">
              <img src={ART.own} alt="A little computer with a headset next to two servers" width={1176} height={660} loading="lazy" />
              <div className="tag left" style={{ left: "auto", right: 20 }}><b>The first set</b><div><small>Run by</small><em>COLBYTE team</em></div><div><small>Card in each</small><em>RTX 3060, 12 GB</em></div><div><small>Open ports</small><em>None</em></div></div>
            </Lean>
            <h3 className="px h3">{MACHINES_LIVE ? "Computers we rent and run." : <>Computers we will rent. <span>Next step</span></>}</h3>
            <p>{MACHINES_LIVE ? "Three rented machines with one graphics card each, all running the same model file." : "The plan is three rented machines with one graphics card each, all running the same model file."} The status page shows each one from its first test on. Until they are started it stays empty.</p>
            <Link className="btn" href="/status">Machine status →</Link>
          </Reveal>
        </section>
        <section className="block" style={{ paddingBottom: 60 }}>
          <Reveal className="stack right-side">
            <Link className="eyebrow" href="/network">Under the hood</Link>
            <H2 a="Three layers" b="carry every answer." />
            <p className="lead">A gateway takes the request, a machine writes the reply, and a contract holds the money. Each layer can do one job and not the others.</p>
          </Reveal>
        </section>
        <section className="sec"><Layers /></section>
        <div className="sec">
          <Faq
            a="Good questions,"
            b="straight replies."
            list={[
              ["Is this one network of many people's computers?", <>Not yet. {MACHINES_LIVE ? "The first three machines are rented and run by the COLBYTE team." : "The first three machines will be rented and run by the COLBYTE team. None is running yet."} Opening it to others is planned and depends on parts that are not built. <Link href="/roadmap">The roadmap</Link> says which.</>],
              ["Which model answers?", `${MODEL.name} by ${MODEL.maker}, in the ${MODEL.quant} version. The exact file, its revision and its SHA-256 are on the price page. A machine that reports another file is refused.`],
              ["What happens when a machine fails?", "If no word was written yet, the gateway asks another machine and you only notice a short wait. If it fails in the middle, the answer ends, you are told, and it is not charged. If you close the connection yourself, the prompt and the words written so far are charged."],
              ["Can a key cost more than I signed?", "No. The contract refuses every charge above the total you signed. The gateway also refuses a request that could lead there."],
              ["Can you read my prompts?", <>We write none of them down. But the machine must read a prompt to answer it, so whoever controls that machine could look. Keep passwords, keys and private records out. <Link href="/privacy">More on this</Link></>],
              ["Do I need a wallet?", "Not for the free questions. A paid API key needs a wallet on Robinhood Chain with USDG and a little ETH for gas. It has to be a plain wallet: a contract wallet, such as a multisig, cannot sign a budget here."],
              ["Can I take unused USDG back?", "Ask for a withdrawal, wait one hour, and take it. The contract does this without us, and it works when this site is gone."],
              ["Could I lose money?", <>Yes. This is new code with small limits, nobody outside the team has reviewed it yet, and USDG itself can be frozen by its issuer. <Link href="/security">The list of what can go wrong</Link></>],
              ["Does it work with my tools?", <>If the tool lets you set a base URL and speaks the OpenAI chat format, it should. Text only, no function calls. <Link href="/build">Settings for apps</Link></>],
              ["What does $COLBYTE do?", <>Nothing in the network today. Ideas for it are written down as concepts on <Link href="/token">its own page</Link>.</>],
            ]}
          />
        </div>
        <Finish />
      </Rails>
    </>
  );
}
