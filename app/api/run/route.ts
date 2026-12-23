import { checkAccess, SERVICES } from '../../../lib/challenge.mjs';
import { runPurchase } from '../../../lib/agent.mjs';
import { runX402Purchase } from '../../../lib/x402.mjs';
export const dynamic='force-dynamic';
export const maxDuration=120;
let busy=false;
export async function POST(req:Request){
  if(!checkAccess(req.headers.get('authorization')))return Response.json({error:'Invalid demo access token'},{status:401});
  let body;
  try{body=await req.json();}catch{return Response.json({error:'Invalid request'},{status:400});}
  if(!body || typeof body.service!=='string' || !Object.hasOwn(SERVICES,body.service))return Response.json({error:'Unknown service'},{status:400});
  if(busy)return Response.json({error:'Another request is in progress'},{status:409});
  busy=true;
  try{return Response.json(await (process.env.AGENTGUARD_MODE==='x402'?runX402Purchase:runPurchase)(body.service));}
  catch(e){return Response.json({error:e instanceof Error?e.message:'Payment could not be confirmed'},{status:503});}
  finally{busy=false;}
}
