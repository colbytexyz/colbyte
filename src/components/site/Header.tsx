"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND } from "@/config/brand";
import { BAR, DEPOSITS_OFFERED } from "@/config/contracts";
import { NAV, PAGES } from "@/config/nav";
import { KeyCta } from "@/components/live/KeyCta";
import { NavWallet } from "@/components/wallet/WalletButton";
import { CloseIcon, GithubIcon, MenuIcon, XIcon } from "./Icons";
import { Mark } from "./Mark";
import { ThemeToggle } from "./Theme";
import { useFocusTrap } from "./useFocusTrap";

export function Header() {
  const path = usePathname();
  const [bar, setBar] = useState(true);
  const [open, setOpen] = useState(false);
  // Kept with the news it carried, so a later line shows again. The script in the layout reads it before the first paint.
  const hide = () => {
    setBar(false);
    try {
      localStorage.setItem("cb1.bar", BAR);
    } catch {
      // then it is hidden for this page only
    }
  };
  return (
    <>
      <a className="skip" href="#content">Jump to the page</a>
      {bar ? (
        <div className="bar">
          <p>{DEPOSITS_OFFERED ? "Paid API keys are open, with small limits." : "Paid API keys are not open yet."} <Link href={DEPOSITS_OFFERED ? "/keys" : "/status"}>{DEPOSITS_OFFERED ? "Make one" : "Look at the machines"} →</Link></p>
          <button type="button" aria-label="Hide this line" onClick={hide}><CloseIcon size={18} /></button>
        </div>
      ) : null}
      <header className="head">
        <div className="head-in">
          <Link href="/" className="logo" aria-label={`${BRAND.name}, first page`}><Mark />{BRAND.name}</Link>
          <nav className="nav" aria-label="Main">
            {NAV.map((n) =>
              n.items ? (
                <div className="drop" key={n.label}>
                  <button type="button" aria-haspopup="true">{n.label} <span aria-hidden="true" style={{ fontSize: 10 }}>▾</span></button>
                  <div className="drop-menu">{n.items.map((i) => <Link key={i.href} href={i.href}>{PAGES[i.href]}<small>{i.note}</small></Link>)}</div>
                </div>
              ) : <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}>{n.label}</Link>,
            )}
          </nav>
          <div className="head-end">
            {BRAND.hasX ? <a className="nav-icon" href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}><XIcon size={17} /></a> : null}
            {BRAND.hasGithub ? <a className="nav-icon" href={BRAND.github} target="_blank" rel="noreferrer" aria-label="Source code"><GithubIcon size={18} /></a> : null}
            <ThemeToggle />
            <NavWallet />
            <KeyCta className="btn cta" />
            <button type="button" className="nav-icon burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(true)} data-testid="burger"><MenuIcon size={20} /></button>
          </div>
        </div>
      </header>
      {open ? <Sheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Sheet({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return createPortal(
    <div className="sheet" ref={box} role="dialog" aria-modal="true" aria-label="Menu">
      <div className="sheet-top"><span className="logo"><Mark />{BRAND.name}</span><button type="button" className="nav-icon" aria-label="Close menu" onClick={onClose}><CloseIcon size={20} /></button></div>
      <nav aria-label="Menu">
        {(["/chat", "/network", "/status", "/providers", "/pools", "/build", "/prices", "/docs"] as const).map((h) => <Link key={h} href={h} onClick={onClose}>{PAGES[h]}</Link>)}
      </nav>
      <KeyCta onClick={onClose} />
    </div>,
    document.body,
  );
}
