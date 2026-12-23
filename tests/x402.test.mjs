import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair,Networks} from '@stellar/stellar-sdk';
import {encodePaymentRequiredHeader,decodePaymentRequiredHeader} from '@x402/core/http';
import {quote,requirements,sameRequirements,accountSigner,policyReason,USDC_TESTNET_ADDRESS,NETWORK} from '../lib/x402.mjs';
const merchant=Keypair.random().publicKey();
const c={merchant};
test('native version 2 HTTP payment request uses exact Stellar testnet terms',()=>{
 const q=quote('search',c,USDC_TESTNET_ADDRESS,'http://127.0.0.1:3000');
 const decoded=decodePaymentRequiredHeader(encodePaymentRequiredHeader(q));
 assert.equal(decoded.x402Version,2);
 assert.equal(decoded.accepts[0].network,NETWORK);
 assert.equal(decoded.accepts[0].amount,'20000000');
 assert.equal(decoded.accepts[0].asset,USDC_TESTNET_ADDRESS);
 assert.equal(decoded.accepts[0].payTo,merchant);
 assert.equal(decoded.accepts[0].extra.areFeesSponsored,true);
});
test('acceptance cannot change asset, amount, recipient, chain, expiry or scheme',()=>{
 const r=requirements('search',c,USDC_TESTNET_ADDRESS);
 assert(sameRequirements(r,{...r}));
 for(const patch of [{asset:'Cother'},{amount:'10000000'},{payTo:Keypair.random().publicKey()},{network:'stellar:pubnet'},{maxTimeoutSeconds:1},{scheme:'other'},{extra:{areFeesSponsored:false}}])assert(!sameRequirements({...r,...patch},r));
 assert.throws(()=>requirements('unknown',c,USDC_TESTNET_ADDRESS));
});
test('custom authorizer rejects non-Testnet signing and wrong credential before signing',async()=>{
 const signer=accountSigner('Cinvalid',Keypair.random());
 await assert.rejects(()=>signer.authorizeEntry(null,null,100,Networks.PUBLIC),/Only Testnet/);
});

test('explains signed simulation rejection against the current policy',()=>{
 const state={policy:{paused:false,recipients:[merchant],per_tx:'50000000'},remaining:'30000000',balance:'50000000'};
 assert.equal(policyReason(state,requirements('extract',c,USDC_TESTNET_ADDRESS)),'Daily limit exceeded');
 assert.equal(policyReason(state,requirements('search',c,USDC_TESTNET_ADDRESS)),null);
 assert.equal(policyReason({...state,policy:{...state.policy,paused:true}},requirements('search',c,USDC_TESTNET_ADDRESS)),'Wallet paused');
});
