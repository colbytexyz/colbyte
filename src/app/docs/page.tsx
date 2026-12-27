import { DocsFrame } from "@/components/site/DocsFrame";
import { pageMeta } from "@/lib/page";
import { PAGES } from "./content";

export const metadata = pageMeta("/docs", "Docs", PAGES[""].intro);
export default function Docs() {
  return <DocsFrame href="/docs" {...PAGES[""]} />;
}
