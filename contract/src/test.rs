use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger}, vec};

struct Fixture { e: Env, id: Address, owner: Address, agent: Address, merchant: Address, asset: Address }
impl Fixture {
    fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        let owner = Address::generate(&e);
        let agent = Address::generate(&e);
        let merchant = Address::generate(&e);
        let asset = e.register_stellar_asset_contract_v2(owner.clone()).address();
        token::StellarAssetClient::new(&e, &asset).mint(&owner, &100);
        let id = e.register(AgentGuard, (owner.clone(), asset.clone(), agent.clone(), vec![&e, merchant.clone()], 5_i128, 10_i128));
        AgentGuardClient::new(&e, &id).deposit(&100);
        Self { e, id, owner, agent, merchant, asset }
    }
    fn c(&self) -> AgentGuardClient<'_> { AgentGuardClient::new(&self.e, &self.id) }
    fn key(&self, x: u8) -> BytesN<32> { BytesN::from_array(&self.e, &[x;32]) }
    fn balance(&self, address: &Address) -> i128 { token::Client::new(&self.e,&self.asset).balance(address) }
}
#[test]
fn payment_and_limits() {
    let f = Fixture::new(); let c = f.c();
    c.pay(&f.key(1), &f.merchant, &2);
    c.pay(&f.key(2), &f.merchant, &5);
    assert_eq!(c.try_pay(&f.key(3), &f.merchant, &4), Err(Ok(Error::DailyLimit)));
    assert_eq!(c.try_pay(&f.key(4), &f.merchant, &6), Err(Ok(Error::PerTxLimit)));
    assert_eq!(c.status().remaining, 3);
    assert_eq!(f.balance(&f.merchant), 7);
    assert_eq!(f.balance(&f.id), 93);
    assert_eq!(c.receipt(&f.key(1)).unwrap().amount, 2);
}
#[test]
fn daily_reset_without_scheduler() {
    let f=Fixture::new(); let c=f.c();
    f.e.ledger().set_timestamp(86_399);
    c.pay(&f.key(1), &f.merchant,&5); c.pay(&f.key(2), &f.merchant,&5);
    f.e.ledger().set_timestamp(86_400);
    assert_eq!(c.status().remaining, 10);
    c.pay(&f.key(3), &f.merchant,&5);
    assert_eq!(c.status().usage.spent,5);
}
#[test]
fn replay_recipient_pause_and_withdrawal() {
    let f=Fixture::new(); let c=f.c();
    c.pay(&f.key(1), &f.merchant,&2);
    assert_eq!(c.try_pay(&f.key(1),&f.merchant,&2),Err(Ok(Error::DuplicateRequest)));
    assert_eq!(c.try_pay(&f.key(2),&f.agent,&1),Err(Ok(Error::RecipientDenied)));
    assert_eq!(c.try_pay(&f.key(2),&f.merchant,&0),Err(Ok(Error::InvalidAmount)));
    c.set_paused(&true);
    assert_eq!(c.try_pay(&f.key(2),&f.merchant,&1),Err(Ok(Error::Paused)));
    c.withdraw(&98);
    assert_eq!(f.balance(&f.owner),98);
}
#[test]
fn policy_change_does_not_reset_usage() {
    let f=Fixture::new(); let c=f.c();
    c.pay(&f.key(1),&f.merchant,&5);
    c.set_policy(&vec![&f.e,f.merchant.clone()],&3,&4);
    assert_eq!(c.status().remaining,0);
    c.set_agent(&Address::generate(&f.e));
    assert_eq!(c.status().usage.spent,5);
}
#[test]
fn rejects_missing_agent_or_owner_authorization() {
    let f=Fixture::new(); let c=f.c();
    f.e.mock_auths(&[]);
    assert!(c.try_pay(&f.key(1),&f.merchant,&1).is_err());
    assert!(c.try_withdraw(&1).is_err());
    assert!(c.try_set_paused(&true).is_err());
    assert!(c.try_set_agent(&Address::generate(&f.e)).is_err());
}
