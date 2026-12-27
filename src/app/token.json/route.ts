import { ASSETS } from "@/config/assets";
import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { DEPLOYED, contractLive } from "@/config/contracts";

export const dynamic = "force-static";
/** Machine-readable identity. Null means: does not exist yet. */
export function GET() {
  return Response.json({
    name: BRAND.name, symbol: BRAND.ticker, chain: CHAIN.name, chainId: CHAIN.id, address: TOKEN.isLive ? BRAND.ca : null, launched: TOKEN.isLive,
    contracts: { ColbyteBalance: contractLive ? DEPLOYED.balance : null },
    website: BRAND.url, x: BRAND.x || null, github: BRAND.hasGithub ? BRAND.github : null, logo: `${BRAND.url}${ASSETS.token}`,
    neededToUse: false, features: [{ name: "Pay with the token", status: "concept" }, { name: "Provider deposit", status: "concept" }, { name: "Vote on the model", status: "concept" }],
  });
}
