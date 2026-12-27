"use client";

import { useState } from "react";
import { encodeAbiParameters, getAddress } from "viem";
import { CHAIN, explorerAddress, explorerTx, isAddress } from "@/config/brand";
import { USDG } from "@/config/contracts";
import { Lines } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { useWallet } from "@/components/wallet/WalletProvider";
import artifact from "@/lib/contracts/artifacts.json";
import { explain, waitForReceipt } from "@/lib/client";
import { buildTxFees, formatEth, gasShortfall, maxGasCostWei, type TxFees } from "@/lib/txfees";

const FIELDS = [["owner", "Owner: a team wallet, never on a server"], ["operator", "Operator: the address of COLBYTE_OPERATOR_KEY"], ["payee", "Payee: receives the charges"]] as const;

export function DeployPanel() {
  const { address, onChain, switchNetwork, sendTransaction, walletRpc } = useWallet();
  const { open } = useWalletModal();
  const [v, setV] = useState<Record<string, string>>({});
  const [fees, setFees] = useState<TxFees | null>(null);
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ hash: string; contract: string; block: number } | null>(null);
  const vals = FIELDS.map(([k]) => (v[k] ?? "").toLowerCase());
  const same = vals[1] !== "" && (vals[1] === vals[0] || vals[1] === vals[2]);
  const good = vals.every((x) => isAddress(x) && !/^0x0{40}$/.test(x)) && !same;
  const args = good ? encodeAbiParameters(Array(4).fill({ type: "address" }), [USDG, ...vals.map((x) => getAddress(x))]) : "0x";
  const data = `${artifact.ColbyteBalance.bytecode}${args.slice(2)}`;
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setSay("");
    await f().catch((e) => setSay(explain(e)));
    setBusy(false);
  };
  const estimate = () =>
    run(async () => {
      if (Number(await walletRpc("eth_chainId", [])) !== CHAIN.id) throw new Error(`The wallet is not on ${CHAIN.name}.`);
      if ((await walletRpc("eth_getCode", [USDG, "latest"])) === "0x") throw new Error("USDG has no code here. This is not the right chain.");
      const f = buildTxFees((await walletRpc("eth_estimateGas", [{ from: address, data }])) as string, ((await walletRpc("eth_getBlockByNumber", ["latest", false])) as { baseFeePerGas: string }).baseFeePerGas);
      const short = gasShortfall((await walletRpc("eth_getBalance", [address, "latest"])) as string, f, CHAIN.name);
      if (short) throw new Error(short);
      setFees(f);
    });
  const deploy = () =>
    run(async () => {
      const hash = await sendTransaction({ data }, fees!);
      const r = await waitForReceipt(hash, (h) => walletRpc("eth_getTransactionReceipt", [h]));
      if (!r.ok || !r.contract) throw new Error(`The deployment failed: ${hash}`);
      setDone({ hash, contract: r.contract, block: r.block });
    });
  return (
    <div className="panel">
      <h2>Constructor values</h2>
      <Lines rows={[["Creation code, SHA-256", <CopyLine key="s" value={artifact.ColbyteBalance.sha256} />], ["USDG", <code key="u">{USDG}</code>]]} />
      {FIELDS.map(([k, label]) => <label key={k} className="field"><span>{label}</span><input value={v[k] ?? ""} placeholder="0x…" spellCheck={false} onChange={(e) => { setV({ ...v, [k]: e.target.value.trim() }); setFees(null); }} data-testid={`arg-${k}`} /></label>)}
      {same ? <p className="note bad">The operator key lies on a server, so it must be a wallet of its own.</p> : null}
      <p className="note">Deposits start closed. The owner can change operator and payee later, and nothing else.</p>
      <div className="row">
        {!address ? <button type="button" className="btn" onClick={open}>Connect a wallet</button> : !onChain ? <button type="button" className="btn" onClick={switchNetwork}>Switch to {CHAIN.name}</button> : (
          <>
            <button type="button" className="btn ghost" disabled={!good || busy} onClick={estimate} data-testid="estimate">Estimate gas</button>
            <button type="button" className="btn" disabled={!good || !fees || busy || Boolean(done)} onClick={deploy} data-testid="deploy">{busy ? "Working" : "Deploy with this wallet"}</button>
          </>
        )}
      </div>
      {fees ? <p className="note" data-testid="gas">{Number(fees.gas).toLocaleString("en-US")} gas at most, up to {formatEth(maxGasCostWei(fees))} ETH.</p> : null}
      {say ? <p className="note bad" role="alert" data-testid="deploy-say">{say}</p> : null}
      {done ? <><Lines rows={[["balance", <CopyLine key="c" value={done.contract} href={explorerAddress(done.contract)} />], ["tx", <CopyLine key="t" value={done.hash} href={explorerTx(done.hash)} />], ["block", done.block]]} /><p className="note" data-testid="deployed">Put these three into src/config/contracts.ts.</p></> : null}
      {good ? <details><summary className="note">Encoded constructor values</summary><code>{args}</code></details> : null}
    </div>
  );
}
