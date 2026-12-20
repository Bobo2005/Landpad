use soroban_sdk::{contractclient, contracttype, Address, Env, String, Symbol, U256};

use crate::types::{
    checked_mul_div_ceil, ActivationQuote, ArrivalRecipe, LandpadError, ProtocolConfig,
    BPS_DENOMINATOR, SCALE_7,
};

/// Maximum tolerated future clock skew (5 minutes) between an oracle's off-chain
/// wall-clock timestamp and Stellar's ledger close timestamp.
const MAX_FUTURE_SKEW_SECS: u64 = 300;

/// Threshold distinguishing Unix milliseconds (>= 10^12) from Unix seconds.
const MS_THRESHOLD: u64 = 1_000_000_000_000;

/// RedStone multi-feed XLM/USD prices use 8 decimals (verified live on Testnet).
const REDSTONE_DECIMALS: u32 = 8;

/// SEP-40 Asset enum matching Reflector Testnet & Attack Lab `mock_oracle`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 PriceData struct matching Reflector Testnet & Attack Lab `mock_oracle`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sep40PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "Sep40OracleClient")]
pub trait Sep40Oracle {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Sep40Asset) -> Option<Sep40PriceData>;
}

/// RedStone Multi-Feed Adapter PriceData struct (verified live on Testnet
/// `CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RedStonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

#[contractclient(name = "RedStoneOracleClient")]
pub trait RedStoneOracle {
    fn read_price_data_for_feed(env: Env, feed_id: String) -> RedStonePriceData;
}

/// Normalizes a Unix timestamp (seconds or milliseconds) into Unix seconds.
pub fn normalize_timestamp_secs(ts: u64) -> u64 {
    if ts >= MS_THRESHOLD {
        ts / 1_000
    } else {
        ts
    }
}

/// Scales a positive price from `decimals` to Stellar 7-decimal fixed point (`10^7`).
fn scale_price_to_7(price: i128, decimals: u32) -> Result<i128, LandpadError> {
    if price <= 0 {
        return Err(LandpadError::OracleInvalidPrice);
    }
    if decimals == 7 {
        Ok(price)
    } else if decimals > 7 {
        let diff = decimals - 7;
        let divisor = 10i128
            .checked_pow(diff)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        let scaled = price / divisor;
        if scaled <= 0 {
            return Err(LandpadError::OracleInvalidPrice);
        }
        Ok(scaled)
    } else {
        let diff = 7 - decimals;
        let factor = 10i128
            .checked_pow(diff)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        price
            .checked_mul(factor)
            .ok_or(LandpadError::ArithmeticOverflow)
    }
}

/// Safely converts a Soroban `U256` price to a positive `i128`.
fn u256_to_i128(val: &U256) -> Result<i128, LandpadError> {
    let bytes = val.to_be_bytes();
    // Upper 16 bytes must be zero for value to fit in u128, and top bit of byte 16 must be 0 for i128.
    let mut i = 0u32;
    while i < 16 {
        if bytes.get(i).unwrap_or(0) != 0 {
            return Err(LandpadError::ArithmeticOverflow);
        }
        i += 1;
    }
    let mut low: [u8; 16] = [0u8; 16];
    let mut j = 0u32;
    while j < 16 {
        low[j as usize] = bytes.get(16 + j).unwrap_or(0);
        j += 1;
    }
    let as_u128 = u128::from_be_bytes(low);
    if as_u128 == 0 || as_u128 > i128::MAX as u128 {
        return Err(LandpadError::OracleInvalidPrice);
    }
    Ok(as_u128 as i128)
}

/// Queries a SEP-40 oracle (Reflector CEX/DEX or Attack Lab `mock_oracle`) for XLM/USD.
fn fetch_sep40_xlm_usd(env: &Env, oracle_addr: &Address) -> Result<(i128, u64), LandpadError> {
    let client = Sep40OracleClient::new(env, oracle_addr);
    let decimals = client.decimals();
    let asset = Sep40Asset::Other(Symbol::new(env, "XLM"));
    let data = client
        .lastprice(&asset)
        .ok_or(LandpadError::OracleInvalidPrice)?;
    let price_7 = scale_price_to_7(data.price, decimals)?;
    let ts_secs = normalize_timestamp_secs(data.timestamp);
    Ok((price_7, ts_secs))
}

/// Queries the live RedStone Multi-Feed Testnet adapter for XLM/USD.
fn fetch_redstone_xlm_usd(env: &Env, oracle_addr: &Address) -> Result<(i128, u64), LandpadError> {
    let client = RedStoneOracleClient::new(env, oracle_addr);
    let feed_id = String::from_str(env, "XLM");
    let data = client.read_price_data_for_feed(&feed_id);
    let raw_price = u256_to_i128(&data.price)?;
    let price_7 = scale_price_to_7(raw_price, REDSTONE_DECIMALS)?;
    let ts_secs = normalize_timestamp_secs(data.package_timestamp);
    Ok((price_7, ts_secs))
}

/// Validates oracle freshness against `env.ledger().timestamp()`.
fn check_freshness(
    now_secs: u64,
    feed_ts_secs: u64,
    max_age_secs: u64,
) -> Result<(), LandpadError> {
    if feed_ts_secs > now_secs.saturating_add(MAX_FUTURE_SKEW_SECS) {
        return Err(LandpadError::OracleStale);
    }
    if now_secs > feed_ts_secs && (now_secs - feed_ts_secs) > max_age_secs {
        return Err(LandpadError::OracleStale);
    }
    Ok(())
}

/// Queries both independent oracles, enforces freshness and max spread, and returns
/// the validated median XLM/USD price in 7-decimal fixed point (`10^7`).
pub fn fetch_verified_xlm_usd_price(
    env: &Env,
    config: &ProtocolConfig,
) -> Result<i128, LandpadError> {
    let (p1, ts1) = fetch_sep40_xlm_usd(env, &config.oracle_primary)?;
    let (p2, ts2) = if config.secondary_is_redstone {
        fetch_redstone_xlm_usd(env, &config.oracle_secondary)?
    } else {
        fetch_sep40_xlm_usd(env, &config.oracle_secondary)?
    };

    let now_secs = env.ledger().timestamp();
    check_freshness(now_secs, ts1, config.max_oracle_age_secs)?;
    check_freshness(now_secs, ts2, config.max_oracle_age_secs)?;

    if p1 <= 0 || p2 <= 0 {
        return Err(LandpadError::OracleInvalidPrice);
    }

    let (p_min, p_max) = if p1 <= p2 { (p1, p2) } else { (p2, p1) };
    let diff = p_max
        .checked_sub(p_min)
        .ok_or(LandpadError::ArithmeticOverflow)?;
    let spread_bps = diff
        .checked_mul(BPS_DENOMINATOR)
        .ok_or(LandpadError::ArithmeticOverflow)?
        .checked_div(p_min)
        .ok_or(LandpadError::ArithmeticOverflow)?;

    if spread_bps > config.max_oracle_spread_bps as i128 {
        return Err(LandpadError::OracleSpreadTooHigh);
    }

    let median = p1
        .checked_add(p2)
        .ok_or(LandpadError::ArithmeticOverflow)?
        / 2;
    if median <= 0 {
        return Err(LandpadError::OracleInvalidPrice);
    }
    Ok(median)
}

/// Builds a full `ActivationQuote` for the requested `ArrivalRecipe` and optional `sponsor_id`.
pub fn compute_activation_quote(
    env: &Env,
    config: &ProtocolConfig,
    recipe: ArrivalRecipe,
    sponsor_id: Option<u64>,
) -> Result<ActivationQuote, LandpadError> {
    let xlm_needed = recipe.required_xlm();
    if sponsor_id.is_some() {
        return Ok(ActivationQuote {
            xlm_needed,
            xlm_price_usd_7: 0,
            xlm_cost_usdc: 0,
            service_fee_usdc: 0,
            total_fee_usdc: 0,
            sponsored: true,
        });
    }

    let xlm_price_usd_7 = fetch_verified_xlm_usd_price(env, config)?;
    let xlm_cost_usdc = checked_mul_div_ceil(xlm_needed, xlm_price_usd_7, SCALE_7)?;
    let total_fee_usdc = xlm_cost_usdc
        .checked_add(config.service_fee_usdc)
        .ok_or(LandpadError::ArithmeticOverflow)?;

    Ok(ActivationQuote {
        xlm_needed,
        xlm_price_usd_7,
        xlm_cost_usdc,
        service_fee_usdc: config.service_fee_usdc,
        total_fee_usdc,
        sponsored: false,
    })
}
