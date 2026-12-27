import { Machines } from "@/components/live/Machines";
import { Stats } from "@/components/live/Stats";
import { Finish, PlainTop, Rails } from "@/components/site/Bits";
import { pageMeta } from "@/lib/page";

const TEXT = "Every machine is asked a short question once a minute. This page shows the results, the failed ones too.";
export const metadata = pageMeta("/status", "Machine status", TEXT);
export default function Status() {
  return (
    <Rails>
      <PlainTop eyebrow="Machine status" a="Who is awake" b="right now." text={TEXT} />
      <section className="sec"><Stats /></section>
      <section className="block"><Machines /></section>
      <section className="sec" style={{ padding: "0 var(--pad) 70px" }}><p className="note">A test asks for a fixed line of 24 tokens at most and costs nobody anything. It is skipped while all places of a machine are in use. The graphics card name is what the machine reports about itself. One more thing to know: there is only one gateway server, so if it stops, everything stops.</p></section>
      <Finish />
    </Rails>
  );
}
