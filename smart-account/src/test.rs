use super::*;
use ed25519_dalek::{Signer,SigningKey};
use soroban_sdk::{auth::ContractContext, testutils::{Address as _,Ledger},vec,IntoVal,Symbol};
struct F {e:Env,id:Address,owner:Address,asset:Address,merchant:Address,key:SigningKey}
impl F {
 fn new()->Self{
    let e=Env::default();e.mock_all_auths();
    let owner=Address::generate(&e);let merchant=Address::generate(&e);
    let asset=e.register_stellar_asset_contract_v2(owner.clone()).address();
    let key=SigningKey::from_bytes(&[3;32]);
    let id=e.register(GuardAccount,(owner.clone(),asset.clone(),BytesN::from_array(&e,&key.verifying_key().to_bytes()),vec![&e,merchant.clone()],5_i128,10_i128));
    token::StellarAssetClient::new(&e,&asset).mint(&owner,&100);
    GuardAccountClient::new(&e,&id).deposit(&100);
    Self{e,id,owner,asset,merchant,key}
 }
 fn c(&self)->GuardAccountClient<'_>{GuardAccountClient::new(&self.e,&self.id)}
 fn context(&self,to:&Address,amount:i128)->Context{
    Context::Contract(ContractContext{contract:self.asset.clone(),fn_name:Symbol::new(&self.e,"transfer"),
      args:vec![&self.e,self.id.clone().into_val(&self.e),to.clone().into_val(&self.e),amount.into_val(&self.e)]})
 }
 fn check_with(&self,ctx:Vec<Context>,key:&SigningKey)->Result<(),Result<Error,soroban_sdk::InvokeError>>{
    let payload=BytesN::from_array(&self.e,&[1;32]);
    let sig=BytesN::from_array(&self.e,&key.sign(&payload.to_array()).to_bytes());
    self.e.try_invoke_contract_check_auth::<Error>(&self.id,&payload,sig.into_val(&self.e),&ctx)
 }
 fn check(&self,to:&Address,amount:i128)->Result<(),Result<Error,soroban_sdk::InvokeError>>{
    self.check_with(vec![&self.e,self.context(to,amount)],&self.key)
 }
}
#[test]
fn cap_and_day_rollover(){
 let f=F::new();f.e.ledger().set_timestamp(86_399);
 assert_eq!(f.check(&f.merchant,2),Ok(()));assert_eq!(f.check(&f.merchant,5),Ok(()));
 assert_eq!(f.check(&f.merchant,4),Err(Ok(Error::DailyLimit)));
 assert_eq!(f.check(&f.merchant,6),Err(Ok(Error::PerTxLimit)));
 assert_eq!(f.c().status().remaining,3);
 f.e.ledger().set_timestamp(86_400);assert_eq!(f.c().status().remaining,10);
 assert_eq!(f.check(&f.merchant,5),Ok(()));assert_eq!(f.c().status().remaining,5);
}
#[test]
fn signature_and_permissions(){
 let f=F::new();
 assert!(f.check_with(vec![&f.e,f.context(&f.merchant,2)],&SigningKey::from_bytes(&[4;32])).is_err());
 assert_eq!(f.check(&f.owner,1),Err(Ok(Error::RecipientDenied)));
 assert_eq!(f.check(&f.merchant,0),Err(Ok(Error::InvalidAmount)));
 assert_eq!(f.check_with(vec![&f.e,f.context(&f.merchant,1),f.context(&f.merchant,1)],&f.key),Err(Ok(Error::UnsupportedContext)));
 let approve=Context::Contract(ContractContext{contract:f.asset.clone(),fn_name:Symbol::new(&f.e,"approve"),args:vec![&f.e]});
 assert_eq!(f.check_with(vec![&f.e,approve],&f.key),Err(Ok(Error::UnsupportedContext)));
 let foreign=Context::Contract(ContractContext{contract:Address::generate(&f.e),fn_name:Symbol::new(&f.e,"transfer"),args:vec![&f.e]});
 assert_eq!(f.check_with(vec![&f.e,foreign],&f.key),Err(Ok(Error::UnsupportedContext)));
 assert_eq!(f.c().status().usage.spent,0);
}
#[test]
fn pause_rotate_and_owner(){
 let f=F::new();let c=f.c();assert_eq!(f.check(&f.merchant,5),Ok(()));
 c.set_paused(&true);assert_eq!(f.check(&f.merchant,1),Err(Ok(Error::Paused)));
 c.set_paused(&false);
 let new=SigningKey::from_bytes(&[8;32]);c.set_agent(&BytesN::from_array(&f.e,&new.verifying_key().to_bytes()));
 assert!(f.check(&f.merchant,1).is_err());
 assert_eq!(f.check_with(vec![&f.e,f.context(&f.merchant,1)],&new),Ok(()));
 assert_eq!(c.status().usage.spent,6);
 c.withdraw(&100);assert_eq!(c.status().balance,0);
 f.e.mock_auths(&[]);assert!(c.try_set_paused(&true).is_err());assert!(c.try_withdraw(&1).is_err());
}
