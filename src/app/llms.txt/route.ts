import { BRAND, CHAIN, MACHINES_LIVE, TOKEN } from "@/config/brand";
import { DEPLOYED, DEPOSITS_OFFERED, RULES, contractLive } from "@/config/contracts";
import { DOCS, PAGES } from "@/config/nav";
import { FREE, MODEL, PRICE } from "@/config/network";

export const dynamic = "force-static";
export function GET() {
  const text = `# ${BRAND.name}

> ${BRAND.description}

State: experimental. The first three machines are to be run by the ${BRAND.name} team; GET /api/network says how many are online now. Machines of other people, provider payouts and a model check are planned and do not exist.
Contract ColbyteBalance on ${CHAIN.name} (${CHAIN.id}): ${contractLive ? DEPLOYED.balance : "not deployed yet"}. Paid keys: ${DEPOSITS_OFFERED ? "open" : "not open yet"}.
Token ${BRAND.symbol}: ${TOKEN.isLive ? BRAND.ca : "not launched"}. It is not needed to use the network.
${BRAND.independent}
Recorded test run on one computer with a tiny test model, not live: ${BRAND.url}/proof/e2e-run.json
No outside review of the code so far. Limits: ${RULES.walletCap} USDG per wallet, ${RULES.totalCap} USDG in all.

## API
Base URL: ${BRAND.url}/v1 (OpenAI chat format, text only, no tools)
Model: ${MODEL.id} (${MODEL.name}, ${MODEL.quant}, ${MODEL.license}), ${MODEL.context} tokens for prompt and answer
Price per million tokens: ${(PRICE.input / 1e6).toFixed(2)} USDG in, ${(PRICE.output / 1e6).toFixed(2)} USDG out
Free: ${FREE.perVisitor} questions a day in the browser${MACHINES_LIVE ? "" : ", once a machine is online"}
Early close: the prompt and the words written so far are charged. Refused requests and answers our side breaks off cost 0.
Paid keys need a plain wallet; contract wallets cannot sign a budget.

## Privacy
Prompts are not stored, but whoever controls a machine could read them. Do not send secrets.

## Pages
${[...Object.entries(PAGES).map(([h, t]) => `- [${t}](${BRAND.url}${h})`), ...DOCS.slice(1).map((d) => `- [${d.title}](${BRAND.url}${d.href})`)].join("\n")}
`;
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
