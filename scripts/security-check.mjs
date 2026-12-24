import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {ExactStellarScheme} from '@x402/stellar/exact/client';
import {accountSigner,requirements} from '../lib/x402.mjs';
import {status,config} from '../lib/stellar.mjs';
const before=await status();
if(before.mode!=='x402')throw new Error('Native x402 setup required');
const key=Keypair.fromSecret(process.env.AGENT_SECRET);
const scheme=new ExactStellarScheme(accountSigner(before.contractId,key));
const r = {
    ...requirements('search', config(), before.policy.asset),
    amount: '5000000',
};
// Skip dashboard and resource server entirely; request unauthorized destination.
if(before.policy.recipients.includes(before.policy.owner))throw new Error('Owner is also allowlisted; choose a non-allowlisted recipient first');
if(BigInt(before.balance)<BigInt(r.amount))throw new Error('Fund the account before checking recipient enforcement');
await assert.rejects(()=>scheme.createPaymentPayload(2,{...r,payTo:before.policy.owner}),/Error\(Auth,\s*InvalidAction\)|Error\(Contract,/);
console.log('PASS: direct x402 signing with unauthorized recipient rejected by Soroban');
const after=await status();assert.equal(before.balance,after.balance);assert.equal(before.usage.spent,after.usage.spent);
console.log('PASS: vault balance and usage unchanged');
