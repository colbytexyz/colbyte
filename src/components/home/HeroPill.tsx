"use client";

import Link from "next/link";
import { MACHINES_LIVE } from "@/config/brand";
import { useNetwork } from "@/components/live/useNetwork";

/** Says first whether anything can answer. The words before the first reading come from the owner's switch in the config. */
export function HeroPill() {
  const n = useNetwork();
  const on = n && n !== "down" ? n.online > 0 : MACHINES_LIVE;
  return <Link className="pill" href="/roadmap" data-testid="pill">{on ? "An experiment on Robinhood Chain." : "No machine is online yet."} See what works today</Link>;
}
