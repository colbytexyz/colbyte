import { BRAND } from "./brand.ts";

/** What was run, when, how, and with what result. /evidence and the README print these; change them only after running again. */
export const CHECKED = "27 December 2026";
export const FACTS: { what: string; run: string; result: string }[] = [
  { what: "Contract, unit and fuzz tests", run: "forge test --match-contract ColbyteBalanceTest", result: "30 passed" },
  { what: "Contract, invariants over random actions", run: "forge test --match-contract Invariant", result: "2 passed" },
  { what: "Contract, copy of the chain with real USDG", run: "forge test --match-contract Fork --fork-url …", result: "2 passed" },
  { what: "Bugs planted on purpose, found by these tests", run: "bash contracts/test/mutations.sh", result: "8 of 8" },
  { what: "Gateway tests: budgets, moving on, attacks, privacy", run: "npm test", result: "107 passed" },
  { what: "End to end: three nodes, gateway, copy of the chain", run: "npm run test:e2e", result: "14 of 14 steps" },
];
/** Honest about who can repeat a check today. */
export const SOURCE_NOTE = BRAND.hasGithub ? "The source is public, so you can repeat this." : "The source is not public yet, so these are our word.";
export const NOT_TESTED = ["Any graphics card, and the real model on one", "A rented machine and a connection over the internet to it", "A deposit, a settlement or a withdrawal on the real chain", "The container image", "Many users at the same time, or days without a stop"];
