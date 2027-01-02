// Single place to change project identity. Everything on the site reads from here.
// To publish the token contract address, replace CA below. Anything that is not 0x + 40 hex reads as "not launched yet".

/** Contract address of $COLBYTE on Robinhood Chain. */
const CA: string = "0x5e15f2223359e0cb919df54a428ad5a2c161cf7d";
/** True once the domain serves this site. While false, pages carry noindex. */
export const DOMAIN_LIVE: boolean = false;
/** True once three machines answer on the public gateway. Until then the pages speak of the machines as planned. */
export const MACHINES_LIVE: boolean = false;
/** X account without the @. Empty hides every X link. */
const X_HANDLE: string = "colbytexyz";
/** Public source repository. Empty hides every link to it. */
const GITHUB: string = "https://github.com/colbytexyz/colbyte";

export const isAddress = (v: unknown): v is `0x${string}` => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v);

export const BRAND = {
  name: "COLBYTE",
  slug: "colbyte",
  ticker: "COLBYTE",
  symbol: "$COLBYTE",
  domain: "colbyte.xyz",
  url: "https://colbyte.xyz",
  tagline: "Many machines. One AI network.",
  slogan: "Share compute. Serve AI.",
  description:
    `An API for one open AI model, ${MACHINES_LIVE ? "served by" : "built to run on"} several machines. If a machine drops out before the first word, another takes the request. Every key has a spending budget you sign. Paid in USDG on Robinhood Chain.`,
  x: X_HANDLE ? `https://x.com/${X_HANDLE}` : "",
  xHandle: X_HANDLE ? `@${X_HANDLE}` : "",
  hasX: X_HANDLE.length > 0,
  github: GITHUB,
  hasGithub: /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(GITHUB),
  ca: CA,
  /** Said in the footer and in the terms. */
  independent: "COLBYTE is an independent project and is not connected to any other AI network.",
} as const;

const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";

export const CHAIN = {
  id: 4663,
  hex: "0x1237",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  decimals: 18,
  publicRpc: PUBLIC_RPC,
  explorer: "https://robinhoodchain.blockscout.com",
} as const;

/** wallet_addEthereumChain parameters, used when the wallet does not know the chain yet (error 4902). */
export function addChainParams() {
  return {
    chainId: CHAIN.hex,
    chainName: CHAIN.name,
    rpcUrls: [CHAIN.publicRpc],
    blockExplorerUrls: [CHAIN.explorer],
    nativeCurrency: { name: "Ether", symbol: CHAIN.nativeSymbol, decimals: CHAIN.decimals },
  };
}

export const TOKEN = { isLive: isAddress(CA) };

export const explorerAddress = (a: string) => `${CHAIN.explorer}/address/${a}`;
export const explorerTx = (h: string) => `${CHAIN.explorer}/tx/${h}`;
export const LAUNCHPAD = { name: "Pons", tokenUrl: (a: string) => `https://ponsfamily.com/launchpad/${a.toLowerCase()}` } as const;
export function shortAddress(address: string, head = 6, tail = 4) {
  return address.length <= head + tail + 2 ? address : `${address.slice(0, head)}…${address.slice(-tail)}`;
}
