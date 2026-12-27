import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DeployPanel } from "@/components/live/DeployPanel";
import { PlainTop, Rails } from "@/components/site/Bits";

export const metadata = { title: "Deploy", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
// Owner tool, closed unless this computer was started with COLBYTE_LOCAL_DEPLOY=1 (npm run start:deploy). A Host header alone opens nothing.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export default async function DeployPage() {
  const host = (await headers()).get("host") ?? "";
  if (process.env.COLBYTE_LOCAL_DEPLOY !== "1" || process.env.TRUST_PROXY_HEADERS === "1" || !LOCAL_HOST.test(host)) notFound();
  return (
    <Rails>
      <PlainTop eyebrow="Owner tool" a="Deploy" b="ColbyteBalance." text="This page exists on this computer only. Your wallet signs; no key is entered here." />
      <section className="sec" style={{ padding: "0 var(--pad) 100px" }}><DeployPanel /></section>
    </Rails>
  );
}
