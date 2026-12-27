import { H2 } from "./Bits";

export type QA = [string, React.ReactNode];
/** Questions on the left, the heading on the right. */
export function Faq({ a, b, list }: { a: string; b: string; list: QA[] }) {
  return (
    <section className="block faq">
      <div>{list.map(([q, x], i) => <details key={q} open={i === 0} name="faq"><summary>{q}</summary><div className="answer">{x}</div></details>)}</div>
      <H2 a={a} b={b} />
    </section>
  );
}
