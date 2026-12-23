import test from 'node:test';
import assert from 'node:assert/strict';
import {Account,Asset,Keypair,Networks,TransactionBuilder,Operation} from '@stellar/stellar-sdk';
import {normalizeOwnerIntent,amountToAtomic,atomicToAmount,operationFor,validateOwnerTransaction,hashOf} from '../lib/owner-intent.mjs';
import {issueTicket,readTicket,verifySubmission} from '../lib/owner-server.mjs';
import {deriveOwnerKey,createOwnerKey} from '../lib/owner-key.mjs';
const owner=Keypair.random(),other=Keypair.random();
const context={owner:owner.publicKey(),contractId:Asset.native().contractId(Networks.TESTNET)};
const SECRET='a'.repeat(64),NOW=1700000000000;
function txFor(intent,key=owner,fee='100'){
 return new TransactionBuilder(new Account(key.publicKey(),'0'),{fee,networkPassphrase:Networks.TESTNET}).addOperation(operationFor(intent,context.contractId)).setTimeout(240).build();
}
function prepared(intent){const normalized=normalizeOwnerIntent(intent,context);const tx=txFor(normalized);return {normalized,tx,ticket:issueTicket({...context,intent:normalized,hash:hashOf(tx)},SECRET,NOW)};}
test('decimal amounts remain exact and bounded',()=>{
 assert.equal(amountToAtomic('0.0000001'),'1');
 assert.equal(amountToAtomic('12.1234567'),'121234567');
 assert.equal(atomicToAmount('121234567'),'12.1234567');
 for(const value of ['0','-1','1e10','1.12345678','NaN','99999999999999999999999999999999'])assert.throws(()=>amountToAtomic(value));
});
test('owner actions reject arbitrary methods and invalid caps and recipients',()=>{
 const ok={action:'policy',perTx:'5',daily:'10',recipients:[other.publicKey()]};
 assert.equal(normalizeOwnerIntent(ok,context).daily,'100000000');
 for(const patch of [{perTx:'11'},{recipients:[]},{recipients:[other.publicKey(),other.publicKey()]},{recipients:[context.contractId]},{recipients:['Ssecret']}])assert.throws(()=>normalizeOwnerIntent({...ok,...patch},context));
 assert.throws(()=>normalizeOwnerIntent({action:'arbitrary'},context));
 assert.throws(()=>normalizeOwnerIntent({action:'rotate',agent:owner.publicKey()},context));
});
test('ticket authenticates exact owner transaction, rejects replay as a different intent',()=>{
 const {tx,ticket}=prepared({action:'withdraw',amount:'1.25'});
 tx.sign(owner);
 assert.equal(verifySubmission({xdr:tx.toXdr(),ticket},SECRET,NOW).p.hash,hashOf(tx));
 assert.throws(()=>readTicket(ticket.slice(0,-8)+'x',SECRET,NOW));
 assert.throws(()=>readTicket(ticket,SECRET,NOW+240001));
 assert.throws(()=>readTicket(ticket,'b'.repeat(64),NOW));
 const wrong=prepared({action:'withdraw',amount:'2'}).tx;wrong.sign(owner);
 assert.throws(()=>verifySubmission({xdr:wrong.toXdr(),ticket},SECRET,NOW),/does not match/);
});
test('unsigned and nonowner signatures cannot submit',()=>{
 const {tx,ticket}=prepared({action:'pause'});
 assert.throws(()=>verifySubmission({xdr:tx.toXdr(),ticket},SECRET,NOW),/Missing valid/);
 tx.sign(other);
 assert.throws(()=>verifySubmission({xdr:tx.toXdr(),ticket},SECRET,NOW),/Missing valid/);
});
test('wallet review rejects transaction body, source, operation, and fee changes',()=>{
 const {tx,normalized}=prepared({action:'deposit',amount:'1'});
 assert.equal(hashOf(validateOwnerTransaction(tx.toXdr(),normalized,context)),hashOf(tx));
 const different=txFor({action:'deposit',amount:'20000000'});
 assert.throws(()=>validateOwnerTransaction(different.toXdr(),normalized,context));
 assert.throws(()=>validateOwnerTransaction(txFor(normalized,other).toXdr(),normalized,context));
 assert.throws(()=>validateOwnerTransaction(txFor(normalized,owner,'20000001').toXdr(),normalized,context));
 const payment=new TransactionBuilder(new Account(owner.publicKey(),'0'),{fee:'100',networkPassphrase:Networks.TESTNET}).addOperation(Operation.payment({destination:other.publicKey(),asset:Asset.native(),amount:'1'})).setTimeout(240).build();
 assert.throws(()=>validateOwnerTransaction(payment.toXdr(),normalized,context));
});
test('owner recovery phrase follows the public SEP-0005 vector and round trips',()=>{
 // Public specification example only, never used as a funded wallet.
 const kp=deriveOwnerKey('cable spray genius state float twenty onion head street palace net private method loan turn phrase state blanket interest dry amazing dress blast tube','p4ssphr4se');
 assert.equal(kp.publicKey(),'GDAHPZ2NSYIIHZXM56Y36SBVTV5QKFIZGYMMBHOU53ETUSWTP62B63EQ');
 const fresh=createOwnerKey();assert.equal(fresh.mnemonic.split(' ').length,12);assert.equal(deriveOwnerKey(fresh.mnemonic).publicKey(),fresh.key.publicKey());
});
