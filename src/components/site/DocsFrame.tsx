import Link from "next/link";
import { DOCS } from "@/config/nav";

export type Part = { id: string; title: string; body: React.ReactNode };
/** Side list, article, and the list of its parts. */
export function DocsFrame({ href, intro, parts }: { href: (typeof DOCS)[number]["href"]; intro: string; parts: Part[] }) {
  const i = DOCS.findIndex((d) => d.href === href);
  const groups = [...new Set(DOCS.map((d) => d.group))];
  const list = groups.map((g) => <div key={g}><b>{g}</b>{DOCS.filter((d) => d.group === g).map((d) => <Link key={d.href} href={d.href} aria-current={d.href === href ? "page" : undefined}>{d.title}</Link>)}</div>);
  return (
    <div className="docs">
      <aside className="side"><nav aria-label="Docs"><div className="docs-wide">{list}</div><details className="docs-small"><summary>All pages of the docs</summary>{list}</details></nav></aside>
      <article className="prose">
        <h1>{DOCS[i].title}</h1>
        <p className="lead">{intro}</p>
        {parts.map((p) => <section key={p.id} id={p.id} className="prose"><h2>{p.title}</h2>{p.body}</section>)}
        <div className="pager">{DOCS[i - 1] ? <Link href={DOCS[i - 1].href}>← {DOCS[i - 1].title}</Link> : <span />}{DOCS[i + 1] ? <Link href={DOCS[i + 1].href}>{DOCS[i + 1].title} →</Link> : <span />}</div>
      </article>
      <aside className="toc"><b>On this page</b>{parts.map((p) => <a key={p.id} href={`#${p.id}`}>{p.title}</a>)}</aside>
    </div>
  );
}
export const Table = ({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) => (
  <table className="table fold"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>
);
