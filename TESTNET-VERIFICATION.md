# AgentGuard Phase 3 — verification, 23 December 2026

Disposable public Stellar Testnet deployment, using the real Circle Testnet USDC asset and the Phase 2 smart-account Wasm.

- Contract: [CC3MWSGAANFEBCRTRXEQ7QXD6GLEM6GLC4GBTQGRYX7GP4AQOHYMX27V](https://stellar.expert/explorer/testnet/contract/CC3MWSGAANFEBCRTRXEQ7QXD6GLEM6GLC4GBTQGRYX7GP4AQOHYMX27V)
- Owner public key: `GCM5FEZ3NVA6MCHELKYVWHXR3ZG6MD3LDZ2FLCZMQGOGEWCBEH3RO4KH`
- [Testnet USDC DEX acquisition](https://stellar.expert/explorer/testnet/tx/e3070d63f75e09ed7f2c8d9f59d1d6f6f4c9b055954b1b40d00ae1664dbfd925)
- [Account deployment](https://stellar.expert/explorer/testnet/tx/b8947c205cffe2696379149f94b8cc8c07530846e385dc6b8687cbc4c2a698f9)
- [Initial 12 USDC deposit](https://stellar.expert/explorer/testnet/tx/1ae471d8f22cac3519a6a99429e83ef4b5922efdf82b280c38fe77d6d67adff6)

## Live owner API operations

The browser-facing prepare and submit REST APIs were tested with a separate local owner signer (no owner private key sent over HTTP).

| Action | Confirmed transaction |
|---|---|
| Withdraw 1 USDC | [c06f52b9347a25b44f3580f7af4415ec50e911ea4b8e0bdfb82e39ddd23dfe45](https://stellar.expert/explorer/testnet/tx/c06f52b9347a25b44f3580f7af4415ec50e911ea4b8e0bdfb82e39ddd23dfe45) |
| Deposit 1 USDC | [bfad782bcfee737387d6debe9cd2eadddd3ab51ba995edc5027ce9f53b0fc5a1](https://stellar.expert/explorer/testnet/tx/bfad782bcfee737387d6debe9cd2eadddd3ab51ba995edc5027ce9f53b0fc5a1) |
| Set cap to 4 per transaction, 9 daily | [dcaedbd37abcc282297dff3ed977f2d535b2c2c4a14af8e8efe5525cc8552317](https://stellar.expert/explorer/testnet/tx/dcaedbd37abcc282297dff3ed977f2d535b2c2c4a14af8e8efe5525cc8552317) |
| Restore caps to 5 and 10 | [7afa9a93e93da6218e03bad81e81feb7d481d76fa8b22ee21c2ebc6e22617937](https://stellar.expert/explorer/testnet/tx/7afa9a93e93da6218e03bad81e81feb7d481d76fa8b22ee21c2ebc6e22617937) |
| Pause | [2bde74a11fac768cc9fad1be4bfea315f800b3c9e0f02d9b84d636ba567ff6d5](https://stellar.expert/explorer/testnet/tx/2bde74a11fac768cc9fad1be4bfea315f800b3c9e0f02d9b84d636ba567ff6d5) |
| Resume | [d1b8b77637622156b5f902af1da465148e2e1a5779ed8436c18f33f653d3fe0d](https://stellar.expert/explorer/testnet/tx/d1b8b77637622156b5f902af1da465148e2e1a5779ed8436c18f33f653d3fe0d) |
| Revoke old agent key | [8105d6542a15aaeca9b54e4b4d5f9e9ada536de43e3b716154243630a4909c4b](https://stellar.expert/explorer/testnet/tx/8105d6542a15aaeca9b54e4b4d5f9e9ada536de43e3b716154243630a4909c4b) |
| Reauthorize original local agent | [379c00db6ae24057a679d47c335e86d3f40128f6833449fd8cd531144dfac4d1](https://stellar.expert/explorer/testnet/tx/379c00db6ae24057a679d47c335e86d3f40128f6833449fd8cd531144dfac4d1) |

The unsigned envelope, nonowner preparation, and old key's direct x402 signed simulation after revocation all failed as expected. Submitting the exact previously signed withdrawal returned the same confirmed hash; it did not debit again. The original 12 USDC balance, 10 USDC daily cap, 5 USDC per-transaction cap, and agent identity were restored.

## Browser integration

A headless Chromium integration test emulated the Varial SDK message bridge with a separate disposable test signer:

- Incorrect owner blocked.
- Incorrect network (Mainnet) blocked.
- Declining wallet signature left the ledger unchanged.
- Browser reviewed, signed, submitted and confirmed a real Testnet pause.
- Browser reviewed, signed, submitted and confirmed a real Testnet resume.

The actual Varial browser extension popup was not installed/tested in this environment; the documented Mac test is still required. No real mainnet keys were used.

## Other verification

- 15 Node tests passed, including exact amount conversion, intent allowlist, ticket tampering and expiry, invalid signatures, changed transaction body/fee, and official public SEP-0005 mnemonic derivation vector.
- TypeScript typecheck and Next.js production build passed.
- Phase 2 contract source and compiled Wasm retained, with the previously verified 3 custom-account Rust tests and real x402 USDC settlements documented in [TESTNET-PHASE2.md](TESTNET-PHASE2.md).

The project is a local, unaudited Testnet demonstration. Explorer/RPC history depends on network retention.
