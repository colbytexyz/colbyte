# COLBYTE

COLBYTE is one address you can send prompts to, built so that several computers behind it run the same open model. A gateway checks the key and its spending limit, picks a machine that is free, and moves on to another one if the first stays silent. API keys are paid from a small USDG balance in a contract on Robinhood Chain; the chat on the site is free.

Many machines. One AI network.

## Read this before anything else

- **What runs today.** The gateway, the node app, the website and the contract, on our own computers: three nodes at once with a tiny test model on the processor, and the contract on a local copy of Robinhood Chain with the real USDG.
- **What does not run yet.** No machine is rented, so the public network is empty and the site says so. Nothing was tested on a graphics card, and the real model has not answered a request on one.
- **The contract is deployed, and deposits are closed.** `ColbyteBalance` is on Robinhood Chain and holds nothing. Deposits stay closed until the machines run and a full round with a team wallet has worked.
- **Who runs the machines.** The first three will be rented and run by the COLBYTE Team. Computers of other people, payouts to them, a check of the model that really runs and a provider score are planned and not built. The gateway is one server; if it stops, no key works.
- **Who can read a prompt.** The gateway and the machine that answers, while they work on it. Our programs write no prompt and no answer to a log or a database, but whoever controls a machine could look. Send no secrets.
- **What the operator key can do.** It sits on the gateway and can charge up to the total a user signed for a key, only to one named payee. It cannot stop a withdrawal.
- **What nothing here claims.** Answers can be wrong. Token counts come from our machines and are not proven. Nobody outside the team has reviewed the code. Nothing here needs $COLBYTE, and it has no promised value.
- **Independence.** COLBYTE is an independent project and is not connected to any other AI network.

## Layout

| Path | What it is |
|---|---|
| `gateway/` | The public server: API, keys, budgets, choice of machine, settlement, relay for chain reads. Starts the website behind itself. |
| `public/node/` | The node app (`colbyte-node.mjs`, one file without dependencies) and the start script for a Linux machine. |
| `contracts/` | `ColbyteBalance.sol` and its Foundry tests. |
| `src/app/` | Pages of the site (Next.js App Router). |
| `src/components/` | Interface pieces, the chat, the key page, the wallet dialog. |
| `src/config/` | Name and links (`brand.ts`), contract address (`contracts.ts`), model, prices and limits (`network.ts`), results of our runs (`facts.ts`). |
| `src/lib/` | Budget types, contract interface, fees, browser helpers. |
| `scripts/` | Machine tokens, check sums, deployment check, brand images. |
| `testing/` | The end-to-end run with real nodes and a copy of the chain. |

## Run the tests

Node.js 22.18 or newer.

```
npm install
npm run typecheck
npm run lint
npm test
npm run node:sums
```

`node:sums` compares the app with the sum in the start script. Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test --no-match-contract Fork
```

Two more tests use the real USDG on a copy of the chain. Start `node scripts/fork-relay.mjs 7762` from the main folder, then run `forge test --match-contract Fork --fork-url http://127.0.0.1:7762`.

The end-to-end run needs Foundry too. It starts a local copy of Robinhood Chain and three nodes, and downloads the engine and a 145 MB model once:

```
COLBYTE_E2E_DATA=/path/to/a/folder npm run test:e2e
```

### What was checked for this snapshot

27 December 2026, Node.js 25.8.2, macOS on an Apple processor:

- `npm run typecheck` and `npm run lint`: no findings. `npm test`: 107 pass, 0 fail; 63 of them repeat attacks on the gateway. `npm run build`: passes.
- `forge test`: 30 unit and fuzz tests, 2 invariant tests, and 2 fork tests with the real USDG pass. `bash contracts/test/mutations.sh` plants eight bugs one after another: six were found by the invariants, two by the unit tests.
- `npm run test:e2e`: 14 of 14 steps with three real nodes and the tiny model. One node was killed under load: 214 requests, all answered. In earlier runs one was cut in the middle of its answer; that is not repeated and not charged. Started again, the node ended its old engine first. A frozen node was passed over before the first word. A request over the budget got a 402. The signed budget was settled on the local copy of the chain, and the rest was withdrawn. The run is recorded in `public/proof/e2e-run.json`, with the machine, the time of each step and the sum of every source file.
- In Chrome, on the production build: deployment from a wallet, deposit, a signed key, a paid answer, stopping the key, withdrawal, the free chat, the status page, and 26 pages at 8 widths in both colour themes. The browser scripts are not part of this repository.

The folder that goes into the container image was started outside the project and answered; the image itself was not built.

Not run: any graphics card, the real model, a rented machine, the container image, a real store, real wallet extensions, a deposit, settlement or withdrawal on the real chain, many users at once.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7760. With nothing configured every page opens, the status page is empty, and next to the question box, which stays off, it says "Free questions are not open yet."

To try it with a node on the same computer, start the gateway in test mode. It then listens on this computer only and keeps everything in memory:

```
node scripts/new-node-token.mjs machine-a
COLBYTE_LOCAL_TEST=1 COLBYTE_NODES=<line from above> npm start
COLBYTE_MODEL=tiny COLBYTE_CPU=1 COLBYTE_GATEWAY=ws://127.0.0.1:7760/node COLBYTE_NODE_TOKEN=<token from above> node public/node/colbyte-node.mjs
```

## Contracts

| Contract | Address | Explorer |
|---|---|---|
| `ColbyteBalance` | `0x9cadec1e7762732730880770393dd6b2b57bd1d7` | [Blockscout](https://robinhoodchain.blockscout.com/address/0x9cadec1e7762732730880770393dd6b2b57bd1d7) |

A user deposits USDG, at most 25 per wallet and 1,000 in all. For every API key the user signs a total, an end date, the operator and the payee. The signature must come from the wallet's own key: a contract wallet, such as a multisig, can deposit and leave but cannot sign a budget. Settling names the new total of a key, so repeating it charges nothing twice, and it can never pass the signed total. A user can cancel a key in the contract, after which it can be charged for one more hour, and can leave with the rest after a waiting time of one hour. The owner opens and closes deposits and names operator and payee; a budget signed for the old pair stops working then. There is no upgrade, no fee and no way for the owner to move a balance or stop a withdrawal. The issuer of USDG can freeze addresses and pause the token.

## Verify a deployment

```
npm run verify-deployment -- --balance 0x9cadec1e7762732730880770393dd6b2b57bd1d7 --tx 0x1cb44693db166bf4a8620a9223ba47a1509af1a94267d70b9121326e1c174d63
```

It compares the creation transaction and the code on Robinhood Chain with the build in this repository and prints PASS or FAIL for each point.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- **Model:** Ministral 3 8B Instruct 2512 by Mistral AI, Apache-2.0, file Q5_K_M. Every machine must load the file with the SHA-256 written in `src/config/network.ts`. The engine is llama.cpp, release b13368, also pinned by sum.
- **Machines** report their own token counts, speed and file sum. The gateway holds the counts against the text it passed on and tests every machine once a minute. It cannot prove what a machine runs.
- **Robinhood Chain RPC:** balances and settlements. Browsers read through this site's own relay, which serves a short list of calls.
- **Limits:** 8,192 tokens for prompt and answer together, 2,048 per answer, 4 requests at once per key, 5 free questions per visitor and 300 for everybody a day, and at most 0.20 USDG per wallet used but not settled yet. All in `src/config/network.ts`.
- **Price:** 0.10 USDG per million input tokens and 0.15 per million output tokens. It does not cover the rent at the use we expect. If a user closes the connection early, the prompt and the words written so far are charged. A refused request, an answer our side breaks off, or an answer without any text costs nothing; a wallet can cause 200 of those a day.

## Token

$COLBYTE is the COLBYTE token on Robinhood Chain. Its only contract address is `0x5e15f2223359e0cb919df54a428ad5a2c161cf7d`, and it is also on https://colbyte.xyz/token. It has no promised value. Paying with it, a provider deposit and a vote on the model are a Concept, not built.

## Deploy your own

1. Build the `Dockerfile`, port 7760. One container runs gateway and site. Run one container only; a second one waits until the first is gone. Give it 30 seconds to stop (`docker stop -t 30`), so running answers can end.
2. Set the variables you need. A missing one closes its part and nothing else.

| Variable | What it is for | Format |
|---|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Store for keys, use and free questions (Redis REST). Without it nothing is answered. | URL, token |
| `COLBYTE_NODES` | The machines that may connect. `node scripts/new-node-token.mjs <name>` prints the entry and the token. A third part sets how many answers a machine may write at once, 1 to 16; without it 3. | `name:sha256,name:sha256:2` |
| `COLBYTE_OPERATOR_KEY` | Wallet that settles. A wallet of its own with a little ETH for gas. | `0x` + 64 hex |
| `ROBINHOOD_RPC_URL` | Your own RPC endpoint. Optional. | URL |
| `TRUST_PROXY_HEADERS`, `CLIENT_IP_HEADER` | Behind a proxy that sets the visitor's address. Required there: without it all visitors count as one. `cf-connecting-ip` counts only when the request really came through Cloudflare; let the firewall accept ports 80 and 443 from its ranges only. | `1`, header name |
| `STORE_KEY_PREFIX` | Shares one store between sites. Optional. | text |

3. On each machine: `COLBYTE_NODE_TOKEN=… COLBYTE_GATEWAY=wss://your.domain/node COLBYTE_SITE=https://your.domain bash start-node.sh`. It needs Linux, an NVIDIA card with 12 GB, and 30 GB of disk. No open port.
4. Deploy the contract with Foundry, from `contracts/` after `bash setup.sh`: `forge create src/ColbyteBalance.sol:ColbyteBalance --rpc-url <RPC URL> --interactive --broadcast --constructor-args <USDG> <owner> <operator> <payee>`. It asks for the key without showing it. The operator must be a wallet of its own. Put address, block and transaction into `src/config/contracts.ts` and run `npm run verify-deployment`.
5. Look at `/api/health`. It lists which parts are configured, never a secret.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`, and `bash setup.sh && forge test --no-match-contract Fork` in `contracts/` before opening a pull request. After a change of the node app run `node scripts/node-sums.mjs`. For a bug, open an issue with the expected and actual behavior. Keep private keys, API keys and prompts out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contract, the gateway, the node app and the site are in scope; llama.cpp, the model, wallets, RPC providers and explorers are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Shipped third-party files: the fonts Geist, Geist Mono, Geist Pixel and Instrument Sans (SIL Open Font License 1.1) and wallet logos, which belong to their projects and only identify the wallet. The engine and the model are downloaded from their publishers and keep their own licenses. npm dependencies keep theirs. COLBYTE is not affiliated with Robinhood Markets, Inc., Mistral AI, OpenAI or NVIDIA. The COLBYTE name, logo and artwork belong to the project and are not licensed for reuse as a brand.
