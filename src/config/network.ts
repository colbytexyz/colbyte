/*
 * The model, the price and every limit of the network. The gateway enforces these numbers and the pages print them, so they cannot differ.
 */

/** The one open model. File, revision and hash are pinned: a machine that reports another hash is not used. */
export const MODEL = {
  id: "ministral-3-8b",
  name: "Ministral 3 8B Instruct",
  maker: "Mistral AI",
  repo: "mistralai/Ministral-3-8B-Instruct-2512-GGUF",
  revision: "0102285ad796bd99af90f58de616092e5630e970",
  file: "Ministral-3-8B-Instruct-2512-Q5_K_M.gguf",
  sha256: "7a5454127ec772e2389f0e71a77fedb88b83d4366d8a69facd0cfd0898f04d35",
  bytes: 6_059_268_512,
  quant: "Q5_K_M",
  license: "Apache-2.0",
  /** Tokens one request can use for prompt and answer together. */
  context: 8_192,
} as const;

/** Tiny model for runs on this computer only (local test mode). Never offered to visitors. */
export const TEST_MODEL = {
  id: "local-test-135m",
  sha256: "5a1395716f7913741cc51d98581b9b1228d80987a9f7d3664106742eb06bba83",
} as const;

/** Price in millionths of a USDG per one million tokens. 100_000 = 0.10 USDG. */
export const PRICE = { input: 100_000, output: 150_000 } as const;

/** What the price is based on. The rent is the ceiling the team set, not a measured bill. */
export const COST_BASIS = { rentCapUsdMonth: 200, machines: 3 } as const;

export const LIMITS = {
  bodyBytes: 96 * 1024,
  messages: 64,
  /** Most tokens one answer can have. */
  maxTokens: 2_048,
  defaultTokens: 512,
  /** Requests one key can have running or waiting at once. */
  perKey: 4,
  /** The same over all keys of a wallet, so that one wallet cannot take every place and the whole line. */
  perWallet: 8,
  queue: 24,
  queueWaitMs: 20_000,
  firstTokenMs: 25_000,
  /** More time for the first word, per prompt token the machine has to read just then. Set wide; no graphics card has been measured. */
  readMs: 2,
  stallMs: 20_000,
  totalMs: 180_000,
  /** Tokens an answer must have by then to count as cut at its time limit. With fewer the machine is taken to be stuck. */
  leastWords: 60,
  attempts: 3,
  keysPerWallet: 10,
  /** All keys a wallet can ever have, stopped ones included: each one is something the gateway has to read. */
  keysEver: 100,
  /** Smallest and largest budget a key can have, in millionths of a USDG. */
  minBudget: 10_000,
  maxBudget: 100_000_000,
  /** A key needs this much balance behind it when it is registered. */
  minBalance: 100_000,
  /** Most a wallet can have used and not settled, in millionths of a USDG. Whatever goes wrong while settling, the loss ends here. */
  maxOpen: 200_000,
  /**
   * Requests of a wallet that put a machine to work and end without a word to charge for: dropped before the first word, answered with
   * nothing (a `stop` text that comes first does that), or rejected by the model.
   */
  unpaidPerMinute: 10,
  unpaidPerDay: 200,
  /** When a request brought no word, the machine gets our own test question, but not more often than this. */
  doubtMs: 30_000,
  /** Requests one machine gets at once. Set here and not by the machine; COLBYTE_NODES can name another number per machine. */
  slotsPerMachine: 3,
  /** Text a machine may send: bytes per piece, and bytes per token of the answer in all. Beyond it the machine is cut off. */
  pieceBytes: 4_096,
  bytesPerToken: 64,
} as const;

export const FREE = { perVisitor: 5, perBlock: 30, perDay: 300, maxTokens: 256, maxChars: 2_000, messages: 6 } as const;

export const SETTLE = {
  /** Settle a key once this much is open, or at once when the user leaves, stops the key, or the budget is about to end. */
  threshold: 50_000,
  /** Less than this is never worth a transaction. */
  dust: 10_000,
  ageSec: 86_400,
  /** The gateway stops using a budget this long before it ends, so that the last use can still be settled. */
  endMarginSec: 3_600,
  txPerDay: 300,
  /** One wallet gets this many of the ordinary ones. */
  txPerWallet: 24,
  /**
   * Kept apart, out of txPerDay, for keys in their last hour: leaving, cancelled or at their end. Used when the ordinary share is gone, for
   * sums worth it, and only so many per wallet. A wallet has ten active keys, so one that leaves can always be settled in full.
   */
  lastPerDay: 100,
  lastPerWallet: 12,
  lastMinimum: 25_000,
} as const;

export const PROBE = { everyMs: 60_000, keepHours: 168, keepLast: 60 } as const;

/** Cost of a request in pico-USDG (10^-12), an exact whole number: tokens × millionths per million tokens. */
export const costPico = (input: number, output: number) => input * PRICE.input + output * PRICE.output;
export const PICO = 1_000_000;
export const usd = (micro: number) => (micro / 1e6).toFixed(2);
