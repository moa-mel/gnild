import { createHash } from 'node:crypto';
import { Keypair, Networks, authorizeEntry, nativeToScVal, Address } from '@stellar/stellar-sdk';
import { x402Client } from '@x402/core/client';
import { encodePaymentRequiredHeader, decodePaymentRequiredHeader, encodePaymentSignatureHeader, decodePaymentSignatureHeader, encodePaymentResponseHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { ExactStellarScheme as ClientScheme } from '@x402/stellar/exact/client';
import { ExactStellarScheme as FacilitatorScheme } from '@x402/stellar/exact/facilitator';
import { createEd25519Signer,getAddressCredentials,USDC_TESTNET_ADDRESS } from '@x402/stellar';
import { SERVICES } from './challenge.mjs';
import { config,status,server,assertTestnet,simulationError } from './stellar.mjs';

export const NETWORK='stellar:testnet';
const RPC_CONFIG={rpcUrl:process.env.STELLAR_RPC_URL||'https://soroban-testnet.stellar.org',horizonUrl:'https://horizon-testnet.stellar.org'};
export function requirements(service,c,asset){
 if(!Object.hasOwn(SERVICES,service))throw new Error('Unknown service');
 return {scheme:'exact',network:NETWORK,asset,amount:SERVICES[service].amount,payTo:c.merchant,maxTimeoutSeconds:180,extra:{areFeesSponsored:true}};
}
export function sameRequirements(a,b){
 return !!a && ['scheme','network','asset','amount','payTo','maxTimeoutSeconds'].every(k=>a[k]===b[k]) && a.extra?.areFeesSponsored===true;
}
export function policyReason(state,req){
 const p=state.policy,amount=BigInt(req.amount);
 if(p.paused)return 'Wallet paused';
 if(!p.recipients.includes(req.payTo))return 'Recipient not allowed';
 if(amount<=0n)return 'Invalid amount';
 if(amount>BigInt(p.per_tx))return 'Per-transaction limit exceeded';
 if(amount>BigInt(state.remaining))return 'Daily limit exceeded';
 if(amount>BigInt(state.balance))return 'Insufficient vault funds';
 return null;
}
// A SAC balance error can occur in the SDK's initial simulation, before
// delegated authorization is evaluated. Do not claim a cap rejection in that case.
export function simulationBlockReason(error,state,req){
 const message=error?.message||String(error);
 const err=simulationError({error:message});
 if(err.code===10){
  if(BigInt(state.balance)>=BigInt(req.amount))return null;
  const reason=policyReason(state,req);
  return 'Insufficient smart account balance'+(reason&&reason!=='Insufficient vault funds'?'; '+reason+' (current policy)':'');
 }
 if(/Error\(Auth,\s*InvalidAction\)/i.test(message)){
  const reason=policyReason(state,req);
  return (reason?reason+' — ':'')+'on-chain authorization rejected';
 }
 return null;
}
export function accountSigner(id,key){
 return {
  address:id,
  // This function is intentionally never invoked: the custom authorizer creates
  // the raw BytesN<64> signature expected by GuardAccount.__check_auth.
  signAuthEntry:async()=>{throw new Error('Contract account requires custom authorizeEntry');},
  authorizeEntry:async(entry,_sdkSigner,expiry,passphrase)=>{
   if(passphrase!==Networks.TESTNET)throw new Error('Only Testnet authorization is allowed');
   const credentials=getAddressCredentials(entry.credentials);
   if(!credentials || Address.fromScAddress(credentials.address).toString()!==id)throw new Error('Wrong contract account');
   return authorizeEntry(entry,async(_preimage,payload)=>({signatureScVal:nativeToScVal(key.sign(payload),{type:'bytes'})}),expiry,passphrase,id);
  }
 };
}
export function quote(service,c,asset,base){
 return {x402Version:2,resource:{url:new URL('/api/x402/paid?service='+encodeURIComponent(service),base).href,description:SERVICES[service].name,mimeType:'application/json'},accepts:[requirements(service,c,asset)]};
}
export function paymentChallenge(q,error){
 const body=error?{...q,error}:q;
 return Response.json({error:error||'Payment required'},{status:402,headers:{'PAYMENT-REQUIRED':encodePaymentRequiredHeader(body),'Cache-Control':'no-store'}});
}
let settling=false;
export async function servePaid(request,service){
 if(process.env.AGENTGUARD_MODE!=='x402')return Response.json({error:'Native x402 setup required'},{status:503});
 if(!Object.hasOwn(SERVICES,service))return Response.json({error:'Unknown service'},{status:404});
 const c=config(),state=await status();
 const q=quote(service,c,state.policy.asset,process.env.APP_URL||'http://127.0.0.1:3000');
 const header=request.headers.get('PAYMENT-SIGNATURE');
 if(!header)return paymentChallenge(q);
 if(header.length>65_536)return Response.json({error:'Payment header too large'},{status:400});
 let payload;
 try{payload=decodePaymentSignatureHeader(header);}catch{return paymentChallenge(q,'Invalid payment header');}
 const required=q.accepts[0];
 if(payload.x402Version!==2||payload.resource?.url!==q.resource.url||!sameRequirements(payload.accepted,required))return paymentChallenge(q,'Payment terms mismatch');
 if(settling)return Response.json({error:'Another settlement in progress; do not generate a new payment until the previous result is known.'},{status:409});
 settling=true;
 try{
  await assertTestnet(server());
  const signer=createEd25519Signer(process.env.FACILITATOR_SECRET||'',NETWORK);
  // Separate, disposable fee sponsor; it never holds policy-controlled funds.
  const facilitator=new FacilitatorScheme([signer],{rpcConfig:RPC_CONFIG,maxTransactionFeeStroops:500_000,inclusionFeeStroops:1000});
  const verified=await facilitator.verify(payload,required);
  if(!verified.isValid || verified.payer!==c.id)return paymentChallenge(q,verified.invalidReason||'Only the configured smart account may use the local fee sponsor');
  const settled=await facilitator.settle(payload,required);
  const headers={'PAYMENT-RESPONSE':encodePaymentResponseHeader(settled),'Cache-Control':'no-store'};
  if(!settled.success||settled.payer!==c.id||!settled.transaction)return Response.json({error:settled.errorReason||'Settlement not confirmed',transaction:settled.transaction},{status:402,headers});
  return Response.json({result:SERVICES[service].result,transaction:settled.transaction},{headers});
 }finally{settling=false;}
}
export async function runX402Purchase(service,base=process.env.APP_URL||'http://127.0.0.1:3000'){
 if(!Object.hasOwn(SERVICES,service))throw new Error('Unknown service');
 const c=config(),state=await status();
 if(state.mode!=='x402')throw new Error('Native x402 setup required');
 const key=Keypair.fromSecret(process.env.AGENT_SECRET||'');
 if(key.publicKey()!==state.policy.agent)throw new Error('Delegated agent key mismatch');
 const url=new URL('/api/x402/paid?service='+encodeURIComponent(service),base).href;
 const first=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(40_000)});
 if(first.status!==402)throw new Error('Expected HTTP 402, received '+first.status);
 const header=first.headers.get('PAYMENT-REQUIRED');
 if(!header)throw new Error('Missing x402 PAYMENT-REQUIRED header');
 const q=decodePaymentRequiredHeader(header);
 const expected=requirements(service,c,state.policy.asset);
 if(q.x402Version!==2||q.resource?.url!==url||q.accepts.length!==1||!sameRequirements(q.accepts[0],expected))throw new Error('Unexpected payment terms');
 // The official client signs actual token transfer auth. Disable SDK spend caps ONLY
 // to demonstrate the on-chain caps; the smart account—not this process—is the authority.
 const client=new x402Client().register(NETWORK,new ClientScheme(accountSigner(c.id,key),RPC_CONFIG)).setSpendControls(false);
 let payload;
 const requestId=createHash('sha256').update(url+Date.now()+Math.random()).digest('hex');
 try{payload=await client.createPaymentPayload(q);}
 catch(e){
  const message=e?.message||String(e);
  const err=simulationError({error:message});
  if(err.code===10||/Error\(Auth,\s*InvalidAction\)/i.test(message)){
   const reason=simulationBlockReason(e,await status(),expected);
   if(reason!==null)return {service,amount:expected.amount,requestId,status:'blocked',message:reason,protocol:'x402-v2'};
   // A SAC balance error with sufficient vault funds may indicate a recipient
   // trustline limit or another token-side restriction; do not mislabel it.
   throw e;
  }
  if(err.code!==null && [2,3,4,5,6,7].includes(err.code))return {service,amount:expected.amount,requestId,status:'blocked',message:err.message,protocol:'x402-v2'};
  throw e;
 }
 // Exactly one retry with this signed authorization. Never generate a replacement on ambiguity.
 const paid=await fetch(url,{headers:{'PAYMENT-SIGNATURE':encodePaymentSignatureHeader(payload)},cache:'no-store',signal:AbortSignal.timeout(100_000)});
 const data=await paid.json();
 const settlementHeader=paid.headers.get('PAYMENT-RESPONSE');
 const settled=settlementHeader?decodePaymentResponseHeader(settlementHeader):null;
 if(!paid.ok||!settled?.success||!settled.transaction){
  return {service,amount:expected.amount,requestId,status:'not_confirmed',message:data.error||'Settlement not confirmed; inspect returned transaction before retrying',hash:settled?.transaction||data.transaction||undefined,protocol:'x402-v2'};
 }
 if(settled.network!==NETWORK||settled.payer!==c.id)throw new Error('Unexpected settlement response');
 const chain=await server().getTransaction(settled.transaction);
 if(chain.status!=='SUCCESS')return {service,amount:expected.amount,requestId,status:'not_confirmed',hash:settled.transaction,message:'RPC did not confirm settlement; do not retry blindly',protocol:'x402-v2'};
 return {service,amount:expected.amount,requestId,status:'approved',hash:settled.transaction,result:data.result,protocol:'x402-v2'};
}
export {USDC_TESTNET_ADDRESS};
