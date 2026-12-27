import Link from "next/link";
import { DotField } from "./DotField";
import { Reveal } from "./Reveal";

export function H2({ a, b, one, as: T = "h2", className = "" }: { a: string; b?: string; one?: boolean; as?: "h1" | "h2" | "h3"; className?: string }) {
  return <T className={`px h2 ${one ? "one" : ""} ${className}`}>{a} {b ? <span>{b}</span> : null}</T>;
}
export const Gap = () => <div className="gap" aria-hidden="true" />;
export const Rails = ({ children }: { children: React.ReactNode }) => <div className="rails"><div className="col">{children}</div></div>;

/** Top of an inner page: words on the right, picture on the left. */
export function PageTop({ eyebrow, a, b, text, art, children }: { eyebrow: string; a: string; b: string; text: string; art: string; children?: React.ReactNode }) {
  return (
    <section className="page-top">
      <div className="page-pic"><img src={art} alt="" width={1440} height={1600} fetchPriority="high" /></div>
      <div className="words stack">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="px h2x">{a} <span>{b}</span></h1>
        <p className="lead">{text}</p>
        {children ? <div className="row">{children}</div> : null}
      </div>
    </section>
  );
}
/** Top of a page without a picture. */
export function PlainTop({ eyebrow, a, b, text, children }: { eyebrow: string; a: string; b?: string; text: string; children?: React.ReactNode }) {
  return (
    <section className="simple-top stack">
      <p className="eyebrow">{eyebrow}</p>
      <H2 as="h1" a={a} b={b} />
      <p className="lead">{text}</p>
      {children}
    </section>
  );
}
export function Finish({ a = "Ask one question,", b = "for nothing.", text = "No wallet and no account. The box answers while at least one machine is online.", href = "/chat", label = "Open the chat", cta, more = { href: "/docs", label: "Read the docs" } }: { a?: string; b?: string; text?: string; href?: string; label?: string; cta?: React.ReactNode; more?: { href: string; label: string } }) {
  return (
    <section className="finish">
      <Reveal>
        <div className="finish-in">
          <DotField tone="light" />
          <H2 a={a} b={b} one />
          <p className="lead" style={{ maxWidth: 420 }}>{text}</p>
          <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
            {cta ?? <Link className="btn" href={href}>{label}</Link>}
            <Link className="link" href={more.href}>{more.label} →</Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
export function Lines({ rows, className = "lines" }: { rows: [string, React.ReactNode][]; className?: string }) {
  return <dl className={className}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
