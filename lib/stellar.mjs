import { Address, Asset, Contract, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';
export const SCALE = 10_000_000n;
export const i128 = n => nativeToScVal(BigInt(n), { type: 'i128' });
export const addr = s => new Address(s).toScVal();
export const bytes = hex => {
  if (!/^[a-f0-9]{64}$/.test(hex)) throw new Error('Invalid request ID');
  return nativeToScVal(Buffer.from(hex, 'hex'), { type: 'bytes' });
};
export const list = values => nativeToScVal(values.map(addr));
export function config() {
  const id = process.env.AGENTGUARD_CONTRACT_ID;
  const read = process.env.STELLAR_READ_ACCOUNT;
  const merchant = process.env.MERCHANT_ADDRESS;
  if (!id || !read || !merchant || !StrKey.isValidContract(id) || !StrKey.isValidEd25519PublicKey(read) || !StrKey.isValidEd25519PublicKey(merchant)) {
    throw new Error('Missing Testnet setup. Run npm run setup after building the contract.');
  }
  return { id, read, merchant, assetLabel: process.env.ASSET_LABEL || 'XLM' };
}
export function server() {
  return new rpc.Server(process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org', { timeout: 15000 });
}
export async function assertTestnet(s) {
  const n = await s.getNetwork();
  if (n.passphrase !== Networks.TESTNET) throw new Error('AgentGuard MVP only supports Stellar Testnet');
}
export async function build(s, address, operation) {
  const a = await s.getAccount(address);
  return new TransactionBuilder(a, { fee:'10000', networkPassphrase:Networks.TESTNET })
    .addOperation(operation).setTimeout(90).build();
}
export class PolicyError extends Error {
  constructor(message, code) { super(message); this.name = 'PolicyError'; this.code = code; }
}
const errors = {1:'Invalid policy',2:'Invalid amount',3:'Wallet paused',4:'Recipient not allowed',5:'Per-transaction limit exceeded',6:'Daily limit exceeded',7:'Insufficient vault funds',8:'Duplicate request'};
export function simulationError(sim) {
  const message = String(sim.error || 'Simulation failed');
  const match = message.match(/Error\(Contract,\s*#?(\d+)\)/i) || message.match(/ContractError\((\d+)\)/i);
  const code = match ? Number(match[1]) : null;
  return new PolicyError(errors[code] || 'Contract simulation failed: '+message.slice(0, 400),code);
}
export async function submit(s, signer, operation) {
  await assertTestnet(s);
  const tx = await build(s, signer.publicKey(), operation);
  const sim = await s.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw simulationError(sim);
  if (rpc.Api.isSimulationRestore(sim)) throw new Error('Contract data requires restoration before payment');
  const assembled = rpc.assembleTransaction(tx, sim).build();
  assembled.sign(signer);
  const hash = Buffer.from(assembled.hash()).toString('hex');
  const sent = await s.sendTransaction(assembled);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error('Transaction submission '+sent.status+'; hash '+hash);
  // Wait only for this request. No workers, scheduled tasks or polling daemon.
  const deadline = Date.now()+35_000;
  while (Date.now() < deadline) {
    const result = await s.getTransaction(hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return {hash, value:result.returnValue ? scValToNative(result.returnValue) : null};
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error('Transaction failed on Stellar; hash '+hash);
    await new Promise(r=>setTimeout(r,1000));
  }
  throw new Error('Transaction status unknown; check hash '+hash+' before retrying');
}
export async function readContract(fn, args=[]) {
  const c=config(), s=server();
  await assertTestnet(s);
  const tx=await build(s,c.read,new Contract(c.id).call(fn,...args));
  const sim=await s.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw simulationError(sim);
  if (rpc.Api.isSimulationRestore(sim)) throw new Error('Contract data requires restoration');
  return scValToNative(sim.result.retval);
}
export function jsonSafe(value) { return JSON.parse(JSON.stringify(value,(_,v)=>typeof v==='bigint'?v.toString():v)); }
export async function status() {
  const c=config(), state=await readContract('status');
  const mode=process.env.AGENTGUARD_MODE==='x402'?'x402':'legacy';
  if(mode==='x402')state.policy.agent=StrKey.encodeEd25519PublicKey(state.policy.agent);
  const label=state.policy.asset===Asset.native().contractId(Networks.TESTNET)?'XLM':state.policy.asset==='CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'?'USDC':c.assetLabel;
  let runnerAgent;try{runnerAgent=Keypair.fromSecret(process.env.AGENT_SECRET||'').publicKey();}catch{}
  return jsonSafe({...state,mode,runnerAgent,contractId:c.id,assetLabel:label,network:'Testnet'});
}
export async function getReceipt(requestId) { return readContract('receipt',[bytes(requestId)]); }
export async function pay(challenge) {
  const c=config();
  if (challenge.contractId!==c.id || challenge.recipient!==c.merchant) throw new Error('Unexpected payment destination');
  const signer=Keypair.fromSecret(process.env.AGENT_SECRET || '');
  const state=await status();
  if (state.policy.agent!==signer.publicKey() || state.policy.asset!==challenge.asset) throw new Error('Unexpected agent or asset');
  if (challenge.expiresAt<Date.now()) throw new Error('Payment challenge expired');
  return submit(server(),signer,new Contract(c.id).call('pay',bytes(challenge.requestId),addr(challenge.recipient),i128(challenge.amount)));
}
