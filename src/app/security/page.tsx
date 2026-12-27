import Link from "next/link";
import { Finish, PlainTop, Rails } from "@/components/site/Bits";
import { Table } from "@/components/site/DocsFrame";
import { BRAND, MACHINES_LIVE } from "@/config/brand";
import { RULES } from "@/config/contracts";
import { pageMeta } from "@/lib/page";

const TEXT = "Read this before you put money in. It lists how you could lose some, who holds which power, and what limits the damage.";
export const metadata = pageMeta("/security", "Security", TEXT);
export default function Security() {
  return (
    <Rails>
      <PlainTop eyebrow="Security" a="How this" b="could go wrong." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 100px" }}>
        <div className="prose" style={{ maxWidth: 900 }}>
          <h2>Losing money</h2>
          <Table head={["What could happen", "How bad", "What limits it"]} rows={[
            ["A mistake in our contract", "Everything in it", `${RULES.walletCap} USDG per wallet and ${RULES.totalCap.toLocaleString("en-US")} in all. Nobody outside the team has checked the code`],
            ["Our server or its operator key is taken over", "Up to the signed budgets of active keys", "Charges can only reach the payee you signed for, not the thief. You can cancel or leave without us"],
            ["We charge more than you used", "Up to the signed budget of the key", "You would see it on the chain. Sign small budgets"],
            ["A machine reports too many tokens", "A fraction of a cent per request", "The gateway checks the count against the text it passed on. An empty answer costs nothing"],
            ["Your API key leaks", "What is left of its budget", <><code key="d">DELETE /v1/key</code> with the key itself stops it at once</>],
            ["The issuer of USDG freezes an address or pauses the token", "Your balance is stuck", "Nothing we can do. That power belongs to the issuer"],
            ["Your wallet is taken over", "Your balance", "Nothing here can undo it"],
          ]} />
          <h2>Losing privacy</h2>
          <p>A machine reads the prompts it answers, and so does our gateway while it passes them on. Our programs write none of it down. A person with full access to one of these computers could still read along: us, and in theory the company that rents out the machine. On the chain everybody can see your address, your deposits and the charged total of each key.</p>
          <h2>Losing service</h2>
          <p>There is one gateway. If it stops, no key works, although everybody can still withdraw from the contract. {MACHINES_LIVE ? "The machines are" : "The machines will be"} cheap rented ones and may disappear at any time; when none is left, requests get a 503.</p>
          <h2>Who holds which key</h2>
          <Table head={["Key", "Where", "Power"]} rows={[["Owner", "A wallet of the team, not on a server", "Opens and closes deposits, changes operator and payee"], ["Operator", "On the gateway", "Settles inside signed budgets"], ["Payee", "A wallet of the team", "Receives the charges"], ["Machine tokens", "One on each machine", "Lets that machine answer. No money"]]} />
          <h2>Report a problem</h2>
          <p>{BRAND.hasGithub ? <>Use the Security tab of <a href={BRAND.github}>the repository</a> to write to us privately.</> : "The source is about to be published. Its repository will have a private form for reports, and the link will stand here."} Please do not post a way to take money in public first. We pay no rewards.</p>
          <p>More: <Link href="/docs/contract">what the contract allows</Link>, <Link href="/evidence">what was tested</Link>.</p>
        </div>
      </section>
      <Finish />
    </Rails>
  );
}
