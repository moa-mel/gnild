#![no_std]
use soroban_sdk::{auth::{Context, CustomAccountInterface}, contract, contracterror, contractimpl, contracttype, crypto::Hash, symbol_short, token, Address, BytesN, Env, MuxedAddress, TryFromVal, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub owner: Address,
    pub asset: Address,
    pub agent: BytesN<32>,
    pub recipients: Vec<Address>,
    pub per_tx: i128,
    pub daily: i128,
    pub paused: bool,
}
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Usage { pub day: u64, pub spent: i128 }
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Status { pub policy: Policy, pub usage: Usage, pub remaining: i128, pub balance: i128 }
#[contracttype]
#[derive(Clone)]
enum Key { Policy, Usage }
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidPolicy = 1, InvalidAmount = 2, Paused = 3, RecipientDenied = 4,
    PerTxLimit = 5, DailyLimit = 6, InsufficientFunds = 7, UnsupportedContext = 9,
}
#[contract]
pub struct GuardAccount;

fn policy(e:&Env)->Policy { e.storage().instance().get(&Key::Policy).unwrap() }
fn usage(e:&Env)->Usage {
    let day=e.ledger().timestamp()/86_400;
    let old:Usage=e.storage().instance().get(&Key::Usage).unwrap_or(Usage{day,spent:0});
    if old.day==day {old} else {Usage{day,spent:0}}
}
fn validate(e:&Env,p:&Policy)->Result<(),Error>{
    if p.per_tx<=0 || p.daily<p.per_tx || p.recipients.is_empty() || p.recipients.len()>20
        || p.recipients.contains(e.current_contract_address()) || p.owner==e.current_contract_address() {
        return Err(Error::InvalidPolicy);
    }
    Ok(())
}
fn touch(e:&Env){
    let ttl=e.storage().max_ttl().min(100_000);
    e.storage().instance().extend_ttl(ttl/5,ttl);
}
fn save(e:&Env,p:&Policy){e.storage().instance().set(&Key::Policy,p);touch(e);}
#[contractimpl]
impl GuardAccount {
    pub fn __constructor(e:Env, owner:Address, asset:Address, agent:BytesN<32>, recipients:Vec<Address>, per_tx:i128, daily:i128)->Result<(),Error>{
        owner.require_auth();
        let p=Policy{owner,asset,agent,recipients,per_tx,daily,paused:false};
        validate(&e,&p)?;save(&e,&p);Ok(())
    }
    pub fn deposit(e:Env,amount:i128)->Result<(),Error>{
        let p=policy(&e);p.owner.require_auth();
        if amount<=0{return Err(Error::InvalidAmount);}
        token::Client::new(&e,&p.asset).transfer(&p.owner,&e.current_contract_address(),&amount);
        touch(&e);Ok(())
    }
    pub fn withdraw(e:Env,amount:i128)->Result<(),Error>{
        let p=policy(&e);p.owner.require_auth();
        if amount<=0{return Err(Error::InvalidAmount);}
        let t=token::Client::new(&e,&p.asset);
        if t.balance(&e.current_contract_address())<amount{return Err(Error::InsufficientFunds);}
        // The contract itself authorizes its immediate token call; agent auth is not used here.
        t.transfer(&e.current_contract_address(),&p.owner,&amount);
        touch(&e);Ok(())
    }
    pub fn set_policy(e:Env,recipients:Vec<Address>,per_tx:i128,daily:i128)->Result<(),Error>{
        let mut p=policy(&e);p.owner.require_auth();
        p.recipients=recipients;p.per_tx=per_tx;p.daily=daily;
        validate(&e,&p)?;save(&e,&p);Ok(())
    }
    pub fn set_agent(e:Env,agent:BytesN<32>){
        let mut p=policy(&e);p.owner.require_auth();p.agent=agent;save(&e,&p);
    }
    pub fn set_paused(e:Env,paused:bool){
        let mut p=policy(&e);p.owner.require_auth();p.paused=paused;save(&e,&p);
    }
    pub fn status(e:Env)->Status{
        let p=policy(&e);let u=usage(&e);
        let balance=token::Client::new(&e,&p.asset).balance(&e.current_contract_address());
        Status{remaining:p.daily.saturating_sub(u.spent).max(0),policy:p,usage:u,balance}
    }
}
#[contractimpl]
impl CustomAccountInterface for GuardAccount {
    type Signature=BytesN<64>;
    type Error=Error;
    fn __check_auth(e:Env,signature_payload:Hash<32>,signature:BytesN<64>,contexts:Vec<Context>)->Result<(),Error>{
        let p=policy(&e);
        e.crypto().ed25519_verify(&p.agent,&signature_payload.into(),&signature);
        if p.paused{return Err(Error::Paused);}
        // Fail closed: exactly one direct SEP-41 transfer, from THIS account and fixed asset.
        // No approvals, burns, admin calls, deployments, sub-invocations or batched transfers.
        if contexts.len()!=1{return Err(Error::UnsupportedContext);}
        let c=match contexts.get(0).unwrap(){Context::Contract(c)=>c,_=>return Err(Error::UnsupportedContext)};
        if c.contract!=p.asset || c.fn_name!=symbol_short!("transfer") || c.args.len()!=3 {
            return Err(Error::UnsupportedContext);
        }
        let from=Address::try_from_val(&e,&c.args.get(0).unwrap()).map_err(|_|Error::UnsupportedContext)?;
        let to=MuxedAddress::try_from_val(&e,&c.args.get(1).unwrap()).map_err(|_|Error::UnsupportedContext)?;
        let amount=i128::try_from_val(&e,&c.args.get(2).unwrap()).map_err(|_|Error::InvalidAmount)?;
        if from!=e.current_contract_address(){return Err(Error::UnsupportedContext);}
        if to.id().is_some() || !p.recipients.contains(to.address()){return Err(Error::RecipientDenied);}
        if amount<=0{return Err(Error::InvalidAmount);}
        if amount>p.per_tx{return Err(Error::PerTxLimit);}
        let mut u=usage(&e);
        let next=u.spent.checked_add(amount).ok_or(Error::DailyLimit)?;
        if next>p.daily{return Err(Error::DailyLimit);}
        // Host commits usage with the actual token transfer, or rolls everything back.
        // Host authorization nonces prevent replay. Do not emit events for auth checks:
        // x402 facilitators expect exactly one actual token-transfer event.
        u.spent=next;e.storage().instance().set(&Key::Usage,&u);touch(&e);
        Ok(())
    }
}
#[cfg(test)]
mod test;
