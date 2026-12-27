import Link from "next/link";
import { PriceSum } from "@/components/live/PriceSum";
import { Finish, H2, Lines, PlainTop, Rails } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";
import { Reveal } from "@/components/site/Reveal";
import { LIMITS, COST_BASIS, FREE, MODEL, PRICE } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = "One model, one price for what you send and one for what it writes. No plan, no monthly fee, and nothing to pay for a request we refuse.";
export const metadata = pageMeta("/prices", "Prices", TEXT);
const m = (v: number) => `${(v / 1e6).toFixed(2)} USDG`;
export default function Prices() {
  const perMonth = Math.round((COST_BASIS.rentCapUsdMonth / (PRICE.output / 1e6)) * 1e6);
  return (
    <Rails>
      <PlainTop eyebrow="Prices" a="Two numbers." b="That is the list." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 90px" }}>
        <div className="half">
          <div className="panel">
            <h2>{MODEL.name}</h2>
            <Lines rows={[["One million input tokens", m(PRICE.input)], ["One million output tokens", m(PRICE.output)], ["Refused request, or an answer our side breaks off", "0"], ["An answer without any text", `0, for ${LIMITS.unpaidPerDay} a day per wallet at most`], ["You close the connection early", "the prompt and the words written so far"], ["Free questions in the browser", `${FREE.perVisitor} a day, ${FREE.perDay} for everybody together`], ["Gas for your deposit and withdrawal", "paid by you, in ETH"]]} />
            <p className="note">Charged in USDG, exact to the token; when it is settled, fractions of a millionth of a USDG are rounded down. Paid requests are not open before the contract and the machines are.</p>
          </div>
          <PriceSum />
        </div>
      </section>
      <section className="block sec half">
        <Reveal className="stack"><H2 a="What it costs us," b="and why this price." /></Reveal>
        <div className="prose">
          <p>The team has set a ceiling of {COST_BASIS.rentCapUsdMonth} US dollars a month for renting {COST_BASIS.machines} machines. That is a limit, not a bill: nothing is rented yet.</p>
          <p>At this price about {(perMonth / 1e6).toLocaleString("en-US", { maximumFractionDigits: 0 })} million output tokens a month would have to be sold to cover it. Three cards of this kind are unlikely to be that busy. So the price will not pay for the machines at first, and the team carries the difference.</p>
          <p>That also means the price may rise or the offer may end. A budget you signed never grows on its own, whatever the price does.</p>
        </div>
      </section>
      <section className="block sec half" id="model">
        <Reveal className="stack"><H2 a="The model," b="down to the file." /><p className="lead">Made by {MODEL.maker} and published under {MODEL.license}. We did not train or change it. It has 8 billion parameters, which is small: expect good short texts and simple code, and mistakes in facts and sums.</p></Reveal>
        <div className="panel">
          <h2>What every machine must load</h2>
          <Lines rows={[["Name in the API", <code key="i">{MODEL.id}</code>], ["File", MODEL.file], ["Size", `${MODEL.bytes.toLocaleString("en-US")} bytes`], ["Revision", <code key="r">{MODEL.revision}</code>], ["Prompt and answer together", `${MODEL.context.toLocaleString("en-US")} tokens`]]} />
          <p className="note">SHA-256</p>
          <CopyLine value={MODEL.sha256} href={`https://huggingface.co/${MODEL.repo}/blob/${MODEL.revision}/${MODEL.file}`} />
          <Link className="link" href="/docs/verify">Compare it yourself →</Link>
        </div>
      </section>
      <Finish />
    </Rails>
  );
}
