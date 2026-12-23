# AgentGuard Phase 2 — live verification, 23 December 2026

Verified on the public Stellar Testnet with disposable keys and native x402 v2 Exact payment client/facilitator from `@x402/stellar@2.35.0` and `@x402/core@2.35.0`. The payment asset is Circle's actual Testnet USDC SAC, not a self-issued mock asset.

Smart account: `CB2V2OWGZ7L4AU3S5GJE3GWHM5JZWNE6M5X7SJ6OE6ZVZURR3IWD56KG`

[Contract explorer](https://stellar.expert/explorer/testnet/contract/CB2V2OWGZ7L4AU3S5GJE3GWHM5JZWNE6M5X7SJ6OE6ZVZURR3IWD56KG)

| Step | Result |
|---|---|
| Fund owner with 12 Testnet USDC via DEX | [e980d7e1e5f87a5262b884b537dfe647566490217c4322e4a3579783a7d23183](https://stellar.expert/explorer/testnet/tx/e980d7e1e5f87a5262b884b537dfe647566490217c4322e4a3579783a7d23183) |
| Upload account Wasm | [e2b6ebb07e638fa77d101ee4ef373ffd69aa7142410c2d4d88e9ed033d8f0b3b](https://stellar.expert/explorer/testnet/tx/e2b6ebb07e638fa77d101ee4ef373ffd69aa7142410c2d4d88e9ed033d8f0b3b) |
| Deploy contract account | [c971f07b4a2c06a951dd7196c894edd12251538d3c8a23c4947b4b8dd6c8db03](https://stellar.expert/explorer/testnet/tx/c971f07b4a2c06a951dd7196c894edd12251538d3c8a23c4947b4b8dd6c8db03) |
| Deposit 12 USDC | [61bda87f4736a0dad2424e2bf7f645ac4b8a0c4bf9b99dd994ba35411adb2985](https://stellar.expert/explorer/testnet/tx/61bda87f4736a0dad2424e2bf7f645ac4b8a0c4bf9b99dd994ba35411adb2985) |
| x402 web search 2 USDC | [0f63c1bdf481b9df737290455b3b7c8ffb94c2db1295b0f4975d7ce8bf690f89](https://stellar.expert/explorer/testnet/tx/0f63c1bdf481b9df737290455b3b7c8ffb94c2db1295b0f4975d7ce8bf690f89) |
| x402 document analysis 5 USDC | [3fb6510b89b92e89a99c69d8cbaa03fbc4a898220926aa46d3afe6f81bd649b5](https://stellar.expert/explorer/testnet/tx/3fb6510b89b92e89a99c69d8cbaa03fbc4a898220926aa46d3afe6f81bd649b5) |
| x402 data extraction 4 USDC | Rejected signed simulation, Auth/InvalidAction. Fresh ledger read confirms daily limit exceeded. No transfer submitted. |
| Direct unauthorized recipient | Rejected signed simulation through official x402 client, outside dashboard and resource API. No transfer submitted. |

Initial account balance 12 USDC, daily allowance 10 USDC, per-transfer limit 5 USDC. Final ledger read: balance 5 USDC, usage 7 USDC, remaining allowance 3 USDC. Balance and usage unchanged after both rejected requests.

## Tests

- 3 new Rust smart-account tests passed (cap, day rollover, signatures, unauthorized calls, pause, rotation, owner authorization and withdrawal).
- 9 Node tests passed (legacy quote tests plus native x402 protocol and policy tests).
- Next.js typecheck and production build passed.
- Stellar CLI compiled account Wasm (11,309 bytes, SHA-256 `f61d528e9339a7f7dfd6b00d78871fdba3dc874367d723ae5b74ee17e42a26aa`).
- Real local HTTP server + official x402 client + official local facilitator settled both payments, returned API sample data and confirmed their hashes through RPC.
- First oversized attempt was rejected by host with the generic authorization error. A subsequent run through the updated dashboard API returned structured "Daily limit exceeded — on-chain authorization rejected"; ledger balance and spent were unchanged.
- `npm run test:live-security` passed.

Testnet resets and finite explorer/RPC retention may affect availability of historical evidence. No mainnet funds, hosted external facilitator or real external API data were used.
