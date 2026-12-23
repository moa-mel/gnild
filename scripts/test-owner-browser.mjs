import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {Keypair,Networks,TransactionBuilder} from '@stellar/stellar-sdk';
import {status} from '../lib/stellar.mjs';
// Integration test ONLY: simulate the extension's message bridge. The real
// Varial extension is not installed in headless Chromium. A separate test process
// signs actual Testnet transactions. No owner secret goes to page JavaScript.
const owner=Keypair.fromSecret(JSON.parse(await readFile('.owner.local','utf8')).owner);
const initial=await status();
assert.equal(initial.policy.owner,owner.publicKey());
assert.equal(initial.policy.paused,false);
let address=Keypair.random().publicKey(),network=Networks.TESTNET,decline=false;
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.setDefaultTimeout(60_000);
 await page.exposeFunction('__testWalletResponse',async message=>{
  if(message.type==='REQUEST_ACCESS'||message.type==='REQUEST_PUBLIC_KEY')return {publicKey:address};
  if(message.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:network===Networks.TESTNET?'TESTNET':'PUBLIC',networkPassphrase:network}};
  if(message.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(message.type==='DISCONNECT')return {};
  if(message.type==='SUBMIT_TRANSACTION'){
   if(decline)return {apiError:{code:-1,message:'Cancelled by test user'}};
   assert.equal(message.networkPassphrase,Networks.TESTNET);
   assert.equal(message.accountToSign,owner.publicKey());
   const tx=TransactionBuilder.fromXDR(message.transactionXdr,Networks.TESTNET);
   assert.equal(tx.source,owner.publicKey());tx.sign(owner);
   return {signedTransaction:tx.toXdr(),signerAddress:owner.publicKey()};
  }
  throw new Error('Unexpected mock wallet message '+message.type);
 });
 await page.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',async e=>{
   if(e.source!==window||e.data?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   const data=await window.__testWalletResponse(e.data);
   window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:e.data.messageId,...data},location.origin);
  });
 });
 await page.goto(process.env.APP_URL||'http://127.0.0.1:3000');
 const panel=page.locator('#owner');
 await page.getByText('Vault balance',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Connect wallet'}).click();
 await panel.getByText('Wallet is not the contract owner.').waitFor();
 assert(await panel.locator('.owner-action').filter({hasText:'Deposit'}).isDisabled());
 console.log('PASS: browser wrong-owner controls disabled');
 address=owner.publicKey();network=Networks.PUBLIC;
 await panel.getByRole('button',{name:'Reconnect'}).click();
 await panel.getByText('Mainnet signing is disabled.',{exact:false}).waitFor();
 assert(await panel.locator('.owner-action').filter({hasText:'Deposit'}).isDisabled());
 console.log('PASS: browser wrong-network controls disabled');
 network=Networks.TESTNET;
 await panel.getByRole('button',{name:'Reconnect'}).click();
 await panel.getByText('Owner connected',{exact:true}).waitFor();
 assert(await panel.locator('.owner-action').filter({hasText:'Deposit'}).isEnabled());
 if(process.env.AGENTGUARD_SCREENSHOT)await page.screenshot({path:process.env.AGENTGUARD_SCREENSHOT,fullPage:true});
 await panel.locator('.owner-action').filter({hasText:'Pause'}).click();
 await panel.getByRole('button',{name:'Review transaction'}).click();
 await panel.getByRole('button',{name:'Sign in Varial'}).waitFor();
 decline=true;await panel.getByRole('button',{name:'Sign in Varial'}).click();
 await panel.getByText('Wallet declined the transaction. No transaction submitted.').waitFor();
 assert.equal((await status()).policy.paused,false);
 console.log('PASS: wallet decline leaves ledger unchanged');
 decline=false;await panel.getByRole('button',{name:'Sign in Varial'}).click();
 await panel.locator('.owner-history').getByText('confirmed',{exact:true}).waitFor();
 await panel.locator('.owner-action').filter({hasText:'Resume'}).waitFor();
 assert.equal((await status()).policy.paused,true);
 console.log('PASS: browser simulated wallet signed real pause transaction');
 await panel.locator('.owner-action').filter({hasText:'Resume'}).click();
 await panel.getByRole('button',{name:'Review transaction'}).click();
 await panel.getByRole('button',{name:'Sign in Varial'}).click();
 await panel.locator('.owner-history').getByText('Resume delegated spending',{exact:true}).waitFor();
 assert.equal((await status()).policy.paused,false);
 console.log('PASS: browser simulated wallet signed real resume transaction');
}finally{await browser.close();}
