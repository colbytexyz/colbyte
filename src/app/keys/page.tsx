import Link from "next/link";
import { Keys } from "@/components/live/Keys";
import { PlainTop, Rails } from "@/components/site/Bits";
import { pageMeta } from "@/lib/page";

const TEXT = "Put a few USDG into the contract, sign a budget, and use the key in any app. Whatever the keys do not use comes back to your wallet.";
export const metadata = pageMeta("/keys", "API keys", TEXT);
export default function KeysPage() {
  return (
    <Rails>
      <PlainTop eyebrow="API keys" a="Your keys," b="your ceilings." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 110px" }}>
        <Keys />
        <p className="note" style={{ marginTop: 26 }}>Small amounts only: this is an experiment, and only a plain wallet can sign a budget, not a contract wallet such as a multisig. Also, <Link href="/security">these are the ways to lose money</Link>. The rules in full: <Link href="/docs/budgets">budgets and money</Link>.</p>
      </section>
    </Rails>
  );
}
