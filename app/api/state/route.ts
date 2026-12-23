import { status } from '../../../lib/stellar.mjs';
export const dynamic='force-dynamic';
export async function GET(){
  try {return Response.json({state:await status()});}
  catch(e){return Response.json({error:e instanceof Error?e.message:'Could not read contract'},{status:503});}
}
