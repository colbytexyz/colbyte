import { CopyLine } from "@/components/site/CopyLine";
import { Finish, H2, Lines, PlainTop, Rails } from "@/components/site/Bits";
import { Reveal } from "@/components/site/Reveal";
import { BRAND, CHAIN, LAUNCHPAD, TOKEN, explorerAddress } from "@/config/brand";
import { pageMeta } from "@/lib/page";

const TEXT = `${BRAND.symbol} is the COLBYTE token on ${CHAIN.name}. The network runs without it: keys are paid in USDG, and the chat is free.`;
export const metadata = pageMeta("/token", `${BRAND.symbol}`, TEXT);
export default function Token() {
  return (
    <Rails>
      <PlainTop eyebrow={BRAND.symbol} a="The token," b="and what it is not." text={TEXT} />
      <section className="sec half" style={{ padding: "0 var(--pad) 100px" }}>
        <div className="panel" data-testid="token">
          <h2>Address</h2>
          {TOKEN.isLive ? (
            <><CopyLine value={BRAND.ca} href={explorerAddress(BRAND.ca)} /><p className="note">This is the only one. Compare all 42 characters before you buy anything.</p><div className="row"><a className="btn" href={LAUNCHPAD.tokenUrl(BRAND.ca)} target="_blank" rel="noreferrer">Open on {LAUNCHPAD.name}</a></div></>
          ) : <p data-testid="token-none">There is no address yet. Until one stands here, every token with this name is made by somebody else.</p>}
          <Lines rows={[["Chain", `${CHAIN.name}, ${CHAIN.id}`], ["Needed for the chat", "no"], ["Needed for a key", "no"], ["Share in anything", "none"]]} />
        </div>
        <div className="prose"><p>The price of a token can fall to zero. Holding {BRAND.symbol} gives no claim on the team, on the machines or on what users pay.</p><p>We ask for no payment by message and hand out no tokens. An offer of that kind is a trick.</p></div>
      </section>
      <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack right-side"><p className="eyebrow">Token features</p><H2 a="Three concepts." b="None is built." /></Reveal></section>
      <section className="three sec">
        {[["Paying for tokens with a token", "Buying model answers with $COLBYTE next to USDG. It would need its own contract and a price source."], ["A deposit by providers", "Someone who lends a computer could lock $COLBYTE, and lose a part for proven cheating. It depends on the model check."], ["Voting on the model", "Holders could say which open model the network should load next. The team would still decide."]].map(([a, b]) => <div className="panel" key={a}><p className="eyebrow">Concept</p><h3>{a}</h3><p className="note">{b}</p></div>)}
      </section>
      <Finish />
    </Rails>
  );
}
