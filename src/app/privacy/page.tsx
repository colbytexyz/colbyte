import Link from "next/link";
import { PlainTop, Rails } from "@/components/site/Bits";
import { Table } from "@/components/site/DocsFrame";
import { pageMeta } from "@/lib/page";

const TEXT = "What we keep, for how long, and what others can see. As of 27 December 2026.";
export const metadata = pageMeta("/privacy", "Privacy", TEXT);
export default function Privacy() {
  return (
    <Rails>
      <PlainTop eyebrow="Privacy" a="We keep numbers," b="not what you wrote." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 110px" }}>
        <div className="prose" style={{ maxWidth: 900 }}>
          <h2>In our database</h2>
          <Table head={["What", "Why", "How long"]} rows={[
            ["Wallet address, SHA-256 sum of each key, budget and signature, time it was made or stopped", "To check a request and to settle", "As long as the service runs"],
            ["Used total of each key", "To bill", "As long as the service runs"],
            ["How often requests of a wallet ended without a word to charge for", "To stop waste", "One day, in memory only"],
            ["Count of free questions, stored under a scrambled form of your internet address", "To share them out", "Two days. The value used to scramble is thrown away with it"],
            ["Test results of the machines, number of answers and tokens in all", "For the status page", "Seven days for the tests, the totals for good"],
          ]} />
          <h2>Not in it</h2>
          <p>Prompts, answers, your API key, your email, your name. The gateway writes one line per request to its log: time, route, status and duration. No address, no key, no text.</p>
          <h2>Who can read a prompt anyway</h2>
          <p>It is encrypted between you and our gateway, and once more on its way to the machine. In both places it lies readable in memory while it is worked on. The team, the host of our server, the company in front of it that filters traffic, and whoever controls the rented machine could look at it with enough effort. So <strong>do not send anything that would hurt if a stranger read it</strong>.</p>
          <h2>In your browser</h2>
          <p>Your choice of colours, whether you closed the line at the top and, after connecting, your wallet address. Nothing else, no tracking, no third-party scripts. A chat is gone when you leave the page.</p>
          <h2>On the chain</h2>
          <p>Deposits, withdrawals, cancelled keys and settled totals are public and cannot be deleted. They carry your address and the sum of the key.</p>
          <p>See also <Link href="/security">what could go wrong</Link>.</p>
        </div>
      </section>
    </Rails>
  );
}
