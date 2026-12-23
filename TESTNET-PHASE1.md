# Testnet verification (23 December 2026)

These results were observed from a real Stellar Testnet deployment of this source. All accounts and funds used were disposable Testnet identities; no mainnet funds were involved. Testnet may reset and RPC transaction retention is limited.

**Contract ID:** `CAYJRKM5W5OAX72WYVTQDI7BBW2NGWIDVUQHC4UIFE3LV3SW3CC775SS`

[View contract](https://stellar.expert/explorer/testnet/contract/CAYJRKM5W5OAX72WYVTQDI7BBW2NGWIDVUQHC4UIFE3LV3SW3CC775SS)

| Action | Transaction hash / result |
|---|---|
| Upload Wasm | [7c58e26ffec88b73b41dceb1b833094f15b1c47d80703833ddaebefb12081adc](https://stellar.expert/explorer/testnet/tx/7c58e26ffec88b73b41dceb1b833094f15b1c47d80703833ddaebefb12081adc) |
| Deploy vault | [f4bc75823c88d10a4fbb73ecda2a7bb61cb23596dc1869bf29b9f3d1c3b60d44](https://stellar.expert/explorer/testnet/tx/f4bc75823c88d10a4fbb73ecda2a7bb61cb23596dc1869bf29b9f3d1c3b60d44) |
| Deposit 100 XLM | [e212b57d75fcab04c31c93077adfe929f942b5ce22c2b8ca175c57fd77ffb1c0](https://stellar.expert/explorer/testnet/tx/e212b57d75fcab04c31c93077adfe929f942b5ce22c2b8ca175c57fd77ffb1c0) |
| Pay 2 XLM for web search | [f0a3dcccc7d0f0e58312c9fd6573e1ac62317dc131867f77981c83704754f0df](https://stellar.expert/explorer/testnet/tx/f0a3dcccc7d0f0e58312c9fd6573e1ac62317dc131867f77981c83704754f0df) |
| Pay 5 XLM for analysis | [165f88a424b6769effd3d006ba1cbaa429ce3505f24c52e8a3972ce8b66d77d7](https://stellar.expert/explorer/testnet/tx/165f88a424b6769effd3d006ba1cbaa429ce3505f24c52e8a3972ce8b66d77d7) |
| Attempt 4 XLM extraction | Contract simulation rejected with Daily limit exceeded; no transaction submitted. |

The agent received the mock paid-service data only after the API looked up the matching receipt in the configured contract. The final on-chain state showed:

- Vault balance: 93 XLM
- Spent this UTC day: 7 XLM
- Remaining: 3 XLM
- Daily cap: 10 XLM
- Per-payment cap: 5 XLM

Tooling used: Stellar CLI 30.1.0, Rust 1.100.1, Soroban SDK 30.1.0 (Cargo.lock), Stellar JS SDK 17.5.0, Node 24.24.0. The contract Wasm was built successfully (8,227 bytes). Five Rust contract tests, five Node tests, Next.js typecheck, production build, and the above live HTTP 402 end-to-end demo passed.

The demonstration uses a custom signed HTTP 402 quote, not official x402 wire-format interoperability. The sample service results are mocked; the Testnet payments and policy decisions are real.
