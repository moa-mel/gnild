import { SERVICES, verify } from './challenge.mjs';
import { config, pay, getReceipt, status, PolicyError } from './stellar.mjs';
export async function runPurchase(service, base=process.env.APP_URL || 'http://127.0.0.1:3000') {
  if (!Object.hasOwn(SERVICES,service)) throw new Error('Unknown service');
  const url=new URL('/api/paid?service='+encodeURIComponent(service),base);
  const challengeResponse=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(challengeResponse.status!==402) throw new Error('Expected HTTP 402, received '+challengeResponse.status);
  const body=await challengeResponse.json();
  const c=verify(body.challenge.proof,service);
  const cfg=config();
  const current=await status();
  if(c.contractId!==cfg.id || c.recipient!==cfg.merchant || c.asset!==current.policy.asset || c.agent!==current.policy.agent) throw new Error('Unexpected challenge terms');
  let tx;
  try { tx=await pay(c); }
  catch(err) {
    if(err instanceof PolicyError && err.code && err.code>=1 && err.code<=8) return {service,amount:c.amount,requestId:c.requestId,status:'blocked',message:err.message};
    throw err;
  }
  const r=await getReceipt(c.requestId);
  if (!r) throw new Error('Payment submitted but receipt unavailable; hash '+tx.hash);
  const result=await fetch(url,{headers:{'x-agentguard-proof':body.challenge.proof},cache:'no-store',signal:AbortSignal.timeout(30000)});
  const data=await result.json();
  if(!result.ok) return {service,amount:c.amount,requestId:c.requestId,status:'paid_unverified',hash:tx.hash,message:'Payment confirmed but API release failed. Retry original proof, not the payment.'};
  return {service,amount:c.amount,requestId:c.requestId,status:'approved',hash:tx.hash,result:data.result};
}
