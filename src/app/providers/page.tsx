import Link from "next/link";
import { Stats } from "@/components/live/Stats";
import { Finish, Gap, H2, Lines, PageTop, Rails } from "@/components/site/Bits";
import { Lean } from "@/components/site/Lean";
import { Reveal } from "@/components/site/Reveal";
import { ART } from "@/config/assets";
import { MODEL } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = "A small open program turns a computer with a graphics card into a node of the network. For now only the team runs it. You can read it and try it on your own computer.";
export const metadata = pageMeta("/providers", "Run a machine", TEXT);
export default function Providers() {
  return (
    <>
      <PageTop eyebrow="Run a machine" a="One program," b="one graphics card." text={TEXT} art={ART.run}><a className="btn" href="/node/colbyte-node.mjs">Read the node app</a><Link className="btn ghost" href="/docs/node">What it does</Link></PageTop>
      <Rails>
        <section className="sec"><Stats /></section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack right-side"><p className="eyebrow">Inside the app</p><H2 a="It calls us." b="Nobody calls it." /><p className="lead">The program opens one encrypted connection to the gateway and waits for work.</p></Reveal></section>
        <section className="two sec">
          <Reveal className="card">
            <Lean className="art"><img src={ART.panels[1]} alt="" loading="lazy" /><div className="tag" style={{ left: "14%", right: "14%", top: "50%", translate: "0 -50%" }}><b>Before the first job</b><Lines rows={[["Engine, checked by SHA-256", "yes"], ["Model, checked by SHA-256", "yes"], ["Test answer", "yes"]]} /></div></Lean>
            <h3 className="px h3">Pinned files only.</h3>
            <p>Engine and model are downloaded once and compared with sums written into the program. If one differs, it is deleted and the machine does not join.</p>
          </Reveal>
          <Reveal className="card">
            <Lean className="art"><img src={ART.panels[0]} alt="" loading="lazy" /><div className="tag" style={{ left: "14%", right: "14%", top: "50%", translate: "0 -50%" }}><b>What it is trusted with</b><Lines rows={[["A token of its own", "yes"], ["A wallet or key", "no"], ["Customer data on disk", "no"]]} /></div></Lean>
            <h3 className="px h3">One token to lose.</h3>
            <p>If a rented machine is taken over, its token is struck from the gateway&rsquo;s list. It opens no wallet and no other machine.</p>
          </Reveal>
        </section>
        <section className="split sec">
          <Reveal className="words stack">
            <H2 a="What the card" b="must hold." />
            <p className="lead">{MODEL.name} as {MODEL.quant} is a file of {(MODEL.bytes / 1e9).toFixed(2)} GB. With three answers at once and {MODEL.context.toLocaleString("en-US")} tokens each we expect about 10 GB of video memory. That figure is an estimate. No run on a graphics card has been made yet.</p>
            <Lines rows={[["Planned card", "RTX 3060, 12 GB"], ["Tested so far", "processor only, tiny model"], ["Free disk", "30 GB"], ["Open ports", "none"]]} />
          </Reveal>
          <div className="pic"><img src={ART.console} alt="" loading="lazy" /><div className="win"><div className="win-body"><h4>Run it on your own computer</h4><div className="code"><pre>{`# a tiny model, on the processor, against your own gateway\nCOLBYTE_MODEL=tiny COLBYTE_CPU=1 \\\nCOLBYTE_GATEWAY=ws://127.0.0.1:7760/node \\\nCOLBYTE_NODE_TOKEN=… \\\nnode colbyte-node.mjs`}</pre></div><p className="note">The public gateway takes only tokens it knows, so this works with a gateway you run yourself.</p></div></div></div>
        </section>
        <Gap />
        <section className="split sec">
          <div className="pic"><img src={ART.pool} alt="" loading="lazy" /></div>
          <Reveal className="words stack"><p className="eyebrow">Not open yet</p><H2 a="Want to bring" b="your own?" /><p className="lead">There is no sign-up, no waiting list and no payment for providers. First the network has to learn to check a stranger&rsquo;s machine. If anyone offers you a place today, it does not come from us.</p><div className="row"><Link className="btn" href="/pools">What has to come first</Link></div></Reveal>
        </section>
        <Finish />
      </Rails>
    </>
  );
}
