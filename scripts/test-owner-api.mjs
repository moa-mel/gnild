import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Keypair} from '@stellar/stellar-sdk';
import {status} from '../lib/stellar.mjs';
import {atomicToAmount,normalizeOwnerIntent,validateOwnerTransaction,hashOf} from '../lib/owner-intent.mjs';
import {ExactStellarScheme} from '@x402/stellar/exact/client';
import {accountSigner,requirements} from '../lib/x402.mjs';
import {config} from '../lib/stellar.mjs';
// Test-only wallet substitute. The owner secret stays in this separate local process.
// Run against a fresh disposable Testnet deployment, with the app already running.
const base=process.env.APP_URL||'http://127.0.0.1:3000';
const keys=JSON.parse(await readFile('.owner.local','utf8'));
const owner=Keypair.fromSecret(keys.owner),agent=Keypair.fromSecret(process.env.AGENT_SECRET);
const initial=await status();
assert.equal(initial.policy.owner,owner.publicKey());assert.equal(initial.policy.agent,agent.publicKey());
assert(!initial.policy.paused);assert(BigInt(initial.balance)>=10000000n);
async function post(path,body){const r=await fetch(new URL(path,base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(90_000)});return {status:r.status,data:await r.json()};}
async function prepare(intent){
 const r=await post('/api/owner/prepare',{owner:owner.publicKey(),intent});
 assert.equal(r.status,200,JSON.stringify(r.data));
 const normalized=normalizeOwnerIntent(intent,{owner:owner.publicKey(),contractId:initial.contractId});
 const tx=validateOwnerTransaction(r.data.xdr,normalized,{owner:owner.publicKey(),contractId:initial.contractId});
 assert.equal(hashOf(tx),r.data.hash);
 return {r,tx};
}
async function signAndSend(intent,negative=false){
 const {r,tx}=await prepare(intent);
 if(negative){
  const unsigned=await post('/api/owner/submit',{xdr:tx.toXdr(),ticket:r.data.ticket});assert.equal(unsigned.status,400);console.log('PASS: unsigned transaction rejected');
  const wrong=await post('/api/owner/prepare',{owner:Keypair.random().publicKey(),intent});assert.equal(wrong.status,400);console.log('PASS: nonowner prepare rejected');
 }
 tx.sign(owner);
 const input={xdr:tx.toXdr(),ticket:r.data.ticket};
 const response=await post('/api/owner/submit',input);
 assert.equal(response.status,200,JSON.stringify(response.data));
 assert.equal(response.data.status,'confirmed');
 console.log('PASS',intent.action,response.data.hash);
 if(negative){
  const replay=await post('/api/owner/submit',input);assert.equal(replay.data.hash,response.data.hash);assert.equal(replay.data.status,'confirmed');console.log('PASS: exact signed-envelope retry returns same transaction');
 }
 return response.data.hash;
}
await signAndSend({action:'withdraw',amount:'1'},true);
assert.equal(BigInt((await status()).balance),BigInt(initial.balance)-10000000n);
await signAndSend({action:'deposit',amount:'1'});
assert.equal((await status()).balance,initial.balance);
await signAndSend({action:'policy',perTx:'4',daily:'9',recipients:initial.policy.recipients});
assert.equal((await status()).policy.per_tx,'40000000');
await signAndSend({action:'policy',perTx:atomicToAmount(initial.policy.per_tx),daily:atomicToAmount(initial.policy.daily),recipients:initial.policy.recipients});
await signAndSend({action:'pause'});assert((await status()).policy.paused);
await signAndSend({action:'resume'});assert(!(await status()).policy.paused);
const replacement=Keypair.random().publicKey();
await signAndSend({action:'revoke',agent:replacement});
assert.equal((await status()).policy.agent,replacement);
// Old key test deliberately bypasses both the dashboard and runtime's key-match check.
await assert.rejects(()=>new ExactStellarScheme(accountSigner(initial.contractId,agent)).createPaymentPayload(2,requirements('search',config(),initial.policy.asset)),/Error\(Auth,\s*InvalidAction\)|Error\(Contract,/);
console.log('PASS: old delegated key rejected by signed Soroban simulation after rotation');
await signAndSend({action:'rotate',agent:initial.policy.agent});
const final=await status();
assert.equal(final.balance,initial.balance);assert.equal(final.usage.spent,initial.usage.spent);
assert.equal(final.policy.agent,initial.policy.agent);assert.equal(final.policy.daily,initial.policy.daily);
console.log('PASS: all owner operations verified; initial funds and policies restored');
