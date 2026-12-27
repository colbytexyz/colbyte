import Link from "next/link";
import { PlainTop, Rails } from "@/components/site/Bits";
import { BRAND } from "@/config/brand";
import { MODEL } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = "Short rules for an experiment. If you use the network, you accept them. As of 27 December 2026.";
export const metadata = pageMeta("/terms", "Terms", TEXT);
export default function Terms() {
  return (
    <Rails>
      <PlainTop eyebrow="Terms" a="Small print," b="kept short." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 110px" }}>
        <div className="prose">
          <h2>What you get</h2>
          <p>{BRAND.independent} Access to an open model through our gateway, as it is. It can be slow, wrong, interrupted or switched off. We promise no uptime, no particular quality and no future feature.</p>
          <h2>What you must not do</h2>
          <p>Break the law, harm people, attack the service or other users, get around its limits, or send data of other people without their consent. We can stop a key that does this. The unused balance stays yours to withdraw.</p>
          <h2>Answers</h2>
          <p>A model wrote them, not a person. Check what matters. They are no advice on health, law or money. The license of {MODEL.name} ({MODEL.license}) and its maker&rsquo;s rules apply.</p>
          <h2>Money</h2>
          <p>You pay for finished answers, and if you close the connection early, for the prompt and the words written so far. An answer our side breaks off is free, and so is one without any text; how many of those a wallet can cause is <Link href="/docs/limits">limited</Link>. All this at the <Link href="/prices">listed price</Link>, never above the budget you signed. What the contract has settled is final. You carry the risks on <Link href="/security">this list</Link>, up to losing the whole balance.</p>
          <h2>Liability</h2>
          <p>As far as the law allows, the {BRAND.name} Team is not liable for damage from using or not being able to use the network. If that is not acceptable to you, please stay away from it.</p>
          <h2>Changes</h2>
          <p>We may change prices and these terms; the date at the top changes with them. A change never raises a budget you have signed.</p>
        </div>
      </section>
    </Rails>
  );
}
