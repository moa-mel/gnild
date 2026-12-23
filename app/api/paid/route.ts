import { issue, verify, receiptMatches, SERVICES } from '../../../lib/challenge.mjs';
import { status, config, getReceipt } from '../../../lib/stellar.mjs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
  const service=new URL(req.url).searchParams.get('service') || '';
  if(!Object.hasOwn(SERVICES,service))return Response.json({error:'Unknown service'},{status:404});
  try{
    const c=config();
    const state=await status();
    const proof=req.headers.get('x-agentguard-proof');
    if(!proof) {
      const challenge=issue(service,{contractId:c.id,asset:state.policy.asset,recipient:c.merchant,agent:state.policy.agent});
      return Response.json({challenge},{status:402,headers:{'Cache-Control':'no-store'}});
    }
    let challenge;
    try{challenge=verify(proof,service);}catch{return Response.json({error:'Challenge invalid or expired'},{status:400});}
    if(challenge.contractId!==c.id || challenge.asset!==state.policy.asset || challenge.recipient!==c.merchant)return Response.json({error:'Payment terms changed'},{status:409});
    const receipt=await getReceipt(challenge.requestId);
    if(!receiptMatches(challenge,receipt))return Response.json({error:'No matching confirmed payment'},{status:402});
    return Response.json({result:SERVICES[service as keyof typeof SERVICES].result,requestId:challenge.requestId},{headers:{'Cache-Control':'no-store'}});
  }catch(e){return Response.json({error:e instanceof Error?e.message:'Payment service unavailable'},{status:503});}
}
