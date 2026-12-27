import Link from "next/link";
import { CodeBox } from "@/components/site/CodeBox";
import { KeyCta } from "@/components/live/KeyCta";
import { Finish, H2, PageTop, Rails } from "@/components/site/Bits";
import { BoxIcon, BracketsIcon, PlugIcon, ServerIcon } from "@/components/site/Icons";
import { Reveal } from "@/components/site/Reveal";
import { ART } from "@/config/assets";
import { BRAND, MACHINES_LIVE } from "@/config/brand";
import { LIMITS, MODEL } from "@/config/network";
import { pageMeta } from "@/lib/page";

const TEXT = "Two settings change: address and key. Then a tool made for the OpenAI chat format can talk to the network.";
export const metadata = pageMeta("/build", "Connect apps", TEXT);
const URL_ = `${BRAND.url}/v1`;
export default function Build() {
  return (
    <>
      <PageTop eyebrow="Connect apps" a="Keep your tool," b="change the address." text={TEXT} art={ART.tools}><Link className="btn" href="/docs/quickstart">First request</Link><KeyCta className="btn ghost" /></PageTop>
      <Rails>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack right-side"><p className="eyebrow">Examples</p><H2 a="Copy, paste," b="run." /><p className="lead">These use the standard request form. We have run the plain HTTP calls against the gateway; the two libraries are shown as their own docs describe them.</p></Reveal></section>
        <section className="two sec">
          <CodeBox title="Shell, streaming" code={`curl -N ${URL_}/chat/completions \\\n  -H "Authorization: Bearer $COLBYTE_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${MODEL.id}",\n    "stream": true,\n    "max_tokens": 300,\n    "messages": [{"role":"user","content":"Name three rivers."}]\n  }'`} />
          <CodeBox title="JavaScript, no library" code={`const r = await fetch("${URL_}/chat/completions", {\n  method: "POST",\n  headers: {\n    authorization: \`Bearer \${process.env.COLBYTE_KEY}\`,\n    "content-type": "application/json",\n  },\n  body: JSON.stringify({\n    model: "${MODEL.id}",\n    messages: [{ role: "user", content: "Name three rivers." }],\n  }),\n});\nconsole.log((await r.json()).choices[0].message.content);`} />
          <CodeBox title="Python with the openai package" code={`import os\nfrom openai import OpenAI\n\nclient = OpenAI(base_url="${URL_}",\n                api_key=os.environ["COLBYTE_KEY"])\nr = client.chat.completions.create(\n    model="${MODEL.id}",\n    messages=[{"role": "user", "content": "Name three rivers."}],\n)\nprint(r.choices[0].message.content)`} />
          <CodeBox title="Settings in a chat app" code={`Provider type   OpenAI compatible\nBase URL        ${URL_}\nAPI key         cb_…\nModel           ${MODEL.id}\nContext         ${MODEL.context}\nMax output      ${LIMITS.maxTokens}\nTools / vision  off`} />
        </section>
        <section className="block" style={{ paddingBottom: 56 }}><Reveal className="stack"><p className="eyebrow">Fit or no fit</p><H2 a="Four questions" b="before you start." /></Reveal></section>
        <section className="four sec">
          <div><PlugIcon size={24} /><h3>Can it set a base URL?</h3>Then it can reach the network. Some apps lock theirs, and nothing can be done from our side.</div>
          <div><BracketsIcon size={24} /><h3>Does it need functions?</h3>Function calls, JSON mode and pictures are refused with a clear message, not ignored.</div>
          <div><BoxIcon size={24} /><h3>How long are the texts?</h3>Prompt and answer share {MODEL.context.toLocaleString("en-US")} tokens. Coding agents often need far more.</div>
          <div><ServerIcon size={24} /><h3>How many at a time?</h3>{LIMITS.perKey} requests per key at once, {LIMITS.perWallet} per wallet. {MACHINES_LIVE ? "Three machines have nine places in all" : "The three planned machines will have nine places in all"}, for everybody.</div>
        </section>
        <Finish a="No key yet?" b="Sign a small budget." text="Start with one dollar or two. You can raise it later, and what you do not use stays yours." cta={<KeyCta />} more={{ href: "/docs/api", label: "API reference" }} />
      </Rails>
    </>
  );
}
