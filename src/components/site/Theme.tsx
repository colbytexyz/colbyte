"use client";

import { useSyncExternalStore } from "react";
import { MoonIcon, SunIcon } from "./Icons";

const subs = new Set<() => void>();
const get = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
const set = (t: "dark" | "light") => {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("cb1.theme", t);
  } catch {
    // the choice then lasts for this page only
  }
  subs.forEach((f) => f());
};
const useTheme = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), get, () => "light");

export function ThemeToggle() {
  const dark = useTheme() === "dark";
  return <button type="button" className="nav-icon" aria-label={dark ? "Use light colours" : "Use dark colours"} onClick={() => set(dark ? "light" : "dark")} data-testid="theme">{dark ? <SunIcon size={17} /> : <MoonIcon size={17} />}</button>;
}
export function ThemePair() {
  const t = useTheme();
  return (
    <span className="theme2" role="group" aria-label="Colours">
      <button type="button" aria-label="Light" aria-pressed={t === "light"} onClick={() => set("light")}><SunIcon size={16} /></button>
      <button type="button" aria-label="Dark" aria-pressed={t === "dark"} onClick={() => set("dark")}><MoonIcon size={16} /></button>
    </span>
  );
}
