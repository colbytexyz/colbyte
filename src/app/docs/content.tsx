import Link from "next/link";
import { CodeBox } from "@/components/site/CodeBox";
import { CopyLine } from "@/components/site/CopyLine";
import { Table, type Part } from "@/components/site/DocsFrame";
import { BRAND, CHAIN } from "@/config/brand";
import { SOURCE_NOTE } from "@/config/facts";
import artifact from "@/lib/contracts/artifacts.json";
import { DEPLOYED, RULES, USDG, contractLive } from "@/config/contracts";
import { FREE, LIMITS, MODEL, PRICE, SETTLE } from "@/config/network";

const V1 = `${BRAND.url}/v1`;
export const PAGES: Record<string, { intro: string; parts: Part[] }> = {
  "": {
    intro: "COLBYTE is an address you can send prompts to, built so that several computers behind it run the same open model. These pages explain how to call it, what it costs and where its limits are.",
    parts: [
      { id: "today", title: "What works today", body: <><p>The gateway, the node app, the website and the contract are written and tested on our own computers: three nodes at once with a tiny model, and the contract on a local copy of {CHAIN.name} with the real USDG.</p><p>Not done yet: renting the three machines, any run on a graphics card, the deployment of the contract. So right now the status page is empty and paid keys are closed. <Link href="/evidence">Evidence</Link> lists what you can check.</p></> },
      { id: "pick", title: "Pick a way in", body: <ul><li><Link href="/chat">The chat</Link> for a quick look, without a wallet.</li><li><Link href="/docs/quickstart">First request</Link> if you write code or have an app that takes an API key.</li><li><Link href="/docs/node">The node app</Link> if you want to see what a machine does.</li></ul> },
      { id: "words", title: "Four words used here", body: <Table head={["Word", "Meaning"]} rows={[["Gateway", "Our server. It checks keys, picks machines and counts tokens."], ["Machine, or node", "A computer that runs the model and answers."], ["Budget", "The most a key may cost in its life. You sign it."], ["Settle", "Moving the used amount from your balance to our payee, on the chain."]]} /> },
    ],
  },
  quickstart: {
    intro: "From an empty wallet to the first answer. Only the last step repeats.",
    parts: [
      { id: "need", title: "What you need", body: <ul><li>A browser wallet that takes custom networks, for example MetaMask or Rabby. {CHAIN.name} is added when you connect.</li><li>A few USDG on {CHAIN.name}, and a little ETH there for gas.</li><li>A plain wallet with its own key. Contract wallets, such as a multisig, cannot sign a budget.</li></ul> },
      { id: "key", title: "Make the key", body: <ol><li>Open <Link href="/keys">API keys</Link> and connect.</li><li>Add USDG. That is one approval and one deposit.</li><li>Enter a budget and a last day, and sign. The page makes the key and shows it once.</li></ol> },
      { id: "call", title: "Send a request", body: <><p>Keep the key in a shell variable, not in the command itself, so that it does not stay in your shell history.</p><CodeBox title="Shell" code={`curl ${V1}/chat/completions \\\n  -H "Authorization: Bearer $COLBYTE_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${MODEL.id}",\n       "max_tokens":200,\n       "messages":[{"role":"user","content":"Name three rivers."}]}'`} /><p>The reply has the known OpenAI form. The header <code>x-colbyte-machine</code> says which machine wrote it.</p></> },
      { id: "left", title: "See what is left", body: <CodeBox title="Shell" code={`curl ${V1}/key -H "Authorization: Bearer $COLBYTE_KEY"\n# {"status":"active","budget_usdg":2,"used_usdg":0.000042,"valid_until":…}`} /> },
    ],
  },
  api: {
    intro: `The base address is ${V1}. Every call needs the header "Authorization: Bearer cb_…", except the list of models.`,
    parts: [
      { id: "routes", title: "Routes", body: <Table head={["Route", "What it does"]} rows={[[<code key="a">GET /v1/models</code>, "The one model on offer"], [<code key="b">POST /v1/chat/completions</code>, "Ask, with or without streaming"], [<code key="c">GET /v1/key</code>, "State, budget and use of the key that asks"], [<code key="d">DELETE /v1/key</code>, "Stops the key that asks. For the moment a key leaks"]]} /> },
      { id: "fields", title: "Fields of a chat request", body: <Table head={["Field", "Values"]} rows={[["model", MODEL.id], ["messages", `1 to ${LIMITS.messages}, roles system, user, assistant. Text only, none empty. At most one system message, at the start; then user and assistant take turns, and the last one comes from the user`], ["max_tokens", `1 to ${LIMITS.maxTokens}, ${LIMITS.defaultTokens} if you leave it out. max_completion_tokens works too`], ["stream", "true or false"], ["stream_options.include_usage", "true sends the token counts as a last piece"], ["temperature", "0 to 2. The nodes use 0.2 if you leave it out"], ["top_p, seed, stop", "as usual, up to four stop texts"], ["frequency_penalty, presence_penalty", "-2 to 2"]]} /> },
      { id: "no", title: "What is refused", body: <p>Function calls, JSON mode, images, sound, log probabilities and more than one answer per request. You get a 400 that names the field. Nothing is silently left out. If you send no system message, a short one is added: &ldquo;You are a helpful assistant.&rdquo;</p> },
      { id: "break", title: "When an answer breaks off", body: <><p>Before the first word the gateway tries other machines by itself. After it, a stream ends with an error piece and without <code>[DONE]</code>:</p><CodeBox title="Stream" code={`data: {"error":{"message":"The machine stopped in the middle of the answer. This request was not charged.","type":"server_error","code":"machine_lost"}}`} /><p>If you close the connection yourself, the prompt and the words written so far are charged. If no word was there yet, nothing is.</p></> },
    ],
  },
  errors: {
    intro: "Refusals come with a normal HTTP status and a code. None of them costs anything.",
    parts: [
      { id: "list", title: "Codes", body: <Table head={["Status and code", "What to do"]} rows={[
        ["400 invalid_parameter, unsupported_parameter", "Change the field that is named"],
        ["400 context_length_exceeded", `Shorten the prompt or lower max_tokens; both share ${MODEL.context} tokens`],
        ["400 invalid_messages", "Roles are out of order, or a message is empty. See the fields of a request"],
        ["400 request_rejected", "The model cannot read the request in this form"],
        ["401 invalid_api_key", "Unknown or stopped key"],
        ["402 budget_exceeded", "This request could pass the budget. Lower max_tokens or sign a higher budget"],
        ["402 balance_too_low", "Add USDG, or lower max_tokens"],
        ["402 exit_pending", "You asked for a withdrawal. Cancel it, or wait until it is done"],
        ["402 budget_ended", "Sign a new budget for the key"],
        ["402 settlement_refused", "The contract refused to settle earlier use of this wallet. Its keys are paused and it is tried again by itself"],
        ["409 key_incomplete", "The key was only saved in part. Sign its budget again on the key page"],
        ["404 model_not_found", `Use ${MODEL.id}`],
        ["429 too_many_requests", `More than ${LIMITS.perKey} requests at once with this key, more than ${LIMITS.perWallet} with this wallet, or too many from one address`],
        ["429 settling_behind", `${(LIMITS.maxOpen / 1e6).toFixed(2)} USDG of this wallet wait to be settled. That runs about once a minute`],
        ["402 unpaid_use", "Earlier use of this wallet was never paid and its budgets have ended. Sign a new budget for those keys, or use another wallet"],
        ["429 too_many_unpaid", `Too many requests of this wallet ended without a word to charge for: ${LIMITS.unpaidPerMinute} a minute, ${LIMITS.unpaidPerDay} a day`],
        ["429 queue_full", "Every place is taken. Wait some seconds"],
        ["503 no_machine", "No machine is online"],
        ["503 machine_lost", "Several machines were tried and none answered"],
        ["503 store_unavailable, not_configured, restarting", "Our side. Try again in a minute"],
      ]} /> },
      { id: "retry", title: "Trying again", body: <p>Repeat 429 and 503 after a short and growing pause. Do not repeat 400, 401 and 402: they will fail the same way.</p> },
      { id: "why402", title: "Why a cheap request can get a 402", body: <p>The gateway looks at the worst case first: every byte of the prompt as one token, and an answer as long as max_tokens. Only then does it ask a machine. A lower max_tokens is the simplest cure when a budget is nearly used up.</p> },
    ],
  },
  limits: {
    intro: "Three small machines are not much. These numbers are enforced by the gateway or the contract.",
    parts: [
      { id: "requests", title: "Requests", body: <Table head={["What", "Limit"]} rows={[["Prompt and answer together", `${MODEL.context} tokens`], ["One answer", `${LIMITS.maxTokens} tokens, ${LIMITS.totalMs / 60000} minutes`], ["Size of a request", `${LIMITS.bodyBytes / 1024} KB`], ["At once, per key", LIMITS.perKey], ["At once, over all keys of a wallet", LIMITS.perWallet], ["Ended without a word to charge for, per wallet", `${LIMITS.unpaidPerMinute} a minute, ${LIMITS.unpaidPerDay} a day`], ["Waiting for a place", `${LIMITS.queueWaitMs / 1000} seconds, ${LIMITS.queue} requests`], ["Machines tried", LIMITS.attempts]]} /> },
      { id: "free", title: "Free questions", body: <Table head={["What", "Limit"]} rows={[["Per visitor and day", FREE.perVisitor], ["Per small group of addresses", FREE.perBlock], ["For everybody together", FREE.perDay], ["Your text", `${FREE.maxChars} characters`], ["The answer", `${FREE.maxTokens} tokens`]]} /> },
      { id: "money", title: "Money", body: <Table head={["What", "Limit"]} rows={[["Balance of one wallet", `${RULES.walletCap} USDG`], ["Balance of all wallets together", `${RULES.totalCap.toLocaleString("en-US")} USDG`], ["Budget of a key", "0.01 to 100 USDG"], ["Life of a budget", `1 to ${RULES.maxBudgetDays} days`], ["Active keys per wallet", LIMITS.keysPerWallet], ["Keys per wallet in all, stopped ones included", LIMITS.keysEver], ["Used and not settled yet, per wallet", `${(LIMITS.maxOpen / 1e6).toFixed(2)} USDG`]]} /> },
    ],
  },
  budgets: {
    intro: "Your USDG lies in a contract. We can take from it only what a key used, only up to the total you signed for that key, and only to one named payee.",
    parts: [
      { id: "sign", title: "What you sign", body: <><p>The wallet shows these fields. Nothing else can be charged with that signature.</p><Table head={["Field", "Meaning"]} rows={[["user", "Your address"], ["keyHash", "SHA-256 of the key. The key itself is not in it"], ["maxTotal", "The most this key can cost over its whole life, in millionths of a USDG"], ["validUntil", "Last moment it can be charged"], ["epoch", "Goes up when you withdraw, which ends all old budgets"], ["operator, payee", "Who may charge, and who receives. If either changes, your signature stops working"]]} /><p>The signature has to come from the wallet&rsquo;s own key. A contract wallet, such as a multisig, can pay in and leave, but it cannot sign a budget: it could take its agreement back after the use.</p></> },
      { id: "count", title: "How use is charged", body: <><p>Input costs {(PRICE.input / 1e6).toFixed(2)} and output {(PRICE.output / 1e6).toFixed(2)} USDG per million tokens. The gateway adds up each key exactly and settles when {(SETTLE.threshold / 1e6).toFixed(2)} USDG are open, once a day for sums above {(SETTLE.dust / 1e6).toFixed(2)}, or before a budget or a balance ends. Each settlement names the new total of the key, so sending it twice charges nothing twice.</p><p>Gas for settling is ours. Sums below {(SETTLE.dust / 1e6).toFixed(2)} USDG may never be charged at all. At most {(LIMITS.maxOpen / 1e6).toFixed(2)} USDG of a wallet can be waiting; then its next requests wait too. Use that was not charged before its budget ended keeps counting toward this limit.</p><p>The machine reports the tokens. The gateway accepts no more than the text it passed on can hold, and an empty answer costs nothing. That also goes for an answer that one of your own <code>stop</code> texts ends before its first word. Such requests, and those you close before the first word, are counted: {LIMITS.unpaidPerMinute} a minute and {LIMITS.unpaidPerDay} a day per wallet.</p></> },
      { id: "raise", title: "Raising and lowering", body: <p>A budget can be raised with a new signature. It cannot be lowered, because the old signature stays valid until its end. To spend less, stop the key and make a new one with a smaller budget.</p> },
      { id: "stop", title: "Two ways to stop a key", body: <ul><li><strong>Stop</strong> on the website or <code>DELETE /v1/key</code>: free, and it works at once at the gateway. What was used before can still be charged. You rely on the gateway to obey.</li><li><strong>Cancel on chain</strong>: costs gas and needs nobody. From one hour later the contract refuses every charge for that key. The gateway notices within seconds and refuses the key as well.</li></ul> },
      { id: "leave", title: "Leaving", body: <p>Ask for a withdrawal, wait one hour, take everything. During that hour we can still settle what was really used, inside your budgets. Afterwards nothing can be charged, your balance is paid to the address you name, and old budgets are void. Neither the owner nor the operator can prevent it. USDG&rsquo;s issuer could: it can freeze addresses or pause the token.</p> },
    ],
  },
  contract: {
    intro: `ColbyteBalance on ${CHAIN.name}. ${contractLive ? "Deployed and open to check." : "Written and tested, not deployed yet."}`,
    parts: [
      { id: "where", title: "Address", body: contractLive ? <CopyLine value={DEPLOYED.balance} href={`${CHAIN.explorer}/address/${DEPLOYED.balance}`} /> : <p>None so far. Once deployed, it will stand here and on <Link href="/evidence">Evidence</Link>. Deposits start closed and stay so until the machines run and a full round with a team wallet has worked.</p> },
      { id: "roles", title: "Who can do what", body: <Table head={["Role", "Can", "Cannot"]} rows={[["You", "Deposit, cancel a key, leave with the rest", "Get back what was already settled"], ["Operator, a key on our server", "Settle up to a signed total", "Choose the receiver, pass a budget, stop a withdrawal"], ["Owner, a team wallet", "Open or close deposits, name operator and payee, remove the operator", "Move your balance, change limits, stop a withdrawal"], ["Anyone", "Send collected charges to the payee", "Send them elsewhere"]]} /> },
      { id: "fixed", title: "What can never change", body: <p>There is no upgrade, no proxy and no pause for withdrawals. {RULES.walletCap} USDG per wallet, {RULES.totalCap.toLocaleString("en-US")} USDG in all, one hour for leaving, one hour after a cancellation and {RULES.maxBudgetDays} days for a budget are constants in the code. The token is fixed too:</p> },
      { id: "usdg", title: "The token it holds", body: <CopyLine value={USDG} href={`${CHAIN.explorer}/address/${USDG}`} /> },
      { id: "tests", title: "How it was tested", body: <p>30 unit and fuzz tests, 2 invariants that try random orders of every action, and 2 tests on a copy of the chain with the real USDG. We also plant eight bugs on purpose, one after another, and the tests catch each one; the script is <code>contracts/test/mutations.sh</code>. That is testing by ourselves. It is not a review by somebody else, and there has been none.</p> },
    ],
  },
  node: {
    intro: "One file without dependencies, about 300 lines. It fetches the engine and the model, starts them, and answers what the gateway sends.",
    parts: [
      { id: "get", title: "The files", body: <><p><a href="/node/colbyte-node.mjs">colbyte-node.mjs</a> is the app. <a href="/node/start-node.sh">start-node.sh</a> starts it on a fresh Linux machine with an NVIDIA card, compares the app with a known sum first, and starts it again if it ends.</p><CodeBox title="On a machine of ours" code={`COLBYTE_NODE_TOKEN=… bash start-node.sh`} /></> },
      { id: "does", title: "What it does, in order", body: <ol><li>Downloads llama.cpp, release b13368, and the model file. Each must have the SHA-256 written in the app.</li><li>Starts the engine on a local port with a random password and with its log switched off.</li><li>Opens an encrypted connection to the gateway and shows its token and the sum of its model file.</li><li>Answers jobs, reports token counts, and gives up a job when the caller leaves.</li><li>Connects again by itself when the line breaks.</li></ol> },
      { id: "settings", title: "Settings", body: <Table head={["Name", "Meaning"]} rows={[["COLBYTE_NODE_TOKEN", "Required. Belongs to this machine only"], ["COLBYTE_GATEWAY", "wss address, if it is not ours"], ["COLBYTE_DATA", "Folder for engine and model"], ["COLBYTE_SLOTS", "Answers at once, 3 if not set. The gateway gives a machine no more than its own list says"], ["COLBYTE_MODEL=tiny", "A 145 MB model for tests"], ["COLBYTE_CPU=1", "Without a graphics card"]]} /> },
      { id: "tested", title: "Tested and not tested", body: <p>Tested: three nodes at once on one computer, on the processor, with the tiny model: answers, a node killed under load, a frozen node, coming back by itself. Not tested: any graphics card, the real model, a rented machine, days of running.</p> },
    ],
  },
  verify: {
    intro: "Do not take our word where you can look for yourself.",
    parts: [
      { id: "model", title: "The model file", body: <CodeBox title="Shell" code={`curl -L -o model.gguf \\\n  https://huggingface.co/${MODEL.repo}/resolve/${MODEL.revision}/${MODEL.file}\nshasum -a 256 model.gguf\n# ${MODEL.sha256}`} /> },
      { id: "app", title: "The node app", body: <><p>The sum that the start script expects must be the sum of the file on this site.</p><CodeBox title="Shell" code={`curl -s ${BRAND.url}/node/colbyte-node.mjs | shasum -a 256\ncurl -s ${BRAND.url}/node/start-node.sh | grep APP_SUM=`} /></> },
      { id: "contract", title: "The contract", body: <>{contractLive ? <CodeBox title="Shell, in the source folder" code={`npm run verify-deployment -- --balance ${DEPLOYED.balance} --tx ${DEPLOYED.tx}`} /> : <p>It is not deployed yet. What you can compare is the creation code: build it from the source and take the sum of the bytes.</p>}{contractLive ? null : <CodeBox title="Shell, in the source folder" code={`cd contracts && bash setup.sh && forge build && cd ..\nnode scripts/contracts-artifacts.mjs --check\n# the same without our script:\nnode -e 'const c=JSON.parse(require("fs").readFileSync("contracts/out/ColbyteBalance.sol/ColbyteBalance.json")).bytecode.object;console.log(require("crypto").createHash("sha256").update(Buffer.from(c.slice(2),"hex")).digest("hex"))'\n# ${artifact.ColbyteBalance.sha256}`} />}<p>{SOURCE_NOTE} Once it is deployed, a script compares the code on the chain with the source, byte by byte.</p></> },
      { id: "recording", title: "The recorded run", body: <><p><a href="/proof/e2e-run.json">The recording</a> of the three-node test names the SHA-256 of every source file it ran with. Compare them with the files, or run it again. It needs Foundry and downloads about 160 MB once.</p><CodeBox title="Shell, in the source folder" code={`shasum -a 256 gateway/app.ts\nCOLBYTE_E2E_DATA=/path/to/a/folder npm run test:e2e`} /></> },
      { id: "cannot", title: "What you cannot check", body: <p>Which program runs on our server and on a machine, whether somebody looks at the memory there, and whether the reported token counts are exact. Use small budgets and harmless prompts accordingly.</p> },
    ],
  },
};
