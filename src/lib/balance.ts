import { parseAbi } from "viem";
import { CHAIN, isAddress } from "../config/brand.ts";

/* ColbyteBalance as the site and the gateway use it: ABI, the typed data a wallet signs, and plain words for refusals. */

export const BALANCE_ABI = parseAbi([
  "struct Account { uint128 balance; uint64 exitAt; uint32 epoch; }",
  "struct KeyUse { uint64 settled; uint64 cancelledAt; }",
  "struct KeyBudget { address user; bytes32 keyHash; uint64 maxTotal; uint64 validUntil; uint32 epoch; address operator; address payee; }",
  "function deposit(uint256 amount)",
  "function cancelKey(bytes32 keyHash)",
  "function requestExit()",
  "function cancelExit()",
  "function exit(address to)",
  "function settle(KeyBudget budget, uint64 total, bytes signature)",
  "function collect()",
  "function accountOf(address user) view returns (Account)",
  "function keyOf(address user, bytes32 keyHash) view returns (KeyUse)",
  "function budgetDigest(KeyBudget b) view returns (bytes32)",
  "function checkBudget(KeyBudget b, bytes signature) view",
  "function depositsOpen() view returns (bool)",
  "function totalBalance() view returns (uint256)",
  "function uncollected() view returns (uint256)",
  "function owner() view returns (address)",
  "function operator() view returns (address)",
  "function payee() view returns (address)",
  "function USDG() view returns (address)",
  "error NotOwner()", "error NotOperator()", "error ZeroAddress()", "error ZeroAmount()", "error DepositsClosed()", "error OverWalletCap()",
  "error OverTotalCap()", "error WrongAmountReceived()", "error ExitPending()", "error NoExitRequested()", "error StillWaiting()",
  "error ExitReady()", "error AlreadyCancelled()", "error KeyIsCancelled()", "error WrongEpoch()", "error BudgetExpired()", "error BudgetTooLong()",
  "error OverBudget()", "error OverBalance()", "error NothingNew()", "error BadSignature()", "error WrongPair()",
]);
export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

type Hex = `0x${string}`;
/** `maxTotal` is the most the key can cost over its whole life, in millionths of a USDG. */
export type KeyBudget = { user: Hex; keyHash: Hex; maxTotal: number; validUntil: number; epoch: number; operator: Hex; payee: Hex };

const DOMAIN_TYPE = [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }];

export function budgetTypedData(b: KeyBudget, contract: string) {
  return {
    domain: { name: "ColbyteBalance", version: "1", chainId: CHAIN.id, verifyingContract: contract },
    primaryType: "KeyBudget",
    types: {
      EIP712Domain: [...DOMAIN_TYPE, { name: "verifyingContract", type: "address" }],
      KeyBudget: [
        { name: "user", type: "address" },
        { name: "keyHash", type: "bytes32" },
        { name: "maxTotal", type: "uint64" },
        { name: "validUntil", type: "uint64" },
        { name: "epoch", type: "uint32" },
        { name: "operator", type: "address" },
        { name: "payee", type: "address" },
      ],
    },
    message: { ...b, maxTotal: String(b.maxTotal), validUntil: String(b.validUntil) },
  };
}

/** Free signatures for the gateway only; they can move no money. */
export function gatewayTypedData(kind: "StopKey" | "ReadKeys", message: Record<string, string | number>) {
  return {
    domain: { name: "COLBYTE gateway", version: "1", chainId: CHAIN.id },
    primaryType: kind,
    types: {
      EIP712Domain: DOMAIN_TYPE,
      [kind]: kind === "StopKey" ? [{ name: "user", type: "address" }, { name: "keyHash", type: "bytes32" }] : [{ name: "user", type: "address" }, { name: "issuedAt", type: "uint64" }],
    },
    message,
  };
}

export const budgetArg = (b: KeyBudget) => ({ ...b, maxTotal: BigInt(b.maxTotal), validUntil: BigInt(b.validUntil) });
export const isHash = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-f]{64}$/.test(v);

/** Reads a budget out of untrusted JSON; null unless every field has the right form. */
export function parseBudget(v: unknown): KeyBudget | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const int = (x: unknown, max: number): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= max;
  if (!isAddress(o.user) || !isHash(o.keyHash) || !int(o.maxTotal, 1e12) || !int(o.validUntil, 1e11) || !int(o.epoch, 0xffffffff) || !isAddress(o.operator) || !isAddress(o.payee)) return null;
  const low = (a: string) => a.toLowerCase() as Hex;
  return { user: low(o.user), keyHash: o.keyHash, maxTotal: o.maxTotal, validUntil: o.validUntil, epoch: o.epoch, operator: low(o.operator), payee: low(o.payee) };
}

export const REFUSALS: Record<string, string> = {
  DepositsClosed: "Deposits are closed in the contract. Withdrawals are not.",
  OverWalletCap: "This would lift your balance above the 25 USDG limit for one wallet.",
  OverTotalCap: "The contract is full: all wallets together have reached its limit.",
  ExitPending: "A withdrawal is waiting. Take it out or cancel it first.",
  NoExitRequested: "Ask for the withdrawal first.",
  StillWaiting: "The one-hour wait is not over yet.",
  ZeroAmount: "Enter an amount above zero.",
  WrongAmountReceived: "The token did not arrive in full, so the deposit was refused.",
  AlreadyCancelled: "This key is already cancelled in the contract.",
  KeyIsCancelled: "This key was cancelled in the contract.",
  WrongEpoch: "You withdrew since this budget was signed. Sign a new one.",
  BudgetExpired: "This budget has ended.",
  BudgetTooLong: "A budget can run for 90 days at most.",
  BadSignature: "The signature does not belong to this wallet and budget.",
  WrongPair: "The operator or payee changed. Reload the page and sign again.",
  ExitReady: "A withdrawal is ready. Take it out or cancel it first.",
};
