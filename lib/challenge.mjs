import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
export const SERVICES = Object.freeze({
 search:{name:'Web search',amount:'20000000',result:{results:['Stellar smart contracts','Soroban authorization','Agent payment policies']}},
 analyze:{name:'Document analysis',amount:'50000000',result:{summary:'The sample agreement requires approval for payments exceeding a configured budget.'}},
 extract:{name:'Data extraction',amount:'40000000',result:{fields:{supplier:'Example API',currency:'test asset',invoice:'DEMO-001'}}},
});
function mac(data,key) { return createHmac('sha256',key).update(data).digest(); }
export function secret(key=process.env.CHALLENGE_SECRET) {
  if (!key || key.length<32) throw new Error('CHALLENGE_SECRET must contain at least 32 characters');
  return key;
}
export function issue(service, context, key=secret(), now=Date.now()) {
  if (!Object.hasOwn(SERVICES,service)) throw new Error('Unknown service');
  const challenge={version:1,protocol:'agentguard-http402',network:'stellar:testnet',service,requestId:randomBytes(32).toString('hex'),amount:SERVICES[service].amount,
    contractId:context.contractId,asset:context.asset,recipient:context.recipient,agent:context.agent,issuedAt:now,expiresAt:now+10*60_000};
  const data=Buffer.from(JSON.stringify(challenge)).toString('base64url');
  return { ...challenge, proof:data+'.'+mac(data,key).toString('base64url') };
}
export function verify(proof, service, key=secret(), now=Date.now()) {
  if (typeof proof!=='string' || proof.length>4096) throw new Error('Invalid challenge');
  const parts=proof.split('.');
  if(parts.length!==2) throw new Error('Invalid challenge');
  const expected=mac(parts[0],key), actual=Buffer.from(parts[1],'base64url');
  if(actual.length!==expected.length || !timingSafeEqual(actual,expected)) throw new Error('Invalid challenge signature');
  const c=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  if(c.version!==1 || c.protocol!=='agentguard-http402' || c.network!=='stellar:testnet' || c.service!==service || !Object.hasOwn(SERVICES,service) || c.amount!==SERVICES[service].amount || !/^[a-f0-9]{64}$/.test(c.requestId) || c.expiresAt<now || c.issuedAt>now) throw new Error('Expired or mismatched challenge');
  return c;
}
export function receiptMatches(c,r) {
  return !!r && r.agent===c.agent && r.recipient===c.recipient && String(r.amount)===c.amount &&
    Number(r.paid_at)>=Math.floor(c.issuedAt/1000)-60 && Number(r.paid_at)<=Math.ceil(c.expiresAt/1000);
}
export function checkAccess(value, token=process.env.DEMO_ACCESS_TOKEN) {
  if (!token || token.length<32 || typeof value!=='string') return false;
  const a=Buffer.from(value), b=Buffer.from('Bearer '+token);
  return a.length===b.length && timingSafeEqual(a,b);
}
