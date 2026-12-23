import {servePaid} from '../../../../lib/x402.mjs';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function GET(req:Request){
 const service=new URL(req.url).searchParams.get('service')||'';
 try{return await servePaid(req,service);}
 catch(e){return Response.json({error:e instanceof Error?e.message:'x402 service unavailable'},{status:503});}
}
