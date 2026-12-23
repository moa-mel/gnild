import {createHmac} from 'node:crypto';
import {generateMnemonic,mnemonicToSeedSync,validateMnemonic} from '@scure/bip39';
import {wordlist} from '@scure/bip39/wordlists/english.js';
import {Keypair} from '@stellar/stellar-sdk';
// SEP-0005: BIP39 + SLIP-0010 Ed25519 hardened path m/44'/148'/0'.
// This is ONLY used in the offline, disposable test setup command.
export function deriveOwnerKey(mnemonic,passphrase=''){
 if(!validateMnemonic(mnemonic,wordlist))throw new Error('Invalid BIP39 recovery phrase');
 const seed=mnemonicToSeedSync(mnemonic,passphrase);
 let node=createHmac('sha512','ed25519 seed').update(seed).digest();
 for(const index of [44,148,0]){
  const data=Buffer.alloc(37);node.subarray(0,32).copy(data,1);data.writeUInt32BE(index+0x80000000,33);
  node=createHmac('sha512',node.subarray(32)).update(data).digest();
 }
 return Keypair.fromRawEd25519Seed(node.subarray(0,32));
}
export function createOwnerKey(){
 const mnemonic=generateMnemonic(wordlist,128);
 return {mnemonic,key:deriveOwnerKey(mnemonic)};
}
