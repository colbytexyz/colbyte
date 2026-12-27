"use client";

import { useCallback, useEffect, useState } from "react";
import { encodeFunctionData, decodeFunctionResult, formatUnits, parseUnits, type Hex } from "viem";
import { CHAIN, explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import { DEPLOYED, RULES, USDG } from "@/config/contracts";
import { LIMITS } from "@/config/network";
import { CopyLine } from "@/components/site/CopyLine";
import { Lines } from "@/components/site/Bits";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { useWallet } from "@/components/wallet/WalletProvider";
import { BALANCE_ABI, ERC20_ABI, budgetTypedData, gatewayTypedData, type KeyBudget } from "@/lib/balance";
import { explain, rpcMany, waitForReceipt } from "@/lib/client";
import { useNetwork } from "./useNetwork";

type Chain = { balance: bigint; exitAt: number; epoch: number; open: boolean; held: bigint; allowance: bigint; operator: Hex; payee: Hex; now: number };
type KeyRow = { hash: Hex; budget: number; used: number; validUntil: number; createdAt: number; status: string };
type Pass = { user: string; issuedAt: number; signature: string };
const money = (micro: bigint | number) => `${Number(formatUnits(BigInt(micro), 6)).toLocaleString("en-US", { maximumFractionDigits: 6 })} USDG`;
const day = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
const WORDS: Record<string, string> = { active: "Working", stopped: "Stopped", withdrawn: "Paused by a withdrawal", ended: "Out of time", spent: "Budget used up" };

/** Balance, budgets and keys of one wallet. The secret of a key is made in this page and never sent anywhere by it. */
export function Keys() {
  const { address, onChain, switchNetwork, sendTransaction, signTyped } = useWallet();
  const { open } = useWalletModal();
  const n = useNetwork();
  const net = n && n !== "down" ? n : null;
  const bank = (net?.localTest ? net.contract : DEPLOYED.balance) ?? "";
  const [chain, setChain] = useState<Chain | null>(null);
  const [rows, setRows] = useState<KeyRow[] | null>(null);
  const [owed, setOwed] = useState(0);
  const [pass, setPass] = useState<Pass | null>(null);
  const [amount, setAmount] = useState("");
  const [budget, setBudget] = useState("2");
  const [days, setDays] = useState("30");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState("");
  const [say, setSay] = useState<{ text: string; hash?: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!address || !bank) return;
    const at = (to: string, data: string) => ({ method: "eth_call", params: [{ to, data }, "latest"] });
    const read = (functionName: "depositsOpen" | "operator" | "payee") => at(bank, encodeFunctionData({ abi: BALANCE_ABI, functionName }));
    const user = address as Hex;
    const r = (await rpcMany([
      at(bank, encodeFunctionData({ abi: BALANCE_ABI, functionName: "accountOf", args: [user] })), read("depositsOpen"), read("operator"), read("payee"),
      at(USDG, encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [user] })),
      at(USDG, encodeFunctionData({ abi: ERC20_ABI, functionName: "allowance", args: [user, bank as Hex] })),
      { method: "eth_getBlockByNumber", params: ["latest", false] },
    ])) as Hex[];
    const a = decodeFunctionResult({ abi: BALANCE_ABI, functionName: "accountOf", data: r[0] });
    setChain({
      balance: a.balance, exitAt: Number(a.exitAt), epoch: a.epoch, open: BigInt(r[1]) === 1n, operator: `0x${r[2].slice(26)}`, payee: `0x${r[3].slice(26)}`,
      held: BigInt(r[4]), allowance: BigInt(r[5]), now: Number((r[6] as unknown as { timestamp: string }).timestamp),
    });
  }, [address, bank]);
  const list = useCallback(async (p: Pass) => {
    const r = await fetch("/api/keys/list", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { keys?: KeyRow[]; account?: { openMicro: number }; error?: string } | null;
    if (!j?.keys) throw new Error(j?.error ?? "The gateway did not answer. Try again in a minute.");
    setRows(j.keys);
    setOwed(j.account?.openMicro ?? 0);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      setChain(null);
      setRows(null);
      setPass(null);
      setSecret("");
      load().catch((e) => setSay({ text: explain(e), bad: true }));
    }, 0);
    const i = setInterval(() => load().catch(() => undefined), 20_000);
    return () => {
      clearTimeout(t);
      clearInterval(i);
    };
  }, [load]);

  if (!bank)
    return (
      <div className="callout warn" data-testid="keys-off">
        <b>{n === null ? "Reading the gateway" : "Paid keys are not open yet"}</b>
        <p>The contract is written and tested but not deployed. Until its address stands on the evidence page, nobody can pay in, and any address that somebody sends you is not ours. The free chat needs none of this.</p>
      </div>
    );
  if (!address)
    return <div className="panel"><h2>Connect a wallet to begin</h2><p className="note">Looking costs nothing. The wallet needs {CHAIN.name}; it is added for you.</p><div className="row"><button type="button" className="btn" onClick={open} data-testid="keys-connect">Connect a wallet</button></div></div>;
  if (!onChain) return <div className="panel"><h2>The wallet is on another network</h2><div className="row"><button type="button" className="btn" onClick={switchNetwork}>Switch to {CHAIN.name}</button></div></div>;

  const act = async (name: string, f: () => Promise<{ text: string; hash?: string } | void>) => {
    setBusy(name);
    setSay(null);
    try {
      const done = await f();
      await load().catch(() => undefined);
      if (pass) await list(pass).catch(() => undefined);
      if (done) setSay(done);
    } catch (e) {
      setSay({ text: explain(e), bad: true });
    }
    setBusy("");
  };
  const tx = async (to: string, data: string) => {
    const hash = await sendTransaction({ to, data });
    if (!(await waitForReceipt(hash)).ok) throw new Error("The transaction failed. Nothing changed.");
    return hash;
  };
  const call = (functionName: "deposit" | "requestExit" | "cancelExit" | "exit" | "cancelKey", args: readonly unknown[] = []) => tx(bank, encodeFunctionData({ abi: BALANCE_ABI, functionName, args } as Parameters<typeof encodeFunctionData>[0]));

  const deposit = () =>
    act("deposit", async () => {
      if (!/^\d{1,4}(\.\d{1,6})?$/.test(amount) || !chain) throw new Error("Enter an amount, for example 5.");
      const units = parseUnits(amount, 6);
      if (units === 0n) throw new Error("Enter an amount above zero.");
      if (units > chain.held) throw new Error(`This wallet does not hold that much USDG on ${CHAIN.name}.`);
      if (chain.balance + units > BigInt(RULES.walletCap) * 1_000_000n) throw new Error(`One wallet can keep ${RULES.walletCap} USDG here at most.`);
      if (chain.allowance < units) await tx(USDG, encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [bank as Hex, units] }));
      const hash = await call("deposit", [units]);
      setAmount("");
      return { text: `${amount} USDG are in your balance.`, hash };
    });
  const sign = async (keyHash: Hex, maxTotal: number) => {
    if (!chain) throw new Error("Your balance could not be read. Reload the page.");
    const user = address.toLowerCase() as Hex;
    const b: KeyBudget = { user, keyHash, maxTotal, validUntil: chain.now + Number(days) * 86_400, epoch: chain.epoch, operator: chain.operator, payee: chain.payee };
    const signature = await signTyped(JSON.stringify(budgetTypedData(b, bank)));
    const r = await fetch("/api/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ budget: b, signature }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!j?.ok) throw new Error(j?.error ?? "The gateway did not answer. The key was not registered.");
  };
  const micro = () => {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(budget)) throw new Error("Enter a budget, for example 2.");
    const m = Math.round(Number(budget) * 1e6);
    if (m < LIMITS.minBudget || m > LIMITS.maxBudget) throw new Error("A budget can be 0.01 to 100 USDG.");
    return m;
  };
  const create = () =>
    act("create", async () => {
      const m = micro();
      const raw = crypto.getRandomValues(new Uint8Array(32));
      const s = `cb_${btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
      const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
      await sign(`0x${Array.from(sum, (x) => x.toString(16).padStart(2, "0")).join("")}`, m);
      setSecret(s);
      return { text: "The key works now. Copy it before you leave: it is not stored anywhere." };
    });
  const show = () =>
    act("list", async () => {
      const user = address.toLowerCase();
      const issuedAt = Math.floor(Date.now() / 1000);
      const p = { user, issuedAt, signature: await signTyped(JSON.stringify(gatewayTypedData("ReadKeys", { user, issuedAt }))) };
      await list(p);
      setPass(p);
    });
  const stop = (k: KeyRow) =>
    act(`stop${k.hash}`, async () => {
      const user = address.toLowerCase();
      const signature = await signTyped(JSON.stringify(gatewayTypedData("StopKey", { user, keyHash: k.hash })));
      const r = await fetch("/api/keys/stop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user, keyHash: k.hash, signature }) }).catch(() => null);
      if (!r?.ok) throw new Error(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "The gateway did not answer. Cancel the key in the contract instead.");
      return { text: "The key is stopped. The gateway refuses it from now on." };
    });

  const offered = Boolean(net?.depositsOffered && chain?.open);
  const wait = chain?.exitAt ? Math.max(0, chain.exitAt - chain.now) : 0;
  return (
    <div className="stack" style={{ justifyItems: "stretch", gap: 22 }} data-testid="keys">
      {say ? <p className={`callout ${say.bad ? "warn" : ""}`} role="status" data-testid="keys-say"><span>{say.text} {say.hash ? <a className="link" href={explorerTx(say.hash)} target="_blank" rel="noreferrer">{shortAddress(say.hash)}</a> : null}</span></p> : null}
      {secret ? (
        <div className="panel" data-testid="new-key"><h2>Your new key</h2><CopyLine value={secret} /><p className="note">Shown once. We only hold its SHA-256 sum, so nobody here can tell you the key again.</p></div>
      ) : null}
      <div className="half" style={{ gap: 22 }}>
        <section className="panel">
          <h2>1. Balance</h2>
          <Lines rows={[["In the contract", <span key="b" data-testid="balance">{chain ? money(chain.balance) : "Reading"}</span>], ["In this wallet", chain ? money(chain.held) : "Reading"], ...(rows ? [["Used, not charged yet", money(owed)] as [string, string]] : [])]} />
          {offered ? null : <p className="note" data-testid="deposits-closed">Deposits are closed at the moment. Taking money out always works.</p>}
          <label className="field"><span>Add USDG, {RULES.walletCap} at most per wallet</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder="5" data-testid="deposit-amount" /></label>
          <div className="row"><button type="button" className="btn" disabled={!offered || Boolean(busy) || Boolean(chain?.exitAt)} onClick={deposit} data-testid="deposit">{busy === "deposit" ? "Working" : "Add"}</button></div>
        </section>
        <section className="panel">
          <h2>2. New key</h2>
          <p className="note">A signature, no transaction. It must come from a plain wallet; contract wallets cannot sign a budget. You allow <a href={explorerAddress(chain?.operator ?? bank)} target="_blank" rel="noreferrer">{chain ? shortAddress(chain.operator) : "our operator"}</a> to charge this key up to the budget, for <a href={explorerAddress(chain?.payee ?? bank)} target="_blank" rel="noreferrer">{chain ? shortAddress(chain.payee) : "our payee"}</a>.</p>
          <label className="field"><span>Budget in USDG, for the whole life of the key</span><input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value.trim())} data-testid="key-budget" /></label>
          <label className="field"><span>Ends after</span><select value={days} onChange={(e) => setDays(e.target.value)}>{[7, 30, 60, 89].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
          <div className="row"><button type="button" className="btn" disabled={Boolean(busy) || !chain || chain.exitAt > 0} onClick={create} data-testid="create">{busy === "create" ? "Working" : "Sign and make the key"}</button></div>
        </section>
      </div>
      <section className="panel">
        <h2>3. Your keys</h2>
        {!rows ? <div className="row"><button type="button" className="btn ghost" disabled={Boolean(busy)} onClick={show} data-testid="show-keys">Sign to see them</button><span className="note">Free. It proves that the wallet is yours.</span></div> : rows.length === 0 ? <p className="note">No keys yet.</p> : (
          <div className="rowlist">
            {rows.map((k) => (
              <div key={k.hash} data-testid="key-row">
                <div><b>{WORDS[k.status] ?? k.status}</b><span className="note">Sum {shortAddress(k.hash, 10, 6)}, used {money(Math.ceil(k.used))} of {money(k.budget)}, until {day(k.validUntil)}</span></div>
                <div className="row">
                  {k.status === "stopped" ? null : <button type="button" className="btn ghost" disabled={Boolean(busy)} onClick={() => stop(k)} data-testid="stop">Stop</button>}
                  {k.status === "stopped" ? null : <button type="button" className="btn ghost" disabled={Boolean(busy)} onClick={() => act("raise", async () => { const m = micro(); if (m <= k.budget && k.status !== "withdrawn" && k.status !== "ended") throw new Error("Enter a budget above the present one in box 2, then press this again."); await sign(k.hash, Math.max(m, k.budget)); return { text: "The new budget is signed." }; })}>New budget</button>}
                  <button type="button" className="btn ghost" disabled={Boolean(busy)} onClick={() => act("cancel", async () => ({ hash: await call("cancelKey", [k.hash]), text: "Cancelled in the contract. One hour from now nothing more can be charged for it." }))} data-testid="cancel">Cancel on chain</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>4. Take the rest back</h2>
        <p className="note">Ask, wait one hour, take it. All keys pause when you ask, and every budget you signed ends. Nobody has to agree.</p>
        <div className="row">
          {chain && chain.exitAt === 0 ? <button type="button" className="btn" disabled={Boolean(busy) || chain.balance === 0n} onClick={() => act("ask", async () => ({ hash: await call("requestExit"), text: "The hour has started." }))} data-testid="exit-ask">Ask for a withdrawal</button> : null}
          {chain && chain.exitAt > 0 ? <><button type="button" className="btn" disabled={Boolean(busy) || wait > 0} onClick={() => act("take", async () => ({ hash: await call("exit", [address]), text: "The rest is back in your wallet." }))} data-testid="exit-take">{wait ? `Ready in ${Math.ceil(wait / 60)} minutes` : "Take it now"}</button><button type="button" className="btn ghost" disabled={Boolean(busy)} onClick={() => act("keep", async () => ({ hash: await call("cancelExit"), text: "The money stays, your keys work again." }))}>Leave it here</button></> : null}
        </div>
      </section>
    </div>
  );
}
