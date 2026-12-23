import {checkOwnerTx} from '../../../../lib/owner-server.mjs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 try{return Response.json(await checkOwnerTx(new URL(req.url).searchParams.get('hash')), {headers:{'Cache-Control':'no-store'}});}
 catch(e){return Response.json({error:e instanceof Error?e.message:'Could not check transaction'},{status:400});}
}
