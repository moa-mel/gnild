import {submitOwner} from '../../../../lib/owner-server.mjs';
export const dynamic='force-dynamic';
export const maxDuration=90;
export async function POST(req:Request){
 try{
  const text=await req.text();
  if(text.length>120000)return Response.json({error:'Request too large'},{status:413});
  const result=await submitOwner(JSON.parse(text));
  return Response.json(result,{status:result.status==='pending'?202:result.status==='failed'?409:200,headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Could not submit owner transaction'},{status:400});}
}
