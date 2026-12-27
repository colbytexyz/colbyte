"use client";

import Link from "next/link";
import { useNetwork } from "./useNetwork";

/** Leads to the key page once a key can really be paid for. Until then the words and the way are about how it will work. */
export function KeyCta({ className = "btn", onClick }: { className?: string; onClick?: () => void }) {
  const n = useNetwork();
  const open = n !== null && n !== "down" && n.paidOpen;
  return <Link className={className} href={open ? "/keys" : "/docs/quickstart"} onClick={onClick} data-testid="key-cta">{open ? "Make an API key" : "See how keys work"}</Link>;
}
