import {createHmac,timingSafeEqual} from 'node:crypto';
import {TransactionBuilder,rpc} from '@stellar/stellar-sdk';
import {assertTestnet,server,status,simulationError} from './stellar.mjs';
import {normalizeOwnerIntent,operationFor,validateOwnerTransaction,hasOwnerSignature,hashOf,TESTNET} from './owner-intent.mjs';
const TTL_MS=240_000;
function signingKey(secret=process.env.CHALLENGE_SECRET){
 if(typeof secret!=='string'||secret.length<32)throw new Error('Missing server challenge secret');
 return createHmac('sha256',secret).update('AgentGuard owner authorization v1').digest();
}
function mac(data,key){return createHmac('sha256',key).update(data).digest();}
export function issueTicket(details,secret,now=Date.now()){
 const p={version:1,network:'stellar:testnet',...details,issuedAt:now,expiresAt:now+TTL_MS};
 const data=Buffer.from(JSON.stringify(p)).toString('base64url');
 return data+'.'+mac(data,signingKey(secret)).toString('base64url');
}
export function readTicket(token,secret,now=Date.now()){
 if(typeof token!=='string'||token.length>8192)throw new Error('Invalid owner intent ticket');
 const [data,sig,...extra]=token.split('.');
 if(!data||!sig||extra.length)throw new Error('Invalid owner intent ticket');
 const expected=mac(data,signingKey(secret)),actual=Buffer.from(sig,'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw new Error('Owner intent ticket signature invalid');
 const p=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
 if(p.version!==1||p.network!=='stellar:testnet'||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<now||p.issuedAt>now||p.expiresAt-p.issuedAt!==TTL_MS||!/^[a-f0-9]{64}$/.test(p.hash))throw new Error('Owner intent ticket expired or invalid; request a new review');
 return p;
}
export async function prepareOwner(owner,intent){
 const current=await status();
 if(current.mode!=='x402')throw new Error('Owner dashboard requires the Phase 2 smart account');
 if(owner!==current.policy.owner)throw new Error('Connected wallet is not the on-chain owner');
 const context={owner,contractId:current.contractId};
 const normalized=normalizeOwnerIntent(intent,context);
 const s=server();await assertTestnet(s);
 const account=await s.getAccount(owner);
 const tx=new TransactionBuilder(account,{fee:'10000',networkPassphrase:TESTNET}).addOperation(operationFor(normalized,context.contractId)).setTimeout(300).build();
 const sim=await s.simulateTransaction(tx);
 if(!rpc.Api.isSimulationSuccess(sim))throw simulationError(sim);
 if(rpc.Api.isSimulationRestore(sim))throw new Error('Account storage needs restoration; restore it on demand before retrying');
 const assembled=rpc.assembleTransaction(tx,sim).build();
 const xdr=assembled.toXdr();
 validateOwnerTransaction(xdr,normalized,context);
 const hash=hashOf(assembled);
 return {xdr,hash,owner,contractId:context.contractId,intent:normalized,fee:assembled.fee,ticket:issueTicket({...context,intent:normalized,hash}),expiresInSeconds:240};
}
export function verifySubmission({xdr,ticket},secret,now=Date.now()){
 const p=readTicket(ticket,secret,now);
 const tx=validateOwnerTransaction(xdr,p.intent,p,false);
 if(hashOf(tx)!==p.hash)throw new Error('Signed transaction does not match the reviewed transaction');
 if(!hasOwnerSignature(tx,p.owner))throw new Error('Missing valid on-chain owner signature');
 return {p,tx};
}
export function txResult(hash,result){
 if(result.status==='SUCCESS')return {hash,status:'confirmed'};
 if(result.status==='FAILED')return {hash,status:'failed',message:'Stellar recorded a failed transaction'};
 return {hash,status:'pending',message:'Transaction not yet confirmed. Check this hash before making another payment.'};
}
export async function checkOwnerTx(hash){
 if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw new Error('Invalid transaction hash');
 const s=server();await assertTestnet(s);
 return txResult(hash,await s.getTransaction(hash));
}
export async function submitOwner(input){
 const {p,tx}=verifySubmission(input);
 const current=await status();
 if(current.mode!=='x402'||current.policy.owner!==p.owner||current.contractId!==p.contractId)throw new Error('Owner or contract no longer matches this review');
 const s=server();await assertTestnet(s);
 // Exact same transaction hash/sequence may be looked up repeatedly; never create a second transaction.
 const prior=await s.getTransaction(p.hash);
 if(prior.status==='SUCCESS'||prior.status==='FAILED')return txResult(p.hash,prior);
 try{
  const sent=await s.sendTransaction(tx);
  if(sent.status==='ERROR')return {hash:p.hash,status:'failed',message:'Transaction rejected by Stellar; request a fresh review after checking its status.'};
  if(sent.status==='TRY_AGAIN_LATER')return {hash:p.hash,status:'pending',message:'RPC busy; check this exact hash before attempting another operation.'};
 }catch{
  return {hash:p.hash,status:'pending',message:'Submission outcome unknown. Check this exact hash before attempting another operation.'};
 }
 const deadline=Date.now()+30_000;
 while(Date.now()<deadline){
  try{const result=await s.getTransaction(p.hash);if(result.status==='SUCCESS'||result.status==='FAILED')return txResult(p.hash,result);}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 return {hash:p.hash,status:'pending',message:'Confirmation timed out. Check this exact transaction hash. Do not blindly sign a replacement.'};
}
