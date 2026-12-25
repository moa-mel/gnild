# Gnild — Spend-capped AI agent wallets on Stellar

Gnild lets an owner fund a Soroban smart account and delegate narrowly scoped spending to an autonomous agent. A cryptographic custom account policy enforces spending at the token transfer itself. The latest implementation (Phase 3) includes **native x402 v2 Exact payments** using the official `@x402/stellar` and `@x402/core` libraries, plus wallet-signed owner actions through the Varial browser extension.

**Stellar Testnet only. No cron jobs, no queue, no dedicated node or database.**

## Table of contents

- [Problem statement](#problem-statement)
- [Who is it for?](#who-is-it-for)
- [Why Gnild?](#why-agentguard)
- [Implementation phases](#implementation-phases)
- [Architecture and system design](#architecture-and-system-design)
- [Payment flowchart](#payment-flowchart)
- [What's included](#whats-included)
- [Quick start](#quick-start-maclinux)
- [Connect the owner wallet](#connect-the-owner-wallet-no-owner-cli-actions-after-setup)
- [Run the demo](#run-the-demo)
- [Manual acceptance testing](#manual-acceptance-testing)
- [Test Phase 1 separately](#test-phase-1-separately)
- [Build and test from source](#build-and-test-from-source)
- [Testnet evidence](#testnet-evidence)
- [Limitations](#limitations)

DEMO_ACCESS_TOKEN=94de43c1b34939a73fa8f401a8b3122c20eea9b32da604c3ff64730993497b01

## Problem statement

AI agents increasingly need to purchase API access, data and other digital services without waiting for a human to approve every request. Giving an agent an unrestricted wallet key creates a dangerous trade-off: a bug, prompt injection, compromised credential or repeated request could empty that wallet, pay an unintended recipient or exceed the owner's budget. An application-side spending check alone can be bypassed by a caller that uses the underlying signing key directly.

Gnild solves this by separating the owner from the agent and placing the payment funds in a Soroban smart account. The owner defines a fixed payment asset, approved recipients, maximum payment amount and daily spending budget. The agent signs scoped payment authorizations, but Stellar enforces the policy when the token transfer is authorized. The agent cannot use this delegation to withdraw the owner's funds or change its own permissions.

**Example:** a company gives a research agent 12 Testnet USDC, with a 10 USDC daily budget and a 5 USDC per-payment limit. The agent pays 2 USDC for search and 5 USDC for analysis. A subsequent 4 USDC extraction request is rejected because only 3 USDC of its daily allowance remains, even though the account still holds 5 USDC.

## Who is it for?

| Potential user | Use case | Benefit |
|---|---|---|
| AI application developers | Give autonomous research, coding or data agents a payment budget | Integrate machine payments with enforceable limits |
| Startups and engineering teams | Let automated workflows purchase approved services | Reduce unintended spending and review each transaction on-chain |
| Business owners and finance teams | Delegate a small service budget to an internal agent | Retain control of limits, recipients, deposits, withdrawals and revocation |
| API providers | Offer pay-per-request services through x402 | Return results only after confirmed settlement |
| Stellar and Web3 developers | Experiment with custom account authorization and sponsored fees | Learn how an on-chain policy can restrict machine-to-machine payments |

These are intended use cases, not existing production customers. The current application is a local single-owner Testnet prototype with one configured mock API provider.

## Why Gnild?

- **Autonomy with bounded spending:** the owner approves the policy once; individually permitted payments do not require a new owner signature.
- **On-chain enforcement:** the Phase 2/3 custom account validates actual token transfer authorizations, not just a dashboard check. An attempt outside the configured policy is rejected.
- **Least privilege:** the agent's key is separate from the owner's signing key. Its authorization is limited to a supported transfer context for the fixed asset and allowed recipients.
- **User control:** the owner can review and sign changes in Varial, pause delegated payments, replace or revoke the agent key, and withdraw the remaining account funds.
- **Verifiable payments:** confirmed payments have Stellar Testnet transaction hashes; balances and usage are read from the ledger.
- **Native HTTP payments:** the default workflow uses official x402 v2 Exact client and facilitator libraries, with sponsored network fees.
- **Request-driven:** no cron job, scheduled worker, dedicated Stellar node, queue or database is required. UTC day rollover is calculated from the ledger timestamp on access, including during authorization.

## Implementation phases

All three phases are represented in this repository. Phase 3 builds on Phase 2; they are not three independent web applications.

| Phase | Implemented functionality | Key source | Test entry point |
|---|---|---|---|
| 1 — Restricted vault | Owner-funded XLM vault, agent spending caps, allowlist, pause, on-chain receipts, custom signed HTTP 402 challenges | `contract/`, `lib/agent.mjs`, `app/api/paid/`, `scripts/setup.mjs` | `npm run setup:legacy`, then `npm run agent:legacy` |
| 2 — Native x402 smart account | Soroban custom account with Ed25519 delegated authorization, actual SEP-41 transfers, official x402 v2 Exact client and local facilitator, Testnet USDC or XLM | `smart-account/`, `lib/x402.mjs`, `app/api/x402/paid/`, `scripts/setup-x402.mjs` | `npm run setup`, then `npm run agent` and `npm run test:live-security` |
| 3 — Wallet-controlled delegation | Phase 2 payment path plus Varial owner wallet integration, transaction review, signed policy changes, pause/resume, deposits, withdrawals, rotation/revocation and owner API tests | `app/components/owner-panel.tsx`, `app/api/owner/`, `lib/owner-intent.mjs`, `lib/owner-server.mjs` | Same Phase 2 setup, browser owner walkthrough and `npm run test:owner-live` / `npm run test:owner-browser` |

Phase 1 uses a custom HTTP 402 protocol, not official x402 wire format. Phase 2 and Phase 3 share the same custom-account contract ABI and payment code. Phase 1 uses a different contract ABI. Use separate fresh clones and keys for legacy and current deployments.

## Architecture and system design

### Technology stack

| Layer | Technology and responsibility |
|---|---|
| User interface | Next.js 16, React 19, TypeScript; dashboard, token-gated playground and owner transaction review |
| Server | Next.js route handlers; ledger reads, payment requests, owner preparation/submission and status |
| Agent | Node.js runner; deterministic three-service plan by default, optional Gemini-selected ordering |
| Payment protocol | `@x402/core` and `@x402/stellar` v2; Exact scheme and local sponsored-fee facilitator |
| Wallet | `@stellar/varial-sdk`; owner explicitly signs reviewed Stellar transactions |
| Blockchain | Stellar Testnet, Soroban Rust contracts, Stellar Asset Contract (SAC), Stellar SDK and RPC |
| Persistence | On-chain policy, daily usage and token balances; browser-session activity and private local configuration |
| Testing | Node test runner, TypeScript, Cargo/Soroban tests, Playwright, live Stellar Testnet verification |

### Component diagram (Phase 2/3)

```mermaid
flowchart LR
    O["Owner"] --> UI["Next.js dashboard"]
    O --> W["Varial wallet"]
    UI -->|Connect and request signature| W
    W -->|Signed transaction XDR| UI
    UI -->|Prepare, submit, status| OA["Owner API"]
    UI -->|Read policy and balance| SA["State API"]
    UI -->|Token-gated Run request| R["Agent runner"]
    CLI["Agent CLI / optional Gemini plan"] --> R
    R -->|HTTP request and signed payment| P["Mock paid API"]
    P -->|Verify and settle| F["Local x402 facilitator"]
    OA --> RPC["Stellar Testnet RPC"]
    SA --> RPC
    R -->|Simulate signed authorization| RPC
    F -->|Submit sponsored payment| RPC
    subgraph Chain["Stellar Testnet"]
      C["Soroban custom account: policy, usage, delegated key"]
      T["Fixed Stellar Asset Contract: USDC or XLM"]
      M["Approved merchant"]
      T -->|Authorize contract payer| C
      T -->|Transfer on success| M
    end
    RPC --> C
    RPC --> T
    P -->|Confirmed settlement and sample data| R
    R -->|Result and transaction hash| UI
```

### Roles and trust boundaries

| Identity | Responsibility | What it cannot do through its assigned role |
|---|---|---|
| Owner | Funds/withdraws account and controls all policy changes; signs via Varial in Phase 3 | Owner wallet signature cannot be replaced by the agent or facilitator |
| Agent | Signs a specific delegated contract payment | Change policy, make arbitrary account calls, approve unlimited token spending or withdraw as owner |
| Merchant | Receives permitted payments for the mock services | Cannot modify delegated spending rules |
| Facilitator / fee sponsor | Verifies and settles x402 payments with disposable Testnet XLM for fees | Cannot independently authorize transfer of the smart account's funds |

The chain is the authoritative source for the account's balance and spending policy. The frontend and facilitator are not the source of truth for budget calculations. The fee sponsor is separate from the account holding the payment funds. Off-chain code validates HTTP/payment requirements and binds owner transaction review to an exact intent; the contract validates delegated authorization independently.

### Contract data and authorization

The custom account stores a policy containing the owner, fixed asset, agent public key, recipient allowlist, caps and pause flag. Its usage contains the UTC ledger day and amount spent. Remaining policy allowance is calculated as the nonnegative difference between the daily cap and that day's usage; available funds may be lower than that allowance. Amounts use integer atomic units (7 decimals). A payment must satisfy both the spending rules and the token balance.

`__check_auth` verifies the delegated Ed25519 signature, rejects paused accounts and accepts exactly one direct SEP-41 transfer context from this account for the configured asset. It rejects unsupported calls, unapproved or muxed recipients, nonpositive amounts and cap violations. Usage updates and the actual token transfer commit atomically or roll back together. Owner operations use separate owner authorization. No background reset process runs.

### API design

| Method and path | Function |
|---|---|
| `GET /api/state` | Reads current contract state and usage on Testnet |
| `POST /api/run` | Runs a selected mock-service workflow using the local demo bearer token |
| `GET /api/x402/paid?service=search` | Returns HTTP 402 payment requirements, then verifies/settles a signed payment and releases sample data |
| `POST /api/owner/prepare` | Validates the owner intent and prepares unsigned transaction XDR plus a review ticket |
| `POST /api/owner/submit` | Validates the exact signed transaction and ticket, then submits to Testnet |
| `GET /api/owner/status?hash=...` | Checks an owner transaction's confirmation |
| `GET /api/paid?service=search` | Legacy Phase 1 custom challenge/receipt flow |

## Payment flowchart

```mermaid
flowchart TD
    A["Agent requests paid service"] --> B["API responds HTTP 402 with PAYMENT-REQUIRED"]
    B --> C["Official x402 client validates terms and signs delegated authorization"]
    C --> D["Soroban signed simulation: check signature and allowed transfer scope"]
    D --> E{"Active account, approved recipient, valid amount and caps?"}
    E -->|No| F["Block request; no payment submitted or API result released"]
    E -->|Yes| G["Retry with PAYMENT-SIGNATURE"]
    G --> H["Facilitator verifies payment and configured payer"]
    H --> I{"Verification valid?"}
    I -->|No| J["Reject payment"]
    I -->|Yes| K["Submit sponsored Testnet transfer"]
    K --> L{"Settled successfully?"}
    L -->|No or unknown| M["Withhold service data; inspect transaction before retry"]
    L -->|Yes| N["Atomic transfer and usage update"]
    N --> O["Return PAYMENT-RESPONSE and mock API result"]
    O --> P["Agent confirms hash via RPC and reports result"]
```

### Legacy vault flow (Phase 1)

```mermaid
flowchart TD
    A["Agent requests mock API"] --> B["API issues HMAC-signed HTTP 402 challenge"]
    B --> C["Agent verifies quote and invokes vault pay"]
    C --> D{"Vault validates agent, recipient, caps and balance"}
    D -->|Reject| E["Blocked: no payment submitted"]
    D -->|Allow| F["Vault transfers XLM and records receipt"]
    F --> G["Agent retries API with original challenge proof"]
    G --> H{"API finds matching confirmed on-chain receipt?"}
    H -->|No| I["Withhold API data"]
    H -->|Yes| J["Release sample service result"]
```

### Owner transaction flow (Phase 3)

```mermaid
sequenceDiagram
    actor Owner
    participant UI as Dashboard
    participant API as Owner API
    participant Wallet as Varial
    participant Chain as Stellar Testnet
    Owner->>UI: Connect correct Testnet owner
    UI->>Wallet: Request access and verify network
    Owner->>UI: Select operation and enter intent
    UI->>API: Prepare transaction
    API->>Chain: Read state and simulate
    API-->>UI: Unsigned XDR, exact intent, review ticket
    UI->>UI: Independently validate transaction
    Owner->>UI: Review and sign
    UI->>Wallet: Request signed XDR
    alt Owner declines
        Wallet-->>UI: Declined
        UI-->>Owner: No transaction submitted
    else Owner approves
        Wallet-->>UI: Signed XDR
        UI->>API: Submit signed XDR and ticket
        API->>API: Verify signature, hash and review ticket
        API->>Chain: Submit and check status
        Chain-->>API: Confirmed, failed or pending
        API-->>UI: Transaction hash and result
        UI->>API: Request refreshed ledger state via state endpoint
        API->>Chain: Read current state
    end
```

## What's included

- `smart-account/`: Soroban custom account implementing `CustomAccountInterface::__check_auth`, Ed25519 signature verification, fixed asset, daily UTC cap, per-transfer cap, recipient allowlist, pause and owner-only administration. It allows only one exact SEP-41 transfer context and prohibits approvals and other methods.
- `lib/x402.mjs`: official x402 client scheme, a custom signer using Stellar SDK authorization entries, official facilitator scheme, and standard PAYMENT-REQUIRED / PAYMENT-SIGNATURE / PAYMENT-RESPONSE HTTP headers.
- `app/api/x402/paid/`: local mock paid service; only returns sample data after the facilitator confirms settlement.
- `app/`: dashboard with current on-chain balance, daily spending, policies and live transaction links. Owner controls support Varial transaction signing, review, deposits, withdrawals, caps, recipient allowlists, pause/resume, agent rotation and revocation.
- `scripts/setup-x402.mjs`: builds a fresh Testnet setup with independent owner, agent, merchant and fee-sponsor identities. Uses the prebuilt account Wasm when source build is not available.
- `scripts/security-check.mjs`: demonstrates that a direct x402 signing attempt bypassing the UI still cannot transfer to a blocked recipient.
- `contract/`, legacy endpoints and scripts: retained Phase 1 restricted vault and custom HTTP 402 example, not the default flow.

## Quick start (Mac/Linux)

Install Git and Node.js 22 or later (npm is bundled), and have internet access to Stellar Testnet RPC, Horizon and Friendbot. On macOS, verify `node -v` and `npm -v`. Rust and Stellar CLI are optional for the initial demo because the repository includes both compiled Wasm files. Use a **fresh clone**, not an existing Phase 1 deployment. Phase 3 creates a disposable SEP-0005 recovery phrase for the owner to import into Varial.

```bash
git clone https://github.com/moa-mel/gnild.git
cd gnild
npm ci
npm run setup
npm run owner -- status
npm run dev
```

If you already cloned and installed this repository, use your existing local project and `git pull` to get the updated README; do not repeat setup if you already have a valid, funded configuration.

Open http://127.0.0.1:3000. To connect as owner, follow the wallet setup below. For the agent playground, read `DEMO_ACCESS_TOKEN` from your locally created `.env.local`, and enter it in the dashboard. Never share this token or the local secret files.

Setup uses Friendbot to fund test XLM, creates real Circle Testnet USDC trustlines, and attempts a Testnet DEX strict-receive swap for exactly 12 USDC with a maximum of 100 *test* XLM. In the verified run this worked. If Testnet DEX liquidity is unavailable, setup still deploys the smart account; use the printed owner public address with the [Circle Testnet faucet](https://faucet.circle.com/) (Stellar Testnet), then fund the smart account:

```bash
npm run owner -- deposit 12
```

The owner and recipient trustlines must both exist. The official Testnet USDC issuer is `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` and the SAC is `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. For an alternative fully automatic test-asset flow, clone into another fresh folder, install dependencies and run `npm run setup -- --xlm` instead of the default setup. It uses genuine Testnet XLM on the same official x402 protocol, not USDC. It deposits 100 XLM with the same numerical caps (5 and 10 XLM).

### Generated local environment

Setup creates the following files automatically. Do not commit or share either file. The repository's `.gitignore` excludes them.

| File / setting | Purpose |
|---|---|
| `.env.local` | Private local app and agent configuration |
| `AGENTGUARD_CONTRACT_ID`, `STELLAR_RPC_URL`, `STELLAR_READ_ACCOUNT` | Smart account and Testnet ledger connection |
| `AGENTGUARD_MODE`, `ASSET_LABEL`, `MERCHANT_ADDRESS` | Payment flow, asset and allowed merchant for the resource server |
| `AGENT_SECRET`, `FACILITATOR_SECRET` | Disposable delegated signer and fee sponsor credentials (private) |
| `DEMO_ACCESS_TOKEN`, `CHALLENGE_SECRET` | Local API access and review/challenge authentication (private) |
| `APP_URL` | Local app base URL; default http://127.0.0.1:3000 |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional external AI planning configuration; not needed for testing |
| `.owner.local` | Private local owner recovery/signing material plus disposable setup identities. Keep it separate from the web server configuration. |

The setup refuses overwriting existing local keys. After any interrupted setup, reconcile transaction hashes and preserve the private owner key. Never delete or replace a funded account's only owner key.

## Connect the owner wallet (no owner CLI actions after setup)

1. Install the official [Varial browser extension](https://varialwallet.com/) (formerly Freighter) for Chrome or Firefox. Use a dedicated browser profile / disposable Testnet wallet, not your real-money wallet.
2. Open the local hidden file `.owner.local` privately (on Mac, Finder **Command+Shift+.** shows hidden files). The setup stores an `ownerMnemonic` 12-word recovery phrase and the corresponding owner secret with mode 0600. Import the **disposable Testnet phrase into the official wallet extension only**, using its Import wallet flow. Do not paste it in the dashboard, chat, a website, or a repository. Preserve a private backup of the file.
3. In Varial, select the first imported Stellar account and switch to **Stellar Testnet**. The public address must match the on-chain owner shown in AgentGuard's delegated account card and the setup terminal output.
4. In the dashboard, open **Owner wallet → Connect wallet**. Approve access in Varial. The UI checks matching address and Testnet passphrase.
5. Choose Deposit, Withdraw, Edit policies, Pause/Resume, Rotate agent or Revoke agent. Review the exact amount, destination/policy, fee and account. Click **Sign in Varial** and explicitly confirm in the official wallet.
6. Wait for on-chain confirmation. Only then does the dashboard mark it confirmed and refresh the policy and balance. If confirmation is uncertain, use **Check transaction** or the explorer link; do not blindly sign another operation.

Fresh setup derives the owner using BIP39/SLIP-0010 Stellar SEP-0005 m/44'/148'/0'. An existing Phase 2 deployment is ABI-compatible and can be used by transferring its private config locally **only if** the original owner can sign from the connected wallet. The old setup did not create a recovery phrase. The simplest migration for the hackathon is a fresh Phase 3 setup; do not overwrite your old owner backup.

### Owner transaction security

- The backend generates unsigned Soroban XDR from a strict operation allowlist using the current on-chain owner as the source.
- The review checks source, contract, exact method/arguments, one operation, transaction fee ceiling (2 test XLM) and expiry. The browser independently checks the transaction matches the requested intent.
- A four-minute, HMAC-authenticated review ticket binds the unsigned transaction hash, owner, contract and exact normalized intent. Only a valid owner-signed version of that transaction is submitted. Modified XDR, invalid signatures, nonowner wallets and expired tickets are rejected.
- The owner secret/recovery phrase is never requested or transmitted by the web app. Initial setup generates it offline locally for this demo; it is stored in the private recovery file until the user imports it into the extension.
- Pending submission exposes its hash and only checks status on demand. Exact signed-envelope retries are idempotent (same Stellar transaction hash). Pending status is retained in this browser session.
- Revocation uses the already deployed contract's `set_agent` operation: the browser generates a fresh public key without retaining its private key, and the owner signs rotation to that key. The previous agent key can no longer authorize spending. You can reauthorize the configured local demo agent from the dashboard. Changing to a different external agent requires its own signer; updating the local demo runner's secret is intentionally separate.
- The local runner's token still protects its API actions. Connecting the owner wallet does not expose the local runner token or owner key.

## Run the demo

With the server running and a new 12 USDC account:

| Service | Price | Expected outcome | Daily spent |
|---|---:|---|---:|
| Web search | 2 USDC | Settlement succeeds and API data is released | 2 |
| Document analysis | 5 USDC | Settlement succeeds and API data is released | 7 |
| Data extraction | 4 USDC | Signed simulation rejected by smart account | 7 |

The balance is now 5 USDC; the remaining policy allowance is 3 USDC. The third request is not submitted or charged. The auth host may mask the specific contract error as Auth/InvalidAction; the app explains it using a fresh ledger read after that signed simulation rejection.

In **Agent playground**, enter the value of `DEMO_ACCESS_TOKEN` from your private local `.env.local`. Click **Run** on Web search, wait for confirmation, then Document analysis, then Data extraction. Expand **API result** in the successful activity entries, and click the transaction links to verify settlement. Alternatively, in a second terminal (same project folder), run:

```bash
npm run agent
```

By default, the agent executes the three-service plan deterministically. Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in .env.local to enable LLM-selected order. The model chooses only among known services. The demo API returns mocked data, not actual external research or document processing. Payments and signed policy enforcement are real.

Choose the dashboard or CLI for the initial three-request scenario, not both consecutively. The dashboard only displays payment requests initiated in the current browser session; CLI activity can be checked using the terminal hashes and the dashboard's **Refresh ledger** button. The allowance is not reset each time you run the demo. It is computed from the current ledger UTC day. A repeat run on the same day uses the existing allowance.

## Manual acceptance testing

The following checks are designed for a judge or developer using a fresh disposable setup. Run one action at a time, wait for confirmation, and avoid running the CLI agent concurrently with the playground. All amounts below are Testnet tokens; the example assumes a 12 USDC initial deposit, a zero current-day spend and default policy. For the XLM fallback, the initial balance is 100 XLM instead of 12 USDC.

### Test A — initial ledger and HTTP challenge

1. Run `npm run owner -- status` and check the contract ID, owner, agent, allowed merchant, asset, caps, active status, current UTC day and balance. Amount strings returned by the CLI are atomic units: 120000000 = 12, 100000000 = 10, 50000000 = 5.
2. Open http://127.0.0.1:3000 and confirm **Vault balance** = 12 USDC, **Remaining today** = 10, **Spent today** = 0. The ledger link must point to a Testnet contract.
3. In another terminal request the service without paying:

```bash
curl -i 'http://127.0.0.1:3000/api/x402/paid?service=search'
```

Expected: HTTP 402 and a `PAYMENT-REQUIRED` header, with no sample API result and no transfer. Check the state endpoint if desired:

```bash
curl -s 'http://127.0.0.1:3000/api/state'
```

### Test B — native x402 payment and daily cap (Phases 2 and 3)

Run the three services in order using the playground or `npm run agent`, as described above.

| Step | Expected status | Vault balance (USDC) | Spent today | Remaining policy allowance |
|---|---|---:|---:|---:|
| Before payment | Active | 12 | 0 | 10 |
| Web search (2) | approved, real hash and sample result | 10 | 2 | 8 |
| Document analysis (5) | approved, real hash and sample result | 5 | 7 | 3 |
| Data extraction (4) | blocked: daily limit exceeded | 5 | 7 | 3 |

With the XLM fallback, balances are 100 → 98 → 93 → 93 XLM; the same numerical spending and allowance values apply. The rejected transaction must not charge funds or release API results. Click the confirmed transaction hashes; verify that each transfer goes from the contract to the allowed merchant and matches the quoted amount. The fee sponsor pays transaction fees for this x402 flow. A rejected simulation may display an authorization error or a more specific policy reason.

### Test C — owner wallet and administrative controls (Phase 3)

Connect the owner via Varial first using the earlier instructions. For each owner operation click **Review transaction**, verify the details, then **Sign in Varial** and confirm in the wallet. Run the following after Test B, before any additional approved payments, so 5 USDC remains and 3 USDC of the daily budget is unused.

| Check | Action | Expected result |
|---|---|---|
| Wrong wallet | Connect a different disposable Testnet wallet | Owner actions disabled |
| Wrong network | Switch the disposable wallet to Mainnet without signing anything; reconnect | Mainnet signing disabled; switch back to Testnet |
| Declined signature | Review a pause and decline signing | No transaction submitted, account remains active; cancel review |
| Withdraw | Withdraw 1 USDC to the owner | Balance 4; spent stays 7; confirmed hash |
| Deposit | Deposit the same 1 USDC back | Balance 5; spent stays 7 |
| Per-transaction cap | Edit policies: set per-payment cap to 1, daily cap to 10; keep merchant allowlisted; then run Web search (2) | Blocked by per-payment limit; 5 balance, 7 spent; restore caps 5 and 10 afterward |
| Pause | Pause account, then attempt Web search (2) | Status paused and request blocked; balance/usage unchanged |
| Resume | Resume without making an additional paid request | Active again, same caps and usage |
| Revocation | Click Revoke agent, review and sign | Old delegated key loses signing authority; playground is disabled for the configured runner |
| Reauthorization | Click Reauthorize local agent, review and sign | Local agent public key is restored; usage stays 7, not zero |

These operations require an XLM fee balance in the owner wallet, even when payment funds are USDC. Do not change the approved merchant unless deliberately testing the allowlist, and never sign a transaction for a real-money wallet. The owner may withdraw independently of the agent's limits. For the wrong-wallet/wrong-network checks, reconnect the correct Testnet owner before trying subsequent operations.

### Test D — bypass the UI: unauthorized recipient

On a funded, active account with the original agent, correct allowlist (owner not included), and at least 2 tokens of balance and daily allowance:

```bash
npm run test:live-security
```

The script uses the official x402 client directly, specifying the owner as an unapproved payment recipient. Expected:

```text
PASS: direct x402 signing with unauthorized recipient rejected by Soroban
PASS: vault balance and usage unchanged
```

This is stronger evidence than a disabled UI button. It shows a direct signing attempt cannot bypass the recipient rule. The automated owner test separately verifies rejection of an old agent key after revocation. Rust tests cover further forbidden contexts and invalid signatures.

### Test E — automated verification and independent repeats

Use a fresh separate deployment for live owner API/browser tests. They submit real Testnet operations. Do not run them against valuable accounts or while other payments are executing.

```bash
npm test
npm run typecheck
npm run build
```

Run the production build without a development server writing to the same build directory. The Node test suite currently contains 15 tests. For the UTC daily-budget reset, use the Rust smart-account test `cap_and_day_rollover`; it advances the test ledger clock across a UTC day boundary. A live account uses the actual Testnet ledger timestamp, so restarting Next.js, clearing browser history or rotating the agent does not reset the allowance.

If you repeat the paid scenario on another day, ensure adequate funds and the original caps. For a completely repeatable clean demo, use a separate fresh clone and setup rather than deleting a funded account's local keys.

## Test Phase 1 separately

The legacy implementation is still available for comparing the original vault and custom signed HTTP 402 flow against native x402. In a separate clone:

```bash
git clone https://github.com/moa-mel/gnild.git gnild-legacy
cd gnild-legacy
npm ci
npm run setup:legacy
npm run owner -- status
npm run dev
```

In a second terminal inside `gnild-legacy`:

```bash
npm run agent:legacy
```

Expected: a vault holding 100 Testnet XLM with a 5 XLM per-payment cap and 10 XLM daily cap. The first two service requests settle for 2 and 5 XLM; the 4 XLM request is blocked. Final balance = 93 XLM, daily spend = 7 XLM, remaining = 3 XLM. The paid API verifies matching on-chain receipts before returning mock data. The dashboard also works with this configuration, but the Varial owner controls are for Phase 2/3 custom accounts only. Use the documented owner CLI operations in Phase 1; do not run native x402 security tests on a legacy vault.

To test Phase 2 itself, follow Test A, Test B and Test D on the current account setup without connecting Varial. The underlying contract and payment protocol are identical in Phase 3. Test C adds the wallet-controlled management functionality.

## Optional owner CLI operations (advanced or headless fallback)

The signer is read from `.owner.local`, not from the web server's .env. The fee sponsor and agent cannot invoke these actions:

```bash
npm run owner -- status
npm run owner -- deposit 5
npm run owner -- withdraw 2
npm run owner -- pause
npm run owner -- resume
npm run owner -- policy 5 10 G...RECIPIENT
npm run owner -- agent G...NEW_AGENT_PUBLIC_KEY
```

Use actual Testnet addresses instead of placeholders. Rotating the key does not reset the daily allowance. For the demo runner after rotation, change AGENT_SECRET and STELLAR_READ_ACCOUNT in .env.local, fund the new read account with test XLM and restart Next.js.

## How native x402 works

1. Client fetches `/api/x402/paid?service=search`.
2. Server returns HTTP 402 with standard base64-encoded PAYMENT-REQUIRED containing x402Version 2, exact scheme, stellar:testnet network, real asset, price, payee and sponsored fees.
3. Official `x402Client` / `ExactStellarScheme` creates a SEP-41 transfer from the contract account. The custom authorizer signs the actual Soroban authorization payload with the delegated Ed25519 key, carrying raw BytesN<64> in the credentials.
4. Soroban evaluates `__check_auth` on signed simulation. The on-chain policy checks key, authorized call scope, asset, recipient, amount, daily cap and pause flag. The payment cannot be authorized outside these restrictions, even if the caller bypasses this app.
5. Client retries with PAYMENT-SIGNATURE. The local server calls the official Stellar facilitator scheme's verification and settlement using a separate Testnet fee signer. It verifies the payer is our configured smart account before settlement.
6. Payment success is returned in PAYMENT-RESPONSE and sample API data is released. The agent checks the transaction hash via Stellar RPC. State mutations and the token transfer are atomic; Soroban authorization nonces prevent reuse of a settled auth entry.

The client-side SDK spend controls are deliberately disabled in this test flow to prove enforcement by the smart account. The smart account controls only its own funds. It cannot constrain unrelated wallets. No manual policy approval is required for each permitted payment. The smart account uses ordinary Soroban custom authorization directly, **not** the separate Smart Account Kit package.

## Build and test from source

For contract source tests and builds, install Rust using rustup and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/stellar-cli) 30+.

```bash
brew install stellar-cli
rustup target add wasm32v1-none
npm test
npm run typecheck
npm run build
cd smart-account
cargo test
stellar contract build
cd ..
npm run test:live-security
```

The live security test requires a configured, funded, unpaused account with a merchant allowlist not including the owner, and enough remaining allowance for a 2-token payment. It attempts a direct unauthorized recipient with the official client; no payment is submitted.

Legacy contract tests can be run separately: `cd contract && cargo test`.

See [TESTNET-VERIFICATION.md](TESTNET-VERIFICATION.md) for actual Phase 3 owner transaction hashes, [TESTNET-PHASE2.md](TESTNET-PHASE2.md) for native x402 settlement evidence, and [TESTNET-PHASE1.md](TESTNET-PHASE1.md) for the earlier vault.

With the app running on a fresh, disposable, unpaused and funded Testnet account, run `npm run test:owner-live` to test the owner APIs with a separate local test signer. It executes real operations and restores the initial balance and policies if all steps succeed. If interrupted, inspect the ledger before continuing. For the browser integration test, install Chromium through Playwright (`npx playwright install chromium`) and run `npm run test:owner-browser`. It emulates the Varial extension message bridge in headless Chromium and signs real Testnet transactions with a separate local test process; it is not a test of the actual extension popup.

## Testnet evidence

Historical verification records include deployment hashes, payment settlements and test outcomes for all three phases:

| Phase | Evidence |
|---|---|
| 1 | [Legacy XLM vault deployment, receipts and tests](TESTNET-PHASE1.md) |
| 2 | [Native x402 USDC settlement, cap rejection and direct authorization test](TESTNET-PHASE2.md) |
| 3 | [Wallet-controlled owner API transactions, browser integration and regression tests](TESTNET-VERIFICATION.md) |

Phase 3 uses the verified Phase 2 custom-account Wasm and x402 code. The browser integration test uses a simulated extension message bridge, not the actual Varial extension popup; the manual wallet test is still necessary. Testnet resets and retention may make historical hashes unavailable, so a new local deployment is the most reliable way to reproduce the results.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Node version or dependency error | Confirm Node 22+ and run `npm ci` from the repository root. |
| Friendbot or RPC unavailable | Check internet access and Testnet availability. Preserve any generated local keys and reconcile deployment state before trying again in a separate folder. |
| USDC setup has zero vault balance | The DEX swap may not have succeeded. Fund the owner's public Testnet address via the Circle faucet (if available) before `npm run owner -- deposit 12`; or use the explicit XLM fallback in a new clone. |
| Existing configuration prevents setup | This is intentional. Reuse your valid deployment or use a new clone; never overwrite private recovery material. |
| Dashboard cannot read contract | Check `.env.local`, Testnet connectivity, contract ID and account funding; restart the dev server if configuration changed. Archived contract data may require restoration. |
| Playground Run disabled | Enter the local demo token, refresh the ledger and verify that the configured runner key is authorized. |
| Wallet not detected or not owner | Unlock Varial, import the disposable owner from this setup, select Stellar Testnet and reconnect. Verify the public address, not the recovery phrase. |
| Policy violation or unexpected repeat-test outcome | Read balance, caps, daily usage and recipient list. Earlier successful payments count toward the same UTC day. |
| XDR review expired | Cancel the stale review and prepare the operation again, provided no submission is pending. |
| Settlement pending or uncertain | Inspect the known hash with RPC/explorer before generating a replacement payment. For owner transactions, use Check transaction. |

## Limitations

- Testnet, local single-user demo; unaudited, not suitable for mainnet. No private keys are included in the download.
- Official x402 Stellar libraries implement both client and facilitator, but this project uses a locally managed facilitator, not the external Coinbase or OpenZeppelin hosted endpoint. Interoperability with those hosted services, Smart Account Kit and MPP is not claimed.
- Only one supported payment asset per deployed smart account. No arbitrary contract calls or general-purpose wallet execution permitted by delegated auth.
- Varial is the supported browser extension; the CLI remains a fallback. Browser session transaction history is not durable. Real transaction hashes and contract usage are on-chain.
- Local fee sponsor has disposable XLM; resource server restricted to this one smart account. Before public hosting, add robust user authentication, per-user fee restrictions, durable payment reconciliation, persistent audit logs, key isolation, and security review.
- Settlement that times out is not a failed payment by default. Inspect the known hash, and do not start a replacement payment blindly. The demo does not persist quote-to-response recovery across restarts.
- Contract data TTL is extended on authorized writes up to 100,000 ledgers or the network maximum. Archived entries must be restored on demand. No cron job is needed for daily spending resets. Owner wallet signing and confirmation are request-driven.

