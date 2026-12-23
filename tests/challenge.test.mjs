import test from 'node:test';
import assert from 'node:assert/strict';
import {issue,verify,receiptMatches,checkAccess} from '../lib/challenge.mjs';
import {simulationError,bytes,list} from '../lib/stellar.mjs';
import {Keypair,scValToNative} from '@stellar/stellar-sdk';
const KEY='a'.repeat(64), NOW=1700000000000;
const context={contractId:'contract',asset:'asset',recipient:'merchant',agent:'agent'};
test('signed quote binds service, recipient, asset and amount',()=>{
 const c=issue('search',context,KEY,NOW);
 assert.equal(verify(c.proof,'search',KEY,NOW).amount,'20000000');
 assert.throws(()=>verify(c.proof,'extract',KEY,NOW));
 assert.equal(verify(c.proof,'search',KEY,NOW).recipient,'merchant');
 assert.notEqual(issue('search',context,KEY,NOW).requestId,c.requestId);
});
test('rejects tampered and expired challenge',()=>{
 const c=issue('search',context,KEY,NOW);
 assert.throws(()=>verify(c.proof.slice(0,-10)+'bad','search',KEY,NOW));
 assert.throws(()=>verify(c.proof,'search',KEY,NOW+600001));
 assert.throws(()=>verify(c.proof,'search','b'.repeat(64),NOW));
});
test('receipt matches only exact recipient, agent, amount and time',()=>{
 const c=issue('search',context,KEY,NOW), r={agent:'agent',recipient:'merchant',amount:20000000n,paid_at:NOW/1000};
 assert(receiptMatches(c,r));
 for(const patch of [{amount:'20000001'},{recipient:'other'},{agent:'other'},{paid_at:0}])assert(!receiptMatches(c,{...r,...patch}));
 assert(!receiptMatches(c,null));
});
test('demo access requires explicit long secret',()=>{
 assert(checkAccess('Bearer '+KEY,KEY));
 assert(!checkAccess('Bearer nope',KEY));
 assert(!checkAccess('Bearer x','x'));
});
test('stellar values preserve types and policy error codes',()=>{
 assert.throws(()=>bytes('bad'));
 const key=Keypair.random().publicKey();
 assert.deepEqual(scValToNative(list([key])),[key]);
 assert.equal(simulationError({error:'HostError: Error(Contract, #6)'}).code,6);
});
