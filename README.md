# AgentGuard — Phase 3: wallet-controlled delegated agent spending

AgentGuard lets an owner fund a Soroban smart account and delegate narrowly scoped spending to an autonomous agent. A cryptographic custom account policy enforces spending at the token transfer itself. This version includes **native x402 v2 Exact payments** using the official `@x402/stellar` and `@x402/core` libraries, plus wallet-signed owner actions through the Varial browser extension.

**Stellar Testnet only. No cron jobs, no queue, no dedicated node or database.**

## What's included

- `smart-account/`: Soroban custom account implementing `CustomAccountInterface::__check_auth`, Ed25519 signature verification, fixed asset, daily UTC cap, per-transfer cap, recipient allowlist, pause and owner-only administration. It allows only one exact SEP-41 transfer context and prohibits approvals and other methods.
- `lib/x402.mjs`: official x402 client scheme, a custom signer using Stellar SDK authorization entries, official facilitator scheme, and standard PAYMENT-REQUIRED / PAYMENT-SIGNATURE / PAYMENT-RESPONSE HTTP headers.
- `app/api/x402/paid/`: local mock paid service; only returns sample data after the facilitator confirms settlement.
- `app/`: dashboard with current on-chain balance, daily spending, policies and live transaction links. Owner controls support Varial transaction signing, review, deposits, withdrawals, caps, recipient allowlists, pause/resume, agent rotation and revocation.
- `scripts/setup-x402.mjs`: builds a fresh Testnet setup with independent owner, agent, merchant and fee-sponsor identities. Uses the prebuilt account Wasm when source build is not available.
- `scripts/security-check.mjs`: demonstrates that a direct x402 signing attempt bypassing the UI still cannot transfer to a blocked recipient.
- `contract/`, legacy endpoints and scripts: retained Phase 1 restricted vault and custom HTTP 402 example, not the default flow.

## Quick start (Mac/Linux)

Install Node.js 22 or later. Extract the ZIP to a **new folder**, not over your Phase 1 installation; the Phase 2 account has a different contract ABI from Phase 1. Phase 3 also creates a new disposable SEP-0005 recovery phrase for the owner to import into Varial.

```bash
cd agentguard
npm ci
npm run setup
npm run dev
```

Open http://127.0.0.1:3000. To connect as owner, follow the wallet setup below. For the agent playground, read `DEMO_ACCESS_TOKEN` from your locally created `.env.local`, and enter it in the dashboard. Never share this token or the local secret files.

Setup uses Friendbot to fund test XLM, creates real Circle Testnet USDC trustlines, and attempts a Testnet DEX strict-receive swap for exactly 12 USDC with a maximum of 100 *test* XLM. In the verified run this worked. If Testnet DEX liquidity is unavailable, setup still deploys the smart account; use the printed owner public address with the [Circle Testnet faucet](https://faucet.circle.com/) (Stellar Testnet), then fund the smart account:

```bash
npm run owner -- deposit 12
```

The owner and recipient trustlines must both exist. The official Testnet USDC issuer is `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` and the SAC is `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. For an alternative fully automatic test-asset flow, run `npm run setup -- --xlm` in a fresh folder. It uses genuine Testnet XLM on the same official x402 protocol, not USDC.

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

Use the dashboard's Run buttons, or in another terminal:

```bash
npm run agent
```

By default, the agent executes the three-service plan deterministically. Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in .env.local to enable LLM-selected order. The model chooses only among known services. The demo API returns mocked data, not actual external research or document processing. Payments and signed policy enforcement are real.

The allowance is not reset each time you run the demo. It is computed from the current ledger UTC day. A repeat run on the same day uses the existing allowance.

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

Install Rust and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/stellar-cli) 30+.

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

## Limitations

- Testnet, local single-user demo; unaudited, not suitable for mainnet. No private keys are included in the download.
- Official x402 Stellar libraries implement both client and facilitator, but this project uses a locally managed facilitator, not the external Coinbase or OpenZeppelin hosted endpoint. Interoperability with those hosted services, Smart Account Kit and MPP is not claimed.
- Only one supported payment asset per deployed smart account. No arbitrary contract calls or general-purpose wallet execution permitted by delegated auth.
- Varial is the supported browser extension; the CLI remains a fallback. Browser session transaction history is not durable. Real transaction hashes and contract usage are on-chain.
- Local fee sponsor has disposable XLM; resource server restricted to this one smart account. Before public hosting, add robust user authentication, per-user fee restrictions, durable payment reconciliation, persistent audit logs, key isolation, and security review.
- Settlement that times out is not a failed payment by default. Inspect the known hash, and do not start a replacement payment blindly. The demo does not persist quote-to-response recovery across restarts.
- Contract data TTL is extended on authorized writes up to 100,000 ledgers or the network maximum. Archived entries must be restored on demand. No cron job is needed for daily spending resets. Owner wallet signing and confirmation are request-driven.
