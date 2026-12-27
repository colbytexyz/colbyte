import { hashTypedData, recoverAddress, type Hex } from "viem";

const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const pad = (n: bigint) => n.toString(16).padStart(64, "0");

/**
 * The one form the contract takes: 65 bytes, low s, v 27 or 28. Wallets also hand out v as 0 or 1 and the 64-byte short form; both mean the
 * same signature and are rewritten. Everything else is null: other lengths (contract wallets), zero values, and the high-s twin that anyone
 * can make from a valid signature.
 */
export function normalSignature(sig: string): Hex | null {
  if (!/^0x([0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(sig)) return null;
  const h = sig.slice(2).toLowerCase();
  const r = BigInt(`0x${h.slice(0, 64)}`);
  let s = BigInt(`0x${h.slice(64, 128)}`);
  let odd: boolean;
  if (h.length === 128) {
    odd = s >> 255n === 1n;
    s &= (1n << 255n) - 1n;
  } else {
    const v = parseInt(h.slice(128), 16);
    if (![0, 1, 27, 28].includes(v)) return null;
    odd = v % 27 === 1;
  }
  if (r === 0n || r >= N || s === 0n || s > N / 2n) return null;
  return `0x${pad(r)}${pad(s)}${odd ? "1c" : "1b"}`;
}

/**
 * True when the key of `user` itself signed this typed data. Contract wallets are not asked (ERC-1271): they can say yes today and no when
 * the use is settled.
 */
export async function signedBy(user: Hex, typed: object, sig: string): Promise<boolean> {
  const s = normalSignature(sig);
  if (!s) return false;
  const digest = hashTypedData(typed as Parameters<typeof hashTypedData>[0]);
  return (await recoverAddress({ hash: digest, signature: s }).catch(() => "")).toLowerCase() === user.toLowerCase();
}
