import Link from "next/link";
import { ART } from "@/config/assets";
import { BRAND } from "@/config/brand";
import { FOOTER, PAGES } from "@/config/nav";
import { GithubIcon, XIcon } from "./Icons";
import { Mark } from "./Mark";
import { ThemePair } from "./Theme";

export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-in">
        {FOOTER.map((c) => (
          <div key={c.title}>
            <h2>{c.title}</h2>
            <ul>{c.links.map((h) => <li key={h}><Link href={h}>{PAGES[h]}</Link></li>)}</ul>
          </div>
        ))}
        <Link href="/" className="logo" aria-label={`${BRAND.name}, first page`}><Mark />{BRAND.name}</Link>
      </div>
      <div className="foot-end">
        <span className="row">
          <ThemePair />
          {BRAND.hasX ? <a className="nav-icon" href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}><XIcon size={16} /></a> : null}
          {BRAND.hasGithub ? <a className="nav-icon" href={BRAND.github} target="_blank" rel="noreferrer" aria-label="Source code"><GithubIcon size={17} /></a> : null}
        </span>
        <span>© 2026 {BRAND.name} Team. Experimental software, small limits. {BRAND.independent}</span>
      </div>
      <img className="foot-pic" src={ART.footer} alt="" width={2880} height={1280} loading="lazy" />
    </footer>
  );
}
