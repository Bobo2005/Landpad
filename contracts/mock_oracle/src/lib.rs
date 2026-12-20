#![no_std]

//! ATTACK LAB ONLY: Configurable SEP-40-compatible Testnet oracle for safe,
//! deterministic stale-feed and price-spoof fault injection.
//!
//! The main Landpad demo uses live Stellar Testnet Reflector & RedStone oracles.

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sep40PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Admin,
    Decimals,
    PriceData,
}

#[contract]
pub struct MockOracleContract;

#[contractimpl]
impl MockOracleContract {
    /// Initializes the Attack Lab mock oracle with an admin, fixed decimal count (e.g. 14),
    /// initial XLM/USD price, and timestamp (seconds or milliseconds).
    pub fn initialize(
        env: Env,
        admin: Address,
        decimals: u32,
        initial_price: i128,
        initial_timestamp: u64,
    ) {
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Decimals, &decimals);
        env.storage().instance().set(
            &DataKey::PriceData,
            &Sep40PriceData {
                price: initial_price,
                timestamp: initial_timestamp,
            },
        );
    }

    /// Updates the simulated XLM/USD price and timestamp for Attack Lab fault tests.
    pub fn set_price(env: Env, price: i128, timestamp: u64) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("not initialized");
        admin.require_auth();
        env.storage().instance().set(
            &DataKey::PriceData,
            &Sep40PriceData { price, timestamp },
        );
    }

    /// SEP-40 `decimals()` implementation.
    pub fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::Decimals)
            .unwrap_or(14)
    }

    /// SEP-40 `lastprice(asset)` implementation.
    pub fn lastprice(env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        env.storage().instance().get(&DataKey::PriceData)
    }
}
