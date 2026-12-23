import { Address, Asset, Contract, Keypair, Networks, Operation } from '@stellar/stellar-sdk';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, access } from 'node:fs/promises';
import { addr, i128, list, submit, server, assertTestnet, SCALE } from '../lib/stellar.mjs';
const exists=async p=>access(p).then(()=>true,()=>false);
if(await exists('.env.local')) throw new Error('.env.local already exists. Do not overwrite a funded setup.');
const resume=process.argv.includes('--resume-upload');
if(await exists('.owner.local') && !resume) throw new Error('Previous setup started. Inspect .owner.local and reconcile existing transactions; do not blindly redeploy.');
const wasm=await readFile('contract/target/wasm32v1-none/release/agentguard.wasm').catch(err=>{if(err.code!=='ENOENT')throw err;return readFile('prebuilt/agentguard.wasm');});
const s=server(); await assertTestnet(s);
const saved=resume?JSON.parse(await readFile('.owner.local','utf8')):null;
const owner=saved?Keypair.fromSecret(saved.owner):Keypair.random(), agent=saved?Keypair.fromSecret(saved.agent):Keypair.random(), merchant=saved?Keypair.fromSecret(saved.merchant):Keypair.random();
if(!resume)await writeFile('.owner.local',JSON.stringify({owner:owner.secret(),agent:agent.secret(),merchant:merchant.secret()},null,2),{mode:0o600,flag:'wx'});
for(const [name,k] of Object.entries({owner,agent,merchant})){
  if(resume){try{await s.getAccount(k.publicKey());console.log('Already funded',name,k.publicKey());continue;}catch{}}
  const res=await fetch('https://friendbot.stellar.org/?addr='+k.publicKey(),{signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw new Error('Friendbot failed for '+name+': '+res.status);
  console.log('Funded',name,k.publicKey());
}
const asset=Asset.native().contractId(Networks.TESTNET);
console.log('Uploading contract WASM...');
const uploaded=await submit(s,owner,Operation.uploadContractWasm({wasm}));
console.log('Upload transaction',uploaded.hash);
const wasmHash=createHash('sha256').update(wasm).digest();
const deployed=await submit(s,owner,Operation.createCustomContract({address:new Address(owner.publicKey()),wasmHash,salt:randomBytes(32),
  constructorArgs:[addr(owner.publicKey()),addr(asset),addr(agent.publicKey()),list([merchant.publicKey()]),i128(5n*SCALE),i128(10n*SCALE)]}));
if(typeof deployed.value!=='string'||!deployed.value.startsWith('C'))throw new Error('Unexpected deploy result; inspect '+deployed.hash);
const id=deployed.value;
console.log('Contract',id,'deploy transaction',deployed.hash);
// Persist setup immediately, before sending the deposit.
await writeFile('.env.local',[
 'STELLAR_RPC_URL=https://soroban-testnet.stellar.org','STELLAR_READ_ACCOUNT='+agent.publicKey(),
 'AGENTGUARD_CONTRACT_ID='+id,'AGENT_SECRET='+agent.secret(),'MERCHANT_ADDRESS='+merchant.publicKey(),
 'ASSET_LABEL=XLM','CHALLENGE_SECRET='+randomBytes(32).toString('hex'),
 'DEMO_ACCESS_TOKEN='+randomBytes(32).toString('hex'),'APP_URL=http://127.0.0.1:3000',''
].join('\n'),{mode:0o600,flag:'wx'});
const funded=await submit(s,owner,new Contract(id).call('deposit',i128(100n*SCALE)));
console.log('Deposit transaction',funded.hash);
console.log('Ready. Start npm run dev. Use DEMO_ACCESS_TOKEN from .env.local in the local dashboard.');
