import { isAddress } from "./brand.ts";

/*
 * ColbyteBalance on Robinhood Chain (4663). With an empty `balance` every page says "not deployed yet" and paid actions stay off.
 * After the deployment fill balance, block and tx here (one place).
 */
export const DEPLOYED = {
  balance: "" as string,
  block: 0,
  tx: "" as string,
};

/**
 * The owner's switch for the site: deposits are offered only when this is true AND the contract itself says depositsOpen.
 * Turn it on once machines answer and a full cycle (deposit, request, settle, exit) was done with a team wallet.
 */
export const DEPOSITS_OFFERED: boolean = false;
/** Names the news in the line at the top. Who closed it sees the line again when the news changes. */
export const BAR = DEPOSITS_OFFERED ? "keys-open" : "keys-closed";

export const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;

/** Contract constants, repeated for pages that render without a chain read. A test compares them with the source. */
export const RULES = { walletCap: 25, totalCap: 1_000, exitDelaySec: 3_600, cancelWindowSec: 3_600, maxBudgetDays: 90 } as const;

/** Team transactions shown on /evidence once they exist. */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

export const contractLive = isAddress(DEPLOYED.balance);
