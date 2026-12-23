import {Address,Contract,Keypair,Networks,StrKey,Transaction,TransactionBuilder,nativeToScVal} from '@stellar/stellar-sdk';
export const TESTNET=Networks.TESTNET;
export const MAX_FEE=20_000_000n; // 2 test XLM upper bound per owner operation.
export const TOKEN_SCALE=10_000_000n;
const I128_MAX=(1n<<127n)-1n;
export function amountToAtomic(value){
 if(typeof value!=='string'||!/^\d{1,31}(\.\d{1,7})?$/.test(value))throw new Error('Enter a positive decimal amount (maximum 7 decimal places)');
 const [whole,frac='']=value.split('.');
 const n=BigInt(whole)*TOKEN_SCALE+BigInt(frac.padEnd(7,'0'));
 if(n<=0n||n>I128_MAX)throw new Error('Amount is outside the supported range');
 return n.toString();
}
export function atomicToAmount(value){
 const n=BigInt(value);
 const whole=n/TOKEN_SCALE,frac=(n%TOKEN_SCALE).toString().padStart(7,'0').replace(/0+$/,'');
 return whole.toString()+(frac?'.'+frac:'');
}
export function validRecipient(s){return typeof s==='string'&&(StrKey.isValidEd25519PublicKey(s)||StrKey.isValidContract(s));}
export function normalizeOwnerIntent(intent,{contractId,owner}){
 if(!intent||typeof intent!=='object'||!StrKey.isValidContract(contractId)||!StrKey.isValidEd25519PublicKey(owner))throw new Error('Invalid owner or contract');
 switch(intent.action){
  case 'deposit':case 'withdraw':return {action:intent.action,amount:amountToAtomic(intent.amount)};
  case 'pause':case 'resume':return {action:intent.action};
  case 'policy':{
   const perTx=amountToAtomic(intent.perTx),daily=amountToAtomic(intent.daily);
   if(BigInt(perTx)>BigInt(daily))throw new Error('Per-transaction cap cannot exceed daily cap');
   if(!Array.isArray(intent.recipients)||intent.recipients.length<1||intent.recipients.length>20)throw new Error('Allowlist must contain 1–20 Stellar addresses');
   const recipients=intent.recipients.map(s=>typeof s==='string'?s.trim():s);
   if(recipients.some(s=>!validRecipient(s)||s===contractId))throw new Error('Invalid recipient (or the vault itself)');
   if(new Set(recipients).size!==recipients.length)throw new Error('Duplicate allowlist address');
   return {action:'policy',perTx,daily,recipients};
  }
  case 'rotate':case 'revoke':{
   if(typeof intent.agent!=='string'||!StrKey.isValidEd25519PublicKey(intent.agent)||intent.agent===owner)throw new Error('Enter a distinct Stellar agent G-address');
   return {action:intent.action,agent:intent.agent};
  }
  default:throw new Error('Unsupported owner operation');
 }
}
export function operationFor(intent,contractId){
 const c=new Contract(contractId);
 const i=n=>nativeToScVal(BigInt(n),{type:'i128'});
 switch(intent.action){
  case 'deposit':case 'withdraw':return c.call(intent.action,i(intent.amount));
  case 'pause':case 'resume':return c.call('set_paused',nativeToScVal(intent.action==='pause'));
  case 'policy':return c.call('set_policy',nativeToScVal(intent.recipients.map(s=>new Address(s).toScVal())),i(intent.perTx),i(intent.daily));
  case 'rotate':case 'revoke':return c.call('set_agent',nativeToScVal(StrKey.decodeEd25519PublicKey(intent.agent),{type:'bytes'}));
  default:throw new Error('Unsupported owner operation');
 }
}
export function parseOwnerTx(xdr){
 if(typeof xdr!=='string'||xdr.length>100_000)throw new Error('Invalid transaction XDR');
 const tx=TransactionBuilder.fromXDR(xdr,TESTNET);
 if(!(tx instanceof Transaction))throw new Error('Only standard Testnet transaction envelopes are allowed');
 return tx;
}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
export function hashOf(tx){return hex(tx.hash());}
export function validateOwnerTransaction(xdr,normalized,{owner,contractId},requireUnsigned=true){
 const tx=parseOwnerTx(xdr);
 if(tx.source!==owner||tx.operations.length!==1)throw new Error('Unexpected source or operation count');
 const op=tx.operations[0];
 if(op.type!=='invokeHostFunction'||(op.source&&op.source!==owner))throw new Error('Unexpected operation type or source');
 const expected=operationFor(normalized,contractId);
 if(op.func.toXdr('base64')!==expected.body.invokeHostFunctionOp.hostFunction.toXdr('base64'))throw new Error('Transaction does not match approved action');
 if(BigInt(tx.fee)>MAX_FEE)throw new Error('Transaction fee exceeds 2 test XLM');
 if(!tx.timeBounds||BigInt(tx.timeBounds.maxTime)<=0n)throw new Error('Transaction requires an expiry');
 // Only the owner's transaction-source authorization is expected. A non-source
 // credential would ask the wallet for a separate authorization not shown in the UI.
 for(const entry of op.auth||[])if(entry.credentials.type!=='sorobanCredentialsSourceAccount')throw new Error('Unexpected separate authorization entry');
 if(requireUnsigned&&tx.signatures.length!==0)throw new Error('Expected unsigned transaction');
 return tx;
}
export function hasOwnerSignature(tx,owner){
 const pub=Keypair.fromPublicKey(owner);
 return tx.signatures.some(sig=>{try{return pub.verify(tx.hash(),sig.signature);}catch{return false;}});
}
