import Link from "next/link";
import { CopyLine } from "@/components/site/CopyLine";
import { Finish, H2, Lines, PlainTop, Rails } from "@/components/site/Bits";
import { BRAND, explorerAddress, explorerTx } from "@/config/brand";
import { DEPLOYED, EVIDENCE_TXS, USDG, contractLive } from "@/config/contracts";
import { CHECKED, FACTS, NOT_TESTED, SOURCE_NOTE } from "@/config/facts";
import { MODEL } from "@/config/network";
import run from "../../../public/proof/e2e-run.json";
import artifact from "@/lib/contracts/artifacts.json";
import { pageMeta } from "@/lib/page";

const TEXT = "What we ran, what came out, and what nobody has tried yet. Each check stands with the command that repeats it.";
export const metadata = pageMeta("/evidence", "Evidence", TEXT);
export default function Evidence() {
  return (
    <Rails>
      <PlainTop eyebrow="Evidence" a="Done, not done," b="and how to check." text={TEXT} />
      <section className="sec half" style={{ padding: "0 var(--pad) 100px" }}>
        <div className="panel"><h2>Our own runs, {CHECKED}</h2><dl className="lines">{FACTS.map((f) => <div key={f.what}><dt>{f.what}<br /><code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{f.run}</code></dt><dd style={{ whiteSpace: "nowrap", flex: "none" }}>{f.result}</dd></div>)}</dl><p className="note">These are tests by the team on one computer. {SOURCE_NOTE} No outsider has reviewed the code.</p></div>
        <div className="panel"><h2>Not tried so far</h2><ul className="ticks" style={{ margin: 0 }}>{NOT_TESTED.map((x) => <li key={x} style={{ gridTemplateColumns: "14px 1fr", fontSize: 15 }}><span aria-hidden="true">·</span>{x}</li>)}</ul></div>
      </section>
      <section className="block sec half" id="recording">
        <div className="stack"><H2 a="One run," b="recorded." /><p className="lead">{run.label}</p><p className="note">{run.date.slice(0, 16).replace("T", " ")} UTC, {run.machine.cpu}, {run.machine.system}, Node.js {run.machine.node}. Three nodes with {run.model.name} on the processor, {run.engine}. This is not the model the network is built for, and its answers are poor.</p><a className="link" href="/proof/e2e-run.json">Open the whole recording →</a></div>
        <div className="panel" data-testid="recording"><h2>{run.passed} of {run.steps.length} steps, {run.seconds} seconds</h2><ol className="note" style={{ display: "grid", gap: 8, paddingLeft: 22, listStyle: "decimal" }}>{run.steps.map((s) => <li key={s.text}>{s.text}</li>)}</ol></div>
      </section>
      <section className="block sec half">
        <div className="stack"><H2 a="On the chain" b="right now." /><p className="lead">{contractLive ? "The contract is live. Compare it with the source by the script in the docs." : "Nothing of ours is on the chain yet: no contract, no token. This part fills up when that changes."}</p></div>
        <div className="panel" data-testid="onchain">
          <h2>Addresses</h2>
          <Lines rows={[["ColbyteBalance", contractLive ? <CopyLine key="c" value={DEPLOYED.balance} href={explorerAddress(DEPLOYED.balance)} /> : "not deployed"], [BRAND.symbol, /^0x/.test(BRAND.ca) ? <CopyLine key="t" value={BRAND.ca} href={explorerAddress(BRAND.ca)} /> : "not launched"], ["USDG, by its issuer", <CopyLine key="u" value={USDG} href={explorerAddress(USDG)} />]]} />
          {EVIDENCE_TXS.length ? <><h3>Transactions of the team</h3><Lines rows={EVIDENCE_TXS.map((t) => [t.what, <CopyLine key={t.hash} value={t.hash} href={explorerTx(t.hash)} />])} /></> : <p className="note">No transactions by the team so far.</p>}
        </div>
      </section>
      <section className="block sec half">
        <div className="stack"><H2 a="Sums" b="to compare." /><p className="lead">A SHA-256 sum changes when a single byte does.</p><Link className="link" href="/docs/verify">How to compare →</Link></div>
        <div className="panel">
          <h2>Model file</h2><CopyLine value={MODEL.sha256} />
          <h2>Creation code of ColbyteBalance</h2><CopyLine value={artifact.ColbyteBalance.sha256} />
        </div>
      </section>
      <Finish />
    </Rails>
  );
}
