import { Finish, PlainTop, Rails } from "@/components/site/Bits";
import { pageMeta } from "@/lib/page";

const TEXT = "Three stages, without dates. A stage begins when the one before it has held up. Everything called planned does not exist yet.";
export const metadata = pageMeta("/roadmap", "Roadmap", TEXT);
const STAGES: [string, string, string[]][] = [
  ["Stage 1", "Built, waiting for its start", ["Gateway with budgets, moving on to another machine and an open status page", "Node app with pinned engine and model", "ColbyteBalance: deposits, signed budgets, a way out without us", "Free chat, API keys in the OpenAI chat format", "Still to do: rent three machines, test on their cards, deploy, one full round with a team wallet, then open deposits"]],
  ["Stage 2", "Planned", ["A check that shows which model a machine really runs", "A second model, and a larger one if the cards allow it", "A second gateway, so that one failure does not stop everything", "Review of the contract by somebody outside the team"]],
  ["Stage 3", "Planned", ["A score for every provider, open to all", "A contract that pays providers", "Pools of computers that belong to other people", "Consent per key: answer only on our own machines, or on anybody's"]],
];
export default function Roadmap() {
  return (
    <Rails>
      <PlainTop eyebrow="Roadmap" a="Now, next," b="and maybe." text={TEXT} />
      <section className="sec" style={{ padding: "0 var(--pad) 110px" }}>
        <div className="stack" style={{ gap: 24, justifyItems: "stretch" }}>
          {STAGES.map(([a, b, list], i) => (
            <div className="panel state" key={a} style={{ gridTemplateColumns: undefined }}>
              <div><h2 className="px h3">{a}</h2><p className={i ? "note" : "note good"}>{b}</p></div>
              <ul className="ticks" style={{ margin: 0 }}>{list.map((x) => <li key={x} style={{ gridTemplateColumns: "12px 1fr" }}><span aria-hidden="true">·</span>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>
      <Finish />
    </Rails>
  );
}
