import Link from "next/link";
import { ChatRoom } from "@/components/live/ChatRoom";
import { PlainTop, Rails } from "@/components/site/Bits";
import { FREE, MODEL } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = `Free, without a wallet: ${FREE.perVisitor} questions a day to ${MODEL.name}. The talk stays in this page and is gone when you close it.`;
export const metadata = pageMeta("/chat", "Chat", TEXT);
export default function Chat() {
  return (
    <Rails>
      <PlainTop eyebrow="Chat" a="Say something" b="to a small machine." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 110px" }}>
        <ChatRoom />
        <div className="callout warn" style={{ marginTop: 24 }}>
          <b>Before you type</b>
          <p>Whoever controls the machine that answers could read your text, and answers can be wrong or made up. No passwords, no keys, no private records, no decisions about health, law or money. <Link className="link" href="/privacy">What we keep</Link></p>
        </div>
      </section>
    </Rails>
  );
}
