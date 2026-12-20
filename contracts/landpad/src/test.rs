use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _, MuxedAddress as _},
    token, Address, BytesN, Env, MuxedAddress, String, U256,
};

use crate::{
    oracle::{RedStonePriceData, Sep40Asset, Sep40PriceData},
    types::{
        scale_cctp_to_stellar, ArrivalRecipe, LandingStatus, LandpadError, ProtocolConfig,
        MULTI_ASSET_XLM, STANDARD_XLM,
    },
    LandpadContract, LandpadContractClient,
};

// -----------------------------------------------------------------------------
// In-Test Oracle Mocks (SEP-40 + RedStone Multi-Feed)
// -----------------------------------------------------------------------------

#[contract]
pub struct TestSep40Oracle;

#[contractimpl]
impl TestSep40Oracle {
    pub fn set(env: Env, decimals: u32, price: i128, timestamp: u64) {
        env.storage().instance().set(&0u32, &decimals);
        env.storage()
            .instance()
            .set(&1u32, &Sep40PriceData { price, timestamp });
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&0u32).unwrap_or(14)
    }

    pub fn lastprice(env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        env.storage().instance().get(&1u32)
    }
}

#[contract]
pub struct TestRedStoneOracle;

#[contractimpl]
impl TestRedStoneOracle {
    pub fn set(env: Env, price_8dec: u128, package_timestamp_ms: u64) {
        let data = RedStonePriceData {
            package_timestamp: package_timestamp_ms,
            price: U256::from_u128(&env, price_8dec),
            write_timestamp: package_timestamp_ms + 10_000,
        };
        env.storage().instance().set(&0u32, &data);
    }

    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        env.storage().instance().get(&0u32).unwrap()
    }
}

// -----------------------------------------------------------------------------
// Reusable Test Fixture
// -----------------------------------------------------------------------------

#[allow(dead_code)]
pub struct Fixture<'a> {
    pub env: Env,
    pub admin: Address,
    pub cctp_forwarder: Address,
    pub xlm_id: Address,
    pub usdc_id: Address,
    pub eurc_id: Address,
    pub oracle_primary_id: Address,
    pub oracle_secondary_id: Address,
    pub landpad_id: Address,
    pub client: LandpadContractClient<'a>,
}

impl<'a> Fixture<'a> {
    pub fn setup(env: &'a Env, secondary_is_redstone: bool) -> Fixture<'a> {
        env.mock_all_auths();
        env.ledger().set_timestamp(1_797_658_000);

        let admin = Address::generate(env);
        let cctp_forwarder = Address::generate(env);

        let xlm_sac = env.register_stellar_asset_contract_v2(admin.clone());
        let usdc_sac = env.register_stellar_asset_contract_v2(admin.clone());
        let eurc_sac = env.register_stellar_asset_contract_v2(admin.clone());

        let oracle_primary_id = env.register(TestSep40Oracle, ());
        let primary_client = TestSep40OracleClient::new(env, &oracle_primary_id);
        // $0.12000000 at 14 decimals, Unix seconds
        primary_client.set(&14, &12_000_000_000_000i128, &1_797_657_990);

        let oracle_secondary_id = if secondary_is_redstone {
            let id = env.register(TestRedStoneOracle, ());
            let rs_client = TestRedStoneOracleClient::new(env, &id);
            // $0.12000000 at 8 decimals, Unix milliseconds
            rs_client.set(&12_000_000u128, &1_797_657_980_000);
            id
        } else {
            let id = env.register(TestSep40Oracle, ());
            let sec_client = TestSep40OracleClient::new(env, &id);
            sec_client.set(&14, &12_000_000_000_000i128, &1_797_657_990);
            id
        };

        let landpad_id = env.register(LandpadContract, ());
        let client = LandpadContractClient::new(env, &landpad_id);

        let config = ProtocolConfig {
            admin: admin.clone(),
            usdc_token: usdc_sac.address(),
            eurc_token: eurc_sac.address(),
            xlm_token: xlm_sac.address(),
            oracle_primary: oracle_primary_id.clone(),
            oracle_secondary: oracle_secondary_id.clone(),
            secondary_is_redstone,
            cctp_forwarder: cctp_forwarder.clone(),
            service_fee_usdc: 1_000_000,     // 0.10 USDC (7 decimals)
            max_service_fee_usdc: 5_000_000, // 0.50 USDC ceiling
            max_oracle_age_secs: 3_600,
            max_oracle_spread_bps: 200, // 2.0%
            pq_admin_pubkey: None,
            governance_nonce: 0,
            paused: false,
        };
        client.initialize(&config);

        Fixture {
            env: env.clone(),
            admin,
            cctp_forwarder,
            xlm_id: xlm_sac.address(),
            usdc_id: usdc_sac.address(),
            eurc_id: eurc_sac.address(),
            oracle_primary_id,
            oracle_secondary_id,
            landpad_id,
            client,
        }
    }

    pub fn mint_xlm(&self, to: &Address, amount: i128) {
        token::StellarAssetClient::new(&self.env, &self.xlm_id).mint(to, &amount);
    }

    pub fn mint_usdc(&self, to: &Address, amount: i128) {
        token::StellarAssetClient::new(&self.env, &self.usdc_id).mint(to, &amount);
    }

    pub fn xlm_balance(&self, addr: &Address) -> i128 {
        token::Client::new(&self.env, &self.xlm_id).balance(addr)
    }

    pub fn usdc_balance(&self, addr: &Address) -> i128 {
        token::Client::new(&self.env, &self.usdc_id).balance(addr)
    }
}

// -----------------------------------------------------------------------------
// Phase 7: Happy-Path & Precision Unit Tests
// -----------------------------------------------------------------------------

#[test]
fn test_standard_recipe_activation_with_live_redstone_interface() {
    let env = Env::default();
    let fx = Fixture::setup(&env, true);

    // Seed XLM Reserve Pool with 50 XLM
    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 500_000_000);
    fx.client.deposit_xlm_pool(&lp, &500_000_000);

    // Sender lands 100 USDC for brand-new 0-XLM recipient
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 1_000_000_000); // 100.0000000 USDC

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &1_000_000_000, &None, &3_600);
    assert_eq!(landing_id, 1);

    // Verify quote: 2.0 XLM @ $0.12 = $0.24 (2_400_000) + $0.10 (1_000_000) = $0.34 (3_400_000)
    let quote = fx.client.quote_activation(&ArrivalRecipe::Standard, &None);
    assert_eq!(quote.xlm_needed, STANDARD_XLM);
    assert_eq!(quote.xlm_price_usd_7, 1_200_000);
    assert_eq!(quote.xlm_cost_usdc, 2_400_000);
    assert_eq!(quote.service_fee_usdc, 1_000_000);
    assert_eq!(quote.total_fee_usdc, 3_400_000);
    assert!(!quote.sponsored);

    // Atomic 1-tx claim & activate
    let net_usdc = fx
        .client
        .claim_and_activate(&landing_id, &ArrivalRecipe::Standard);
    assert_eq!(net_usdc, 996_600_000); // 99.66 USDC

    assert_eq!(fx.xlm_balance(&recipient), STANDARD_XLM);
    assert_eq!(fx.usdc_balance(&recipient), 996_600_000);

    let stats = fx.client.get_pool_stats();
    assert_eq!(stats.total_pool_xlm, 500_000_000 - STANDARD_XLM);
    assert_eq!(stats.total_pool_usdc, 3_400_000);

    let landing = fx.client.get_landing(&landing_id);
    assert_eq!(landing.status, LandingStatus::Claimed);
}

#[test]
fn test_multi_asset_recipe_activation() {
    let env = Env::default();
    let fx = Fixture::setup(&env, true);

    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 500_000_000);
    fx.client.deposit_xlm_pool(&lp, &500_000_000);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 1_000_000_000);

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &1_000_000_000, &None, &0);

    // 2.5 XLM @ $0.12 = $0.30 (3_000_000) + $0.10 (1_000_000) = $0.40 (4_000_000)
    let net_usdc = fx
        .client
        .claim_and_activate(&landing_id, &ArrivalRecipe::MultiAsset);
    assert_eq!(net_usdc, 996_000_000);
    assert_eq!(fx.xlm_balance(&recipient), MULTI_ASSET_XLM);
    assert_eq!(fx.usdc_balance(&recipient), 996_000_000);
}

#[test]
fn test_sponsor_tank_zero_fee_with_cap84_muxed_address() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    // dApp funds Sponsor Tank #42 via Protocol 30 CAP-84 W... MuxedAddress
    let sponsor = Address::generate(&env);
    fx.mint_xlm(&sponsor, 100_000_000); // 10 XLM
    let muxed_tank = MuxedAddress::new(fx.landpad_id.clone(), 42u64);
    let new_bal = fx
        .client
        .fund_sponsor_tank_muxed(&sponsor, &muxed_tank, &100_000_000);
    assert_eq!(new_bal, 100_000_000);
    assert_eq!(fx.client.get_sponsor_tank(&42), 100_000_000);

    // Quote for sponsored landing must be $0.00
    let quote = fx
        .client
        .quote_activation(&ArrivalRecipe::Standard, &Some(42));
    assert!(quote.sponsored);
    assert_eq!(quote.total_fee_usdc, 0);

    // Land 50 USDC referencing sponsor_id = 42
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 500_000_000);
    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &500_000_000, &Some(42), &3_600);

    // Recipient gets 100% USDC + 2.0 XLM; Reserve Pool stays 0
    let net_usdc = fx
        .client
        .claim_and_activate(&landing_id, &ArrivalRecipe::Standard);
    assert_eq!(net_usdc, 500_000_000);
    assert_eq!(fx.usdc_balance(&recipient), 500_000_000);
    assert_eq!(fx.xlm_balance(&recipient), STANDARD_XLM);
    assert_eq!(fx.client.get_sponsor_tank(&42), 100_000_000 - STANDARD_XLM);
    assert_eq!(fx.client.get_pool_stats().total_pool_usdc, 0);
}

#[test]
fn test_claim_direct_already_active_zero_fee() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 250_000_000); // 25 USDC

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &250_000_000, &None, &3_600);

    let delivered = fx.client.claim_direct(&landing_id);
    assert_eq!(delivered, 250_000_000);
    assert_eq!(fx.usdc_balance(&recipient), 250_000_000);
    assert_eq!(fx.xlm_balance(&recipient), 0);
    assert_eq!(
        fx.client.get_landing(&landing_id).status,
        LandingStatus::Claimed
    );
}

#[test]
fn test_cctp_6_to_7_decimal_scaling_and_overflow() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    // Unit-check scaling helper directly
    assert_eq!(scale_cctp_to_stellar(100_000_000), Ok(1_000_000_000));
    assert_eq!(
        scale_cctp_to_stellar(0),
        Err(LandpadError::InsufficientForActivation)
    );
    assert_eq!(
        scale_cctp_to_stellar(-5),
        Err(LandpadError::InsufficientForActivation)
    );
    assert_eq!(
        scale_cctp_to_stellar(i128::MAX),
        Err(LandpadError::ArithmeticOverflow)
    );

    // End-to-end on_cctp_receive: 100.000000 USDC (6 dec) -> 100.0000000 USDC (7 dec)
    let recipient = Address::generate(&env);
    fx.mint_usdc(&fx.cctp_forwarder, 1_000_000_000);
    let landing_id = fx
        .client
        .on_cctp_receive(&recipient, &100_000_000, &None);
    let landing = fx.client.get_landing(&landing_id);
    assert_eq!(landing.amount_usdc, 1_000_000_000);
    assert_eq!(landing.sender, fx.cctp_forwarder);
    assert_eq!(landing.status, LandingStatus::Pending);
}

#[test]
fn test_lp_reserve_pool_multi_lp_proportional_withdraw() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    // LP1 deposits 60 XLM, LP2 deposits 40 XLM (60% / 40% share split)
    let lp1 = Address::generate(&env);
    let lp2 = Address::generate(&env);
    fx.mint_xlm(&lp1, 600_000_000);
    fx.mint_xlm(&lp2, 400_000_000);

    let s1 = fx.client.deposit_xlm_pool(&lp1, &600_000_000);
    let s2 = fx.client.deposit_xlm_pool(&lp2, &400_000_000);
    assert_eq!(s1, 600_000_000);
    assert_eq!(s2, 400_000_000);

    // Execute 1 Standard activation: 2.0 XLM out, 0.34 USDC (3_400_000) in
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 100_000_000);
    let id = fx
        .client
        .land_usdc(&sender, &recipient, &100_000_000, &None, &3_600);
    fx.client.claim_and_activate(&id, &ArrivalRecipe::Standard);

    // LP1 withdraws 60% of 98 XLM (58.8 XLM) and 60% of 0.34 USDC (0.204 USDC)
    let (xlm1, usdc1) = fx.client.withdraw_lp(&lp1);
    assert_eq!(xlm1, 588_000_000);
    assert_eq!(usdc1, 2_040_000);
    assert_eq!(fx.xlm_balance(&lp1), 588_000_000);
    assert_eq!(fx.usdc_balance(&lp1), 2_040_000);

    // LP2 withdraws remaining 40% (39.2 XLM and 0.136 USDC)
    let (xlm2, usdc2) = fx.client.withdraw_lp(&lp2);
    assert_eq!(xlm2, 392_000_000);
    assert_eq!(usdc2, 1_360_000);
    assert_eq!(fx.xlm_balance(&lp2), 392_000_000);
    assert_eq!(fx.usdc_balance(&lp2), 1_360_000);

    let stats = fx.client.get_pool_stats();
    assert_eq!(stats.total_pool_xlm, 0);
    assert_eq!(stats.total_pool_usdc, 0);
    assert_eq!(stats.total_lp_shares, 0);
}

#[test]
fn test_refund_expired_before_and_after_expiry() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 200_000_000);

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &200_000_000, &None, &600);

    // Attempting refund before expiry fails with NotExpired
    let err = fx.client.try_refund_expired(&landing_id).unwrap_err();
    assert_eq!(err.unwrap(), LandpadError::NotExpired);

    // Advance ledger timestamp past expires_at
    let landing = fx.client.get_landing(&landing_id);
    env.ledger().set_timestamp(landing.expires_at + 1);

    let refunded = fx.client.refund_expired(&landing_id);
    assert_eq!(refunded, 200_000_000);
    assert_eq!(fx.usdc_balance(&sender), 200_000_000);
    assert_eq!(
        fx.client.get_landing(&landing_id).status,
        LandingStatus::Refunded
    );
}

// -----------------------------------------------------------------------------
// Phase 8: 6 Adversarial & Edge-Case Tests (Attack Lab)
// -----------------------------------------------------------------------------

#[test]
fn test_attack_1_dust_deposit_trap_preserves_refund() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 500_000_000);
    fx.client.deposit_xlm_pool(&lp, &500_000_000);

    // Send 0.05 USDC (500_000) — below the $0.34 (3_400_000) activation fee
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 500_000);

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &500_000, &None, &600);

    // Activation cleanly rejects with InsufficientForActivation
    let err = fx
        .client
        .try_claim_and_activate(&landing_id, &ArrivalRecipe::Standard)
        .unwrap_err();
    assert_eq!(err.unwrap(), LandpadError::InsufficientForActivation);

    // PendingLanding MUST remain Pending (zero trapped funds)
    let landing = fx.client.get_landing(&landing_id);
    assert_eq!(landing.status, LandingStatus::Pending);

    // Sender reclaims 100% after expiry
    env.ledger().set_timestamp(landing.expires_at + 1);
    let refunded = fx.client.refund_expired(&landing_id);
    assert_eq!(refunded, 500_000);
    assert_eq!(fx.usdc_balance(&sender), 500_000);
}

#[test]
fn test_attack_2_already_active_no_double_charge() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 500_000_000);
    fx.client.deposit_xlm_pool(&lp, &500_000_000);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 400_000_000); // 40 USDC

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &400_000_000, &None, &3_600);

    // Already-active recipient uses claim_direct -> 100% USDC, $0.00 fee, pool untouched
    let delivered = fx.client.claim_direct(&landing_id);
    assert_eq!(delivered, 400_000_000);
    assert_eq!(fx.usdc_balance(&recipient), 400_000_000);
    let stats = fx.client.get_pool_stats();
    assert_eq!(stats.total_pool_xlm, 500_000_000);
    assert_eq!(stats.total_pool_usdc, 0);
}

#[test]
fn test_attack_3_single_oracle_spoof_and_stale_feed() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 500_000_000);
    fx.client.deposit_xlm_pool(&lp, &500_000_000);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 500_000_000);
    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &500_000_000, &None, &3_600);

    let primary = TestSep40OracleClient::new(&env, &fx.oracle_primary_id);

    // 3a) Spoof Attack: Feed 1 reports $0.02 while Feed 2 reports $0.12 (500% spread > 2% cap)
    primary.set(&14, &2_000_000_000_000i128, &1_797_657_990);
    let spread_err = fx
        .client
        .try_claim_and_activate(&landing_id, &ArrivalRecipe::Standard)
        .unwrap_err();
    assert_eq!(spread_err.unwrap(), LandpadError::OracleSpreadTooHigh);

    // 3b) Stale Feed Attack: Feed 1 price is $0.12 but timestamp is older than max_oracle_age_secs (3600s)
    primary.set(&14, &12_000_000_000_000i128, &1_797_653_000);
    let stale_err = fx
        .client
        .try_quote_activation(&ArrivalRecipe::Standard, &None)
        .unwrap_err();
    assert_eq!(stale_err.unwrap(), LandpadError::OracleStale);

    // 3c) Invalid Price Attack: Feed 1 reports 0
    primary.set(&14, &0i128, &1_797_657_990);
    let invalid_err = fx
        .client
        .try_quote_activation(&ArrivalRecipe::Standard, &None)
        .unwrap_err();
    assert_eq!(invalid_err.unwrap(), LandpadError::OracleInvalidPrice);
}

#[test]
fn test_attack_4_empty_xlm_reserve_pool_graceful_fallback() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    // Seed pool with only 1.0 XLM (< 2.0 XLM needed for Standard)
    let lp = Address::generate(&env);
    fx.mint_xlm(&lp, 10_000_000);
    fx.client.deposit_xlm_pool(&lp, &10_000_000);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 500_000_000);
    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &500_000_000, &None, &3_600);

    // Activation fails cleanly with InsufficientXlmPool
    let err = fx
        .client
        .try_claim_and_activate(&landing_id, &ArrivalRecipe::Standard)
        .unwrap_err();
    assert_eq!(err.unwrap(), LandpadError::InsufficientXlmPool);

    // Funds are NOT trapped: still Pending and claimable via claim_direct
    assert_eq!(
        fx.client.get_landing(&landing_id).status,
        LandingStatus::Pending
    );
    let recovered = fx.client.claim_direct(&landing_id);
    assert_eq!(recovered, 500_000_000);
    assert_eq!(fx.usdc_balance(&recipient), 500_000_000);
}

#[test]
fn test_attack_5_replay_and_unauthorized_claim() {
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    fx.mint_usdc(&sender, 300_000_000);

    let landing_id = fx
        .client
        .land_usdc(&sender, &recipient, &300_000_000, &None, &3_600);

    // 5a) Unauthorized claim: clear mocked auths -> recipient.require_auth() MUST reject
    env.set_auths(&[]);
    let unauth_res = fx.client.try_claim_direct(&landing_id);
    assert!(unauth_res.is_err());

    // 5b) Valid recipient claims once, then replay MUST fail with NotPending
    env.mock_all_auths();
    let delivered = fx.client.claim_direct(&landing_id);
    assert_eq!(delivered, 300_000_000);

    let replay_direct = fx.client.try_claim_direct(&landing_id).unwrap_err();
    assert_eq!(replay_direct.unwrap(), LandpadError::NotPending);

    let replay_activate = fx
        .client
        .try_claim_and_activate(&landing_id, &ArrivalRecipe::Standard)
        .unwrap_err();
    assert_eq!(replay_activate.unwrap(), LandpadError::NotPending);
}

#[test]
fn test_attack_6_unauthorized_fee_hike_and_pq_governance_gate() {
    // 6a) Standard admin mode: FeeExceedsCap enforced; valid update increments nonce
    let env = Env::default();
    let fx = Fixture::setup(&env, false);

    let cap_err = fx
        .client
        .try_update_config_admin(&6_000_000, &3_600, &200, &false)
        .unwrap_err();
    assert_eq!(cap_err.unwrap(), LandpadError::FeeExceedsCap);

    fx.client
        .update_config_admin(&2_000_000, &1_800, &150, &false);
    let updated = fx.client.get_config();
    assert_eq!(updated.service_fee_usdc, 2_000_000);
    assert_eq!(updated.governance_nonce, 1);

    // 6b) Post-Quantum ML-DSA-65 (CAP-87) gate active:
    // Classical admin bypass is rejected with InvalidPqSignature,
    // fee hike > cap is rejected with FeeExceedsCap,
    // and forged/1-bit-flipped ML-DSA-65 signature traps in host ml_dsa_65_verify.
    let env_pq = Env::default();
    env_pq.mock_all_auths();
    env_pq.ledger().set_timestamp(1_797_658_000);

    let admin = Address::generate(&env_pq);
    let dummy = Address::generate(&env_pq);
    let landpad_pq_id = env_pq.register(LandpadContract, ());
    let pq_client = LandpadContractClient::new(&env_pq, &landpad_pq_id);

    pq_client.initialize(&ProtocolConfig {
        admin: admin.clone(),
        usdc_token: dummy.clone(),
        eurc_token: dummy.clone(),
        xlm_token: dummy.clone(),
        oracle_primary: dummy.clone(),
        oracle_secondary: dummy.clone(),
        secondary_is_redstone: false,
        cctp_forwarder: dummy.clone(),
        service_fee_usdc: 1_000_000,
        max_service_fee_usdc: 5_000_000,
        max_oracle_age_secs: 3_600,
        max_oracle_spread_bps: 200,
        pq_admin_pubkey: Some(BytesN::from_array(&env_pq, &[7u8; 1952])),
        governance_nonce: 0,
        paused: false,
    });

    // Classical key CANNOT bypass active PQ gate
    let bypass_err = pq_client
        .try_update_config_admin(&2_000_000, &3_600, &200, &false)
        .unwrap_err();
    assert_eq!(bypass_err.unwrap(), LandpadError::InvalidPqSignature);

    // Fee cap checked even on PQ path
    let forged_sig = BytesN::from_array(&env_pq, &[3u8; 3309]);
    let pq_cap_err = pq_client
        .try_update_config_pq(&9_000_000, &3_600, &200, &false, &forged_sig)
        .unwrap_err();
    assert_eq!(pq_cap_err.unwrap(), LandpadError::FeeExceedsCap);

    // Forged / corrupted ML-DSA-65 signature is rejected on-chain by Protocol 30 ml_dsa_65_verify
    let pq_sig_res = pq_client.try_update_config_pq(&2_000_000, &3_600, &200, &false, &forged_sig);
    assert!(pq_sig_res.is_err());
}
