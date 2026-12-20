use soroban_sdk::{contracterror, contracttype, Address, BytesN};

/// 2.0 XLM in stroops (7 decimals): 1.0 base + 0.5 USDC trustline + 0.5 starter gas.
pub const STANDARD_XLM: i128 = 20_000_000;

/// 2.5 XLM in stroops (7 decimals): 1.0 base + 0.5 USDC + 0.5 EURC + 0.5 starter gas.
pub const MULTI_ASSET_XLM: i128 = 25_000_000;

/// Fixed-point 7-decimal scale (10^7) used by Stellar native XLM, USDC, and EURC.
pub const SCALE_7: i128 = 10_000_000;

/// Basis-point denominator (10,000 bps = 100%).
pub const BPS_DENOMINATOR: i128 = 10_000;

/// Default TTL extension bump for persistent entries (~30 days at ~5s ledgers).
pub const PERSISTENT_TTL_THRESHOLD: u32 = 100_000;
pub const PERSISTENT_TTL_EXTEND_TO: u32 = 518_400;

/// Default TTL extension bump for instance storage.
pub const INSTANCE_TTL_THRESHOLD: u32 = 100_000;
pub const INSTANCE_TTL_EXTEND_TO: u32 = 518_400;

/// Programmable Arrival Recipe executed atomically during `claim_and_activate`.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ArrivalRecipe {
    /// 1.0 XLM base + 0.5 XLM USDC trustline + 0.5 XLM starter gas = 2.0 XLM.
    Standard,
    /// 1.0 XLM base + 0.5 XLM USDC + 0.5 XLM EURC + 0.5 XLM starter gas = 2.5 XLM.
    MultiAsset,
}

impl ArrivalRecipe {
    /// Returns the exact XLM reserve + starter gas required (in 7-decimal stroops).
    pub fn required_xlm(self) -> i128 {
        match self {
            ArrivalRecipe::Standard => STANDARD_XLM,
            ArrivalRecipe::MultiAsset => MULTI_ASSET_XLM,
        }
    }
}

/// Lifecycle state of a landed USDC deposit.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum LandingStatus {
    Pending,
    Claimed,
    Refunded,
}

/// Record stored in the Pending Vault when USDC arrives for a recipient.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingLanding {
    pub id: u64,
    pub sender: Address,
    /// Destination `G...` address (may not exist on-chain yet).
    pub recipient: Address,
    /// 7-decimal Stellar USDC amount.
    pub amount_usdc: i128,
    /// Optional Protocol 30 CAP-84 `W...` dApp Sponsor Tank ID (`$0.00` user fee when funded).
    pub sponsor_id: Option<u64>,
    /// Ledger close timestamp in Unix seconds (`env.ledger().timestamp()`).
    pub created_at: u64,
    /// Expiry timestamp in Unix seconds after which `sender` can reclaim unclaimed USDC.
    pub expires_at: u64,
    pub status: LandingStatus,
}

/// Read-only quote returned by `quote_activation`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ActivationQuote {
    /// XLM stroops transferred to create account + trustlines + starter gas.
    pub xlm_needed: i128,
    /// Median XLM/USD price scaled to 7 decimals (`10^7`).
    pub xlm_price_usd_7: i128,
    /// Fair oracle-priced USDC cost for `xlm_needed` (7 decimals, rounded up).
    pub xlm_cost_usdc: i128,
    /// Flat protocol service fee in USDC (7 decimals; `0` when sponsored).
    pub service_fee_usdc: i128,
    /// Total USDC deducted from landing (`0` when sponsored).
    pub total_fee_usdc: i128,
    /// True if funded by a dApp's `W...` Sponsor Tank.
    pub sponsored: bool,
}

/// Global protocol configuration stored in instance storage.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolConfig {
    pub admin: Address,
    pub usdc_token: Address,
    pub eurc_token: Address,
    pub xlm_token: Address,
    /// Primary XLM/USD oracle (SEP-40 interface, e.g. Reflector Testnet).
    pub oracle_primary: Address,
    /// Secondary XLM/USD oracle (RedStone Multi-Feed when `secondary_is_redstone == true`, else SEP-40).
    pub oracle_secondary: Address,
    /// True when `oracle_secondary` uses RedStone's `read_price_data_for_feed("XLM")` interface.
    pub secondary_is_redstone: bool,
    /// Circle `CctpForwarder` contract address authorized to invoke `on_cctp_receive`.
    pub cctp_forwarder: Address,
    /// Flat service fee in 7-decimal USDC (e.g., `1_000_000` = `0.10 USDC`).
    pub service_fee_usdc: i128,
    /// Hard immutable/governance ceiling on `service_fee_usdc`.
    pub max_service_fee_usdc: i128,
    /// Maximum allowed oracle staleness in seconds (`now_sec - feed_ts_sec <= max_oracle_age_secs`).
    pub max_oracle_age_secs: u64,
    /// Maximum allowed relative spread between primary & secondary oracles in bps (e.g., `200` = `2.0%`).
    pub max_oracle_spread_bps: u32,
    /// Optional Protocol 30 CAP-87 NIST FIPS 204 `ML-DSA-65` governance public key (1,952 bytes).
    pub pq_admin_pubkey: Option<BytesN<1952>>,
    /// Monotonic nonce preventing governance replay attacks.
    pub governance_nonce: u64,
    /// Emergency pause switch.
    pub paused: bool,
}

/// Snapshot of the self-sustaining XLM-to-USDC Reserve Pool.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolStats {
    pub total_pool_xlm: i128,
    pub total_pool_usdc: i128,
    pub total_lp_shares: i128,
}

/// Contract storage key space.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    // Instance storage
    Config,
    NextLandingId,
    TotalPoolXlm,
    TotalPoolUsdc,
    TotalLpShares,
    // Persistent storage
    Landing(u64),
    LpShares(Address),
    SponsorTankXlm(u64),
}

/// Deterministic, auditable error codes for every Landpad failure mode.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum LandpadError {
    AlreadyInitialized = 1,
    Paused = 2,
    LandingNotFound = 3,
    NotPending = 4,
    InsufficientForActivation = 5,
    OracleStale = 6,
    OracleSpreadTooHigh = 7,
    OracleInvalidPrice = 8,
    InsufficientXlmPool = 9,
    InsufficientSponsorTank = 10,
    NotExpired = 11,
    InvalidPqSignature = 12,
    FeeExceedsCap = 13,
    ArithmeticOverflow = 14,
}

/// Scales a 6-decimal Circle CCTP / EVM USDC amount to 7-decimal Stellar USDC (`* 10`)
/// with strict positivity and overflow checks.
pub fn scale_cctp_to_stellar(amount_6dec: i128) -> Result<i128, LandpadError> {
    if amount_6dec <= 0 {
        return Err(LandpadError::InsufficientForActivation);
    }
    amount_6dec
        .checked_mul(10)
        .ok_or(LandpadError::ArithmeticOverflow)
}

/// Computes `ceil((a * b) / denom)` using checked `i128` arithmetic.
pub fn checked_mul_div_ceil(a: i128, b: i128, denom: i128) -> Result<i128, LandpadError> {
    if a < 0 || b < 0 || denom <= 0 {
        return Err(LandpadError::ArithmeticOverflow);
    }
    let prod = a.checked_mul(b).ok_or(LandpadError::ArithmeticOverflow)?;
    let num = prod
        .checked_add(denom - 1)
        .ok_or(LandpadError::ArithmeticOverflow)?;
    num.checked_div(denom).ok_or(LandpadError::ArithmeticOverflow)
}
