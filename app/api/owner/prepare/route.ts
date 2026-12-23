import {prepareOwner} from '../../../../lib/owner-server.mjs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function POST(req:Request){
 try{
  const text=await req.text();
  if(text.length>12000)return Response.json({error:'Request too large'},{status:413});
  const data=JSON.parse(text);
  return Response.json(await prepareOwner(data.owner,data.intent),{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Could not prepare owner transaction'},{status:400});}
}
