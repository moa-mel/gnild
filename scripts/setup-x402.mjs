import { Address, Asset, Contract, Keypair, Networks, Operation, Horizon, TransactionBuilder, nativeToScVal } from '@stellar/stellar-sdk';
import { USDC_TESTNET_ADDRESS } from '@x402/stellar';
import { randomBytes, createHash } from 'node:crypto';
import {createOwnerKey} from '../lib/owner-key.mjs';
import { readFile, writeFile, access } from 'node:fs/promises';
import { addr, i128, list, submit, server, assertTestnet, SCALE } from '../lib/stellar.mjs';
const exists=async p=>access(p).then(()=>true,()=>false);
if(await exists('.env.local') || await exists('.owner.local')) throw new Error('Existing local setup. Use a fresh extracted folder to avoid overwriting the owner key.');
const wasm=await readFile('smart-account/target/wasm32v1-none/release/agentguard_account.wasm').catch(e=>{if(e.code!=='ENOENT')throw e;return readFile('prebuilt/agentguard_account.wasm');});
const s=server();await assertTestnet(s);
const mode=process.argv.includes('--xlm')?'XLM':'USDC';
const {mnemonic:ownerMnemonic,key:owner}=createOwnerKey();
const agent=Keypair.random(),merchant=Keypair.random(),facilitator=Keypair.random();
await writeFile('.owner.local',JSON.stringify({owner:owner.secret(),ownerMnemonic,agent:agent.secret(),merchant:merchant.secret(),facilitator:facilitator.secret()},null,2),{mode:0o600,flag:'wx'});
for(const [name,k] of Object.entries({owner,agent,merchant,facilitator})){
 const r=await fetch('https://friendbot.stellar.org/?addr='+k.publicKey(),{signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw new Error('Friendbot failed: '+name+' '+r.status);
 console.log('Funded testnet',name,k.publicKey());
}
const asset=mode==='USDC'?USDC_TESTNET_ADDRESS:Asset.native().contractId(Networks.TESTNET);
const idAsset=new Asset('USDC','GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const horizon=new Horizon.Server('https://horizon-testnet.stellar.org');
async function classic(signer,op){
 const account=await horizon.loadAccount(signer.publicKey());
 const tx=new TransactionBuilder(account,{fee:'10000',networkPassphrase:Networks.TESTNET}).addOperation(op).setTimeout(120).build();
 tx.sign(signer);
 const result=await horizon.submitTransaction(tx);
 if(!result.successful)throw new Error('Classic transaction failed: '+result.hash);
 return result.hash;
}
if(mode==='USDC'){
 for(const k of [owner,merchant]) console.log('USDC trustline',await classic(k,Operation.changeTrust({asset:idAsset})));
 // The public Testnet DEX may have liquidity; all funds here are disposable test tokens.
 // Maximum 100 test XLM, buy exactly 12 test USDC. Never use this on Mainnet.
 let route;
 try{const paths=await horizon.strictReceivePaths([Asset.native()],idAsset,'12').call();route=paths.records.find(p=>Number(p.source_amount)<=100);}catch(e){console.warn('Testnet DEX quote unavailable:',e.message);}
 if(route){
  const path=route.path.map(p=>p.asset_type==='native'?Asset.native():new Asset(p.asset_code,p.asset_issuer));
  try{console.log('Testnet USDC swap',await classic(owner,Operation.pathPaymentStrictReceive({sendAsset:Asset.native(),sendMax:'100',destination:owner.publicKey(),destAsset:idAsset,destAmount:'12',path})));}catch(e){console.warn('Testnet swap failed; use Circle faucet:',e.message);}
 }else console.warn('No affordable Testnet path. Use Circle faucet after deployment.');
}
const uploaded=await submit(s,owner,Operation.uploadContractWasm({wasm}));console.log('Upload',uploaded.hash);
const deployed=await submit(s,owner,Operation.createCustomContract({address:new Address(owner.publicKey()),wasmHash:createHash('sha256').update(wasm).digest(),salt:randomBytes(32),constructorArgs:[addr(owner.publicKey()),addr(asset),nativeToScVal(agent.rawPublicKey(),{type:'bytes'}),list([merchant.publicKey()]),i128(5n*SCALE),i128(10n*SCALE)]}));
if(typeof deployed.value!=='string'||!deployed.value.startsWith('C'))throw new Error('Unexpected deploy result '+deployed.hash);
const id=deployed.value;console.log('Smart account',id,'deploy transaction',deployed.hash);
await writeFile('.env.local',[
'STELLAR_RPC_URL=https://soroban-testnet.stellar.org','STELLAR_READ_ACCOUNT='+agent.publicKey(),'AGENTGUARD_CONTRACT_ID='+id,
'AGENTGUARD_MODE=x402','AGENT_SECRET='+agent.secret(),'MERCHANT_ADDRESS='+merchant.publicKey(),'FACILITATOR_SECRET='+facilitator.secret(),
'ASSET_LABEL='+mode,'CHALLENGE_SECRET='+randomBytes(32).toString('hex'),'DEMO_ACCESS_TOKEN='+randomBytes(32).toString('hex'),
'APP_URL=http://127.0.0.1:3000',''
].join('\n'),{mode:0o600,flag:'wx'});
try{
 const amount=mode==='USDC'?12n:100n;
 const deposit=await submit(s,owner,new Contract(id).call('deposit',i128(amount*SCALE)));
 console.log('Deposit',deposit.hash);
}catch(e){
 console.warn('Account deployed; deposit needs attention:',e.message);
 console.log('Fund the owner public account via https://faucet.circle.com, then npm run owner -- deposit 12');
}
console.log('Ready: npm run dev. Owner public address:',owner.publicKey());
console.log('Import the disposable test ownerMnemonic from .owner.local into Varial locally (never paste it into AgentGuard).');
