'use client';
import {useEffect,useState} from 'react';
import {Keypair} from '@stellar/stellar-sdk';
import {TESTNET,atomicToAmount,normalizeOwnerIntent,validateOwnerTransaction,hasOwnerSignature,hashOf} from '../../lib/owner-intent.mjs';

type LedgerState={mode?:string;assetLabel:string;contractId:string;runnerAgent?:string;policy:{owner:string;agent:string;daily:string;per_tx:string;paused:boolean;recipients:string[]}};
type Intent={action:string;amount?:string;perTx?:string;daily?:string;recipients?:string[];agent?:string};
type Review={xdr:string;hash:string;owner:string;contractId:string;intent:{action:string;amount?:string;perTx?:string;daily?:string;recipients?:string[];agent?:string};ticket:string;fee:string;expiresInSeconds:number};
type Result={hash:string;status:'confirmed'|'failed'|'pending';message?:string;action:string};
const actionLabels:Record<string,string>={deposit:'Deposit funds',withdraw:'Withdraw funds',policy:'Update spending policy',pause:'Pause delegated spending',resume:'Resume delegated spending',rotate:'Authorize agent key',revoke:'Revoke current agent key'};
const short=(s:string)=>s.slice(0,7)+'…'+s.slice(-5);
const txLink=(hash:string)=>'https://stellar.expert/explorer/testnet/tx/'+hash;
const errorText=(e:unknown)=>e instanceof Error?e.message:typeof e==='string'?e:'Wallet request failed';
class ApiError extends Error {constructor(message:string,public status:number){super(message);}}
async function post(url:string,body:unknown){
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();
 if(data.error)throw new ApiError(data.error,res.status);
 if(!res.ok&&!data.hash)throw new Error('Request failed');
 return data;
}
export default function OwnerPanel({state,stale,refresh}:{state:LedgerState|null;stale:boolean;refresh:()=>Promise<void>}){
 const [wallet,setWallet]=useState(''),[network,setNetwork]=useState(''),[working,setWorking]=useState(''),[error,setError]=useState(''),[form,setForm]=useState<string|null>(null),[amount,setAmount]=useState(''),[perTx,setPerTx]=useState(''),[daily,setDaily]=useState(''),[recipients,setRecipients]=useState(''),[agent,setAgent]=useState(''),[review,setReview]=useState<Review|null>(null),[pending,setPending]=useState<Result|null>(null),[history,setHistory]=useState<Result[]>([]);
 const pendingKey=state?.contractId?'agentguard:pending:'+state.contractId:'';
 useEffect(()=>{if(!pendingKey)return;try{const saved=sessionStorage.getItem(pendingKey);setPending(saved?JSON.parse(saved):null);}catch{setPending(null);}},[pendingKey]);
 const storePending=(r:Result|null)=>{setPending(r);if(pendingKey){try{if(r)sessionStorage.setItem(pendingKey,JSON.stringify(r));else sessionStorage.removeItem(pendingKey);}catch{}}};
 const matches=!!state&&wallet===state.policy.owner&&network===TESTNET&&state.mode==='x402';
 const ready=matches&&!stale&&!working&&!pending&&!review;
 const connect=async()=>{
  setWorking('connecting');setError('');
  try{
   const api=await import('@stellar/varial-sdk');
   const connected=await api.isConnected();
   if(!connected.isConnected)throw new Error('Varial browser extension not detected. Install it and unlock your Testnet wallet.');
   const access=await api.requestAccess();
   if(access.error||!access.address)throw new Error('Wallet connection was cancelled or unavailable.');
   const net=await api.getNetwork();
   if(net.error)throw new Error('Could not read the wallet network');
   setWallet(access.address);setNetwork(net.networkPassphrase);
  }catch(e){setError(errorText(e));}
  finally{setWorking('');}
 };
 const disconnect=async()=>{
  setWorking('disconnecting');setError('');
  try{const api=await import('@stellar/varial-sdk');await api.disconnect();}catch{}
  finally{setWallet('');setNetwork('');setForm(null);setReview(null);setWorking('');}
 };
 async function verifyWallet(owner:string){
  const api=await import('@stellar/varial-sdk');
  const [account,net]=await Promise.all([api.getAddress(),api.getNetwork()]);
  if(account.error||account.address!==owner||net.error||net.networkPassphrase!==TESTNET){
   setWallet(account.address||'');setNetwork(net.networkPassphrase||'');throw new Error('Select the correct owner account on Stellar Testnet, then reconnect.');
  }
  return api;
 }
 const open=(action:string)=>{
  setError('');setForm(action);setAmount('');setAgent('');
  if(state){setPerTx(atomicToAmount(state.policy.per_tx));setDaily(atomicToAmount(state.policy.daily));setRecipients(state.policy.recipients.join('\n'));}
 };
 const prepare=async(intent:Intent)=>{
  if(!state||!ready)return;
  setWorking('preparing');setError('');
  try{
   await verifyWallet(state.policy.owner);
   const context={owner:state.policy.owner,contractId:state.contractId};
   const normalized=normalizeOwnerIntent(intent,context);
   const data:Review=await post('/api/owner/prepare',{owner:wallet,intent});
   const tx=validateOwnerTransaction(data.xdr,normalized,context);
   if(data.owner!==context.owner||data.contractId!==context.contractId||data.hash!==hashOf(tx)||JSON.stringify(data.intent)!==JSON.stringify(normalized))throw new Error('Prepared transaction does not match the requested action');
   setReview(data);setForm(null);
  }catch(e){setError(errorText(e));}
  finally{setWorking('');}
 };
 const prepareForm=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(form==='deposit'||form==='withdraw')await prepare({action:form,amount});
  if(form==='policy')await prepare({action:'policy',perTx,daily,recipients:recipients.split(/[\n,]+/).map(s=>s.trim()).filter(Boolean)});
  if(form==='rotate')await prepare({action:'rotate',agent:agent.trim()});
  if(form==='revoke'){
   // Generate a fresh public key locally, discard its private key immediately.
   // No one retains signing capability for this replacement delegation.
   await prepare({action:'revoke',agent:Keypair.random().publicKey()});
  }
  if(form==='pause'||form==='resume')await prepare({action:form});
 };
 const finish=async(r:Result)=>{
  if(r.status==='pending'){storePending(r);return;}
  storePending(null);setHistory(old=>[r,...old.filter(x=>x.hash!==r.hash)]);
  await refresh();
 };
 const sign=async()=>{
  if(!review||!state||stale||working)return;
  setWorking('signing');setError('');
  const hash=review.hash,action=review.intent.action;
  let submissionStarted=false;
  try{
   const api=await verifyWallet(review.owner);
   const signed=await api.signTransaction(review.xdr,{networkPassphrase:TESTNET,address:review.owner});
   if(signed.error||!signed.signedTxXdr)throw new Error('Wallet declined the transaction. No transaction submitted.');
   if(signed.signerAddress!==review.owner)throw new Error('Wallet signed with an unexpected account');
   const tx=validateOwnerTransaction(signed.signedTxXdr,review.intent,{owner:review.owner,contractId:review.contractId},false);
   if(hashOf(tx)!==hash||!hasOwnerSignature(tx,review.owner))throw new Error('Wallet returned a different or invalid transaction');
   setWorking('submitting');submissionStarted=true;
   const res=await post('/api/owner/submit',{xdr:signed.signedTxXdr,ticket:review.ticket});
   setReview(null);await finish({...res,action});
  }catch(e){
   setError(errorText(e));
   if(submissionStarted){setReview(null);if(!(e instanceof ApiError&&e.status===400))storePending({hash,action,status:'pending',message:'Submission outcome uncertain. Check the transaction before attempting another operation.'});}
  }finally{setWorking('');}
 };
 const check=async()=>{
  if(!pending)return;
  setWorking('checking');setError('');
  try{const res=await fetch('/api/owner/status?hash='+pending.hash,{cache:'no-store'});const data=await res.json();if(!res.ok)throw new Error(data.error);await finish({...data,action:pending.action});}catch(e){setError(errorText(e));}finally{setWorking('');}
 };
 return <section id="owner"><article className="panel owner-panel">
  <div className="section-title"><div><h3>Owner wallet</h3><p>Sign changes with your wallet. Your owner key never enters this dashboard.</p></div><span className={'pill '+(matches?'ok':'neutral')}>{matches?'Owner connected':'Wallet required'}</span></div>
  <div className="wallet-row"><div><strong>{wallet?short(wallet):'Connect Varial'}</strong><p className="muted">{wallet?(network===TESTNET?'Stellar Testnet':'Wrong network — switch to Testnet'):'Varial (formerly Freighter) browser extension'}</p></div><div className="wallet-buttons">{wallet?<><button className="secondary" disabled={!!working||!!review} onClick={connect}>Reconnect</button><button className="secondary" onClick={disconnect} disabled={!!working}>Disconnect</button></>:<button onClick={connect} disabled={!!working}>{working==='connecting'?'Connecting…':'Connect wallet'}</button>}</div></div>
  {!wallet&&<p className="muted wallet-note">Install <a href="https://varialwallet.com/" target="_blank" rel="noreferrer">Varial</a>, import the disposable Testnet owner account from setup, and select Testnet. Never paste a recovery phrase into AgentGuard.</p>}
  {wallet&&state&&wallet!==state.policy.owner&&<div className="notice compact"><strong>Wallet is not the contract owner.</strong><p>Switch to {state.policy.owner} in the extension.</p></div>}
  {wallet&&network!==TESTNET&&<div className="notice compact">Mainnet signing is disabled. Switch Varial to Testnet and reconnect.</div>}
  {state?.mode&&state.mode!=='x402'&&<p className="muted">Wallet controls support the Phase 2 smart account. Legacy vault owner operations remain CLI-only.</p>}
  <div className="owner-actions">
   <button className="owner-action" disabled={!ready} onClick={()=>open('deposit')}><span>＋</span><strong>Deposit</strong><small>Fund the smart account</small></button>
   <button className="owner-action" disabled={!ready} onClick={()=>open('withdraw')}><span>−</span><strong>Withdraw</strong><small>Return funds to owner</small></button>
   <button className="owner-action" disabled={!ready} onClick={()=>open('policy')}><span>◇</span><strong>Edit policies</strong><small>Caps and allowlist</small></button>
   <button className="owner-action" disabled={!ready} onClick={()=>open(state?.policy.paused?'resume':'pause')}><span>{state?.policy.paused?'>':'II'}</span><strong>{state?.policy.paused?'Resume':'Pause'}</strong><small>{state?.policy.paused?'Enable delegated spending':'Stop delegated spending'}</small></button>
   <button className="owner-action" disabled={!ready} onClick={()=>open('rotate')}><span>↻</span><strong>Rotate agent</strong><small>Authorize another key</small></button>
   <button className="owner-action destructive" disabled={!ready} onClick={()=>open('revoke')}><span>⊘</span><strong>Revoke agent</strong><small>Invalidate current key</small></button>
  </div>
  {state?.runnerAgent&&state.policy.agent!==state.runnerAgent&&<div className="notice compact"><strong>Local demo agent is not authorized.</strong><p>The configured runner key cannot spend from this account. You may reauthorize it or configure a different external agent.</p><button className="secondary" disabled={!ready} onClick={()=>prepare({action:'rotate',agent:state.runnerAgent})}>Reauthorize local agent</button></div>}
  {form&&<form className="owner-form" onSubmit={prepareForm}><div className="section-title"><div><h3>{actionLabels[form]}</h3><p>{form==='revoke'?'This replaces the current agent with a newly generated public key whose private key is discarded. The old key cannot authorize new payments.':form==='pause'?'Stop all delegated transfers until you resume. Owner withdrawals remain available.':form==='resume'?'Re-enable transfers under the current agent and policy.':'Review the details before signing in Varial.'}</p></div><button type="button" className="secondary" onClick={()=>setForm(null)} disabled={!!working}>Cancel</button></div>
  {(form==='deposit'||form==='withdraw')&&<label>Amount ({state?.assetLabel})<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" required/></label>}
  {form==='policy'&&<><div className="form-cols"><label>Per-transaction cap ({state?.assetLabel})<input value={perTx} onChange={e=>setPerTx(e.target.value)} inputMode="decimal" required/></label><label>Daily cap ({state?.assetLabel})<input value={daily} onChange={e=>setDaily(e.target.value)} inputMode="decimal" required/></label></div><label>Recipient allowlist (one address per line)<textarea value={recipients} onChange={e=>setRecipients(e.target.value)} rows={4} required spellCheck={false}/></label><p className="muted">Policy edits do not reset today's spending. You can add up to 20 recipient addresses.</p></>}
  {form==='rotate'&&<label>New agent public key (G… address)<input value={agent} onChange={e=>setAgent(e.target.value)} required spellCheck={false}/></label>}
  <button type="submit" disabled={!ready}>{working==='preparing'?'Preparing…':'Review transaction'}</button></form>}
  {review&&<div className="owner-form review-box"><div className="section-title"><div><h3>Review and sign</h3><p>{actionLabels[review.intent.action]}</p></div><span className="pill neutral">Testnet</span></div><dl><div><dt>Owner</dt><dd title={review.owner}>{short(review.owner)}</dd></div><div><dt>Smart account</dt><dd title={review.contractId}>{short(review.contractId)}</dd></div>{review.intent.amount&&<div><dt>Amount</dt><dd>{atomicToAmount(review.intent.amount)} {state?.assetLabel}</dd></div>}{review.intent.perTx&&<><div><dt>Per-payment cap</dt><dd>{atomicToAmount(review.intent.perTx)} {state?.assetLabel}</dd></div><div><dt>Daily cap</dt><dd>{atomicToAmount(review.intent.daily!)} {state?.assetLabel}</dd></div><div><dt>Allowlist</dt><dd className="review-addresses">{review.intent.recipients?.map(a=><div key={a}>{a}</div>)}</dd></div></>}{review.intent.agent&&<div><dt>Replacement agent</dt><dd className="review-addresses">{review.intent.agent}</dd></div>}<div><dt>Network fee (maximum)</dt><dd>{atomicToAmount(review.fee)} XLM</dd></div></dl><p className="muted">This review expires after {Math.floor(review.expiresInSeconds/60)} minutes. Confirm the operation in your wallet.</p><div className="wallet-buttons"><button disabled={!!working||stale} onClick={sign}>{working==='signing'?'Awaiting wallet…':working==='submitting'?'Confirming on Stellar…':'Sign in Varial'}</button><button className="secondary" onClick={()=>setReview(null)} disabled={!!working}>Cancel</button></div></div>}
  {pending&&<div className="notice compact"><strong>Transaction awaiting confirmation</strong><p>{pending.message}</p><a href={txLink(pending.hash)} target="_blank" rel="noreferrer">{short(pending.hash)} · view</a><button className="secondary" disabled={!!working} onClick={check}>{working==='checking'?'Checking…':'Check transaction'}</button><button className="secondary" disabled={!!working} onClick={()=>{if(window.confirm('Dismiss only after independently verifying this hash in Stellar Explorer. This does not cancel or reverse a transaction.'))storePending(null);}}>Dismiss after verification</button></div>}
  {error&&<p role="alert" className="action-error">{error}</p>}
  {history.length>0&&<div className="owner-history"><h4>Owner activity</h4>{history.map(r=><div className="history-row" key={r.hash}><strong>{actionLabels[r.action]}</strong><span className={'pill '+(r.status==='confirmed'?'ok':'warn')}>{r.status}</span><a href={txLink(r.hash)} target="_blank" rel="noreferrer">{short(r.hash)} · view</a></div>)}</div>}
 </article></section>;
}
