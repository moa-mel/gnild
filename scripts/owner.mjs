import { readFile } from 'node:fs/promises';
import { Contract, Keypair, StrKey, nativeToScVal } from '@stellar/stellar-sdk';
import { config, server, submit, status, addr, i128, list, SCALE } from '../lib/stellar.mjs';
const command=process.argv[2];
if(command==='status'){console.log(await status());process.exit(0);}
const {owner}=JSON.parse(await readFile('.owner.local','utf8'));
const key=Keypair.fromSecret(owner), c=new Contract(config().id);
const amount=s=>{
  if(!/^\d+(\.\d{1,7})?$/.test(s||''))throw new Error('Use a positive decimal amount with at most seven decimals');
  const [whole,frac='']=s.split('.');
  const n=BigInt(whole)*SCALE+BigInt(frac.padEnd(7,'0'));
  if(n<=0n)throw new Error('Amount must be positive');
  return i128(n);
};
const args=process.argv.slice(3);
let op;
switch(command){
 case 'deposit':case 'withdraw':op=c.call(command,amount(args[0]));break;
 case 'pause':case 'resume':op=c.call('set_paused',nativeToScVal(command==='pause'));break;
 case 'agent':op=c.call('set_agent',process.env.AGENTGUARD_MODE==='x402'?nativeToScVal(StrKey.decodeEd25519PublicKey(args[0]),{type:'bytes'}):addr(args[0]));break;
 case 'policy':op=c.call('set_policy',list(args.slice(2)),amount(args[0]),amount(args[1]));break;
 default:throw new Error('Usage: npm run owner -- status|deposit AMOUNT|withdraw AMOUNT|pause|resume|agent ADDRESS|policy PER_TX DAILY RECIPIENT...');
}
console.log(await submit(server(),key,op));
