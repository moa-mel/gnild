#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub owner: Address,
    pub asset: Address,
    pub agent: Address,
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
pub struct Receipt {
    pub agent: Address,
    pub recipient: Address,
    pub amount: i128,
    pub paid_at: u64,
}
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Status { pub policy: Policy, pub usage: Usage, pub remaining: i128, pub balance: i128 }
#[contracttype]
#[derive(Clone)]
enum Key { Policy, Usage, Receipt(BytesN<32>) }
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidPolicy = 1, InvalidAmount = 2, Paused = 3, RecipientDenied = 4,
    PerTxLimit = 5, DailyLimit = 6, InsufficientFunds = 7, DuplicateRequest = 8,
}
#[contract]
pub struct AgentGuard;

fn policy(e: &Env) -> Policy { e.storage().instance().get(&Key::Policy).unwrap() }
fn usage(e: &Env) -> Usage {
    let day = e.ledger().timestamp() / 86_400;
    let old: Usage = e.storage().instance().get(&Key::Usage).unwrap_or(Usage { day, spent: 0 });
    if old.day == day { old } else { Usage { day, spent: 0 } }
}
fn validate(e: &Env, p: &Policy) -> Result<(), Error> {
    if p.per_tx <= 0 || p.daily < p.per_tx || p.owner == p.agent
        || p.recipients.is_empty() || p.recipients.len() > 20
        || p.recipients.contains(e.current_contract_address()) {
        return Err(Error::InvalidPolicy);
    }
    Ok(())
}
fn touch(e: &Env) { e.storage().instance().extend_ttl(1_000, 10_000); }
fn save(e: &Env, p: &Policy) { e.storage().instance().set(&Key::Policy, p); touch(e); }

#[contractimpl]
impl AgentGuard {
    pub fn __constructor(e: Env, owner: Address, asset: Address, agent: Address,
        recipients: Vec<Address>, per_tx: i128, daily: i128) -> Result<(), Error> {
        owner.require_auth();
        let p = Policy { owner, asset, agent, recipients, per_tx, daily, paused: false };
        validate(&e, &p)?;
        save(&e, &p);
        Ok(())
    }
    pub fn deposit(e: Env, amount: i128) -> Result<(), Error> {
        let p = policy(&e); p.owner.require_auth();
        if amount <= 0 { return Err(Error::InvalidAmount); }
        token::Client::new(&e, &p.asset).transfer(&p.owner, &e.current_contract_address(), &amount);
        touch(&e); Ok(())
    }
    pub fn withdraw(e: Env, amount: i128) -> Result<(), Error> {
        let p = policy(&e); p.owner.require_auth();
        if amount <= 0 { return Err(Error::InvalidAmount); }
        let t = token::Client::new(&e, &p.asset);
        if t.balance(&e.current_contract_address()) < amount { return Err(Error::InsufficientFunds); }
        t.transfer(&e.current_contract_address(), &p.owner, &amount);
        touch(&e); Ok(())
    }
    pub fn set_policy(e: Env, recipients: Vec<Address>, per_tx: i128, daily: i128) -> Result<(), Error> {
        let mut p = policy(&e); p.owner.require_auth();
        p.recipients = recipients; p.per_tx = per_tx; p.daily = daily;
        validate(&e, &p)?; save(&e, &p); Ok(())
    }
    pub fn set_agent(e: Env, agent: Address) -> Result<(), Error> {
        let mut p = policy(&e); p.owner.require_auth();
        p.agent = agent; validate(&e, &p)?; save(&e, &p); Ok(())
    }
    pub fn set_paused(e: Env, paused: bool) {
        let mut p = policy(&e); p.owner.require_auth(); p.paused = paused; save(&e, &p);
    }
    pub fn status(e: Env) -> Status {
        let p = policy(&e); let u = usage(&e);
        let balance = token::Client::new(&e, &p.asset).balance(&e.current_contract_address());
        Status { remaining: p.daily.saturating_sub(u.spent).max(0), policy: p, usage: u, balance }
    }
    pub fn receipt(e: Env, request_id: BytesN<32>) -> Option<Receipt> {
        e.storage().persistent().get(&Key::Receipt(request_id))
    }
    pub fn pay(e: Env, request_id: BytesN<32>, recipient: Address, amount: i128) -> Result<Receipt, Error> {
        let p = policy(&e); p.agent.require_auth();
        if p.paused { return Err(Error::Paused); }
        if amount <= 0 { return Err(Error::InvalidAmount); }
        if !p.recipients.contains(recipient.clone()) { return Err(Error::RecipientDenied); }
        if amount > p.per_tx { return Err(Error::PerTxLimit); }
        let key = Key::Receipt(request_id.clone());
        if e.storage().persistent().has(&key) { return Err(Error::DuplicateRequest); }
        let mut u = usage(&e);
        let next = u.spent.checked_add(amount).ok_or(Error::DailyLimit)?;
        if next > p.daily { return Err(Error::DailyLimit); }
        let t = token::Client::new(&e, &p.asset);
        if t.balance(&e.current_contract_address()) < amount { return Err(Error::InsufficientFunds); }
        // All updates and the transfer commit atomically or roll back together.
        t.transfer(&e.current_contract_address(), &recipient, &amount);
        u.spent = next; e.storage().instance().set(&Key::Usage, &u);
        let r = Receipt { agent: p.agent, recipient, amount, paid_at: e.ledger().timestamp() };
        e.storage().persistent().set(&key, &r);
        e.storage().persistent().extend_ttl(&key, 1_000, 10_000);
        e.events().publish((symbol_short!("paid"), request_id), r.clone());
        touch(&e);
        Ok(r)
    }
}
#[cfg(test)]
mod test;
