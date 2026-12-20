#![no_std]

pub mod oracle;
pub mod pq_auth;
pub mod types;

#[cfg(test)]
mod test;

use oracle::compute_activation_quote;
use pq_auth::verify_pq_governance_sig;
use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, MuxedAddress};
use types::{
    scale_cctp_to_stellar, ActivationQuote, ArrivalRecipe, DataKey, LandingStatus, LandpadError,
    PendingLanding, PoolStats, ProtocolConfig, INSTANCE_TTL_EXTEND_TO, INSTANCE_TTL_THRESHOLD,
    PERSISTENT_TTL_EXTEND_TO, PERSISTENT_TTL_THRESHOLD,
};

/// Default landing expiry window (7 days in seconds) when `ttl_secs == 0` or via CCTP hook.
pub const DEFAULT_LANDING_TTL_SECS: u64 = 604_800;

#[contract]
pub struct LandpadContract;

impl LandpadContract {
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
    }

    fn load_config(env: &Env) -> Result<ProtocolConfig, LandpadError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(LandpadError::LandingNotFound)
    }

    fn next_landing_id(env: &Env) -> Result<u64, LandpadError> {
        let current: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextLandingId)
            .unwrap_or(1);
        let next = current
            .checked_add(1)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        env.storage().instance().set(&DataKey::NextLandingId, &next);
        Ok(current)
    }

    fn store_pending_landing(
        env: &Env,
        sender: Address,
        recipient: Address,
        amount_usdc: i128,
        sponsor_id: Option<u64>,
        ttl_secs: u64,
    ) -> Result<u64, LandpadError> {
        let id = Self::next_landing_id(env)?;
        let created_at = env.ledger().timestamp();
        let effective_ttl = if ttl_secs == 0 {
            DEFAULT_LANDING_TTL_SECS
        } else {
            ttl_secs
        };
        let expires_at = created_at
            .checked_add(effective_ttl)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        let landing = PendingLanding {
            id,
            sender,
            recipient,
            amount_usdc,
            sponsor_id,
            created_at,
            expires_at,
            status: LandingStatus::Pending,
        };

        let key = DataKey::Landing(id);
        env.storage().persistent().set(&key, &landing);
        env.storage().persistent().extend_ttl(
            &key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );
        Self::bump_instance(env);
        Ok(id)
    }

    fn apply_config_update(
        env: &Env,
        mut config: ProtocolConfig,
        new_fee: i128,
        new_max_age_secs: u64,
        new_spread_bps: u32,
        paused: bool,
    ) -> Result<(), LandpadError> {
        if new_fee < 0 || new_max_age_secs == 0 || new_spread_bps == 0 {
            return Err(LandpadError::ArithmeticOverflow);
        }
        if new_fee > config.max_service_fee_usdc {
            return Err(LandpadError::FeeExceedsCap);
        }
        config.service_fee_usdc = new_fee;
        config.max_oracle_age_secs = new_max_age_secs;
        config.max_oracle_spread_bps = new_spread_bps;
        config.paused = paused;
        config.governance_nonce = config
            .governance_nonce
            .checked_add(1)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        env.storage().instance().set(&DataKey::Config, &config);
        Self::bump_instance(env);
        Ok(())
    }
}

#[contractimpl]
impl LandpadContract {
    /// One-time protocol initialization. Sets token SACs, live/mock oracle addresses,
    /// Circle CCTP forwarder, fee bounds, and optional CAP-87 ML-DSA-65 admin pubkey.
    pub fn initialize(env: Env, config: ProtocolConfig) -> Result<(), LandpadError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(LandpadError::AlreadyInitialized);
        }
        if config.service_fee_usdc < 0
            || config.max_service_fee_usdc < 0
            || config.max_oracle_age_secs == 0
            || config.max_oracle_spread_bps == 0
        {
            return Err(LandpadError::ArithmeticOverflow);
        }
        if config.service_fee_usdc > config.max_service_fee_usdc {
            return Err(LandpadError::FeeExceedsCap);
        }

        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::NextLandingId, &1u64);
        env.storage()
            .instance()
            .set(&DataKey::TotalPoolXlm, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::TotalPoolUsdc, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::TotalLpShares, &0i128);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Direct Stellar USDC landing into the Pending Vault.
    /// Never fails even if `recipient` does not exist on-chain yet (`0 XLM`, `404`).
    pub fn land_usdc(
        env: Env,
        sender: Address,
        recipient: Address,
        amount_usdc: i128,
        sponsor_id: Option<u64>,
        ttl_secs: u64,
    ) -> Result<u64, LandpadError> {
        let config = Self::load_config(&env)?;
        if config.paused {
            return Err(LandpadError::Paused);
        }
        sender.require_auth();
        if amount_usdc <= 0 {
            return Err(LandpadError::InsufficientForActivation);
        }

        let usdc = token::Client::new(&env, &config.usdc_token);
        usdc.transfer(&sender, &env.current_contract_address(), &amount_usdc);

        Self::store_pending_landing(&env, sender, recipient, amount_usdc, sponsor_id, ttl_secs)
    }

    /// Circle CCTP `CctpForwarder` hook entrypoint (Domain 27).
    /// Scales 6-decimal EVM/CCTP USDC to 7-decimal Stellar USDC (`* 10`) safely and
    /// lands funds in the Pending Vault without requiring recipient auth or an existing account.
    pub fn on_cctp_receive(
        env: Env,
        recipient: Address,
        amount_6dec: i128,
        sponsor_id: Option<u64>,
    ) -> Result<u64, LandpadError> {
        let config = Self::load_config(&env)?;
        if config.paused {
            return Err(LandpadError::Paused);
        }
        config.cctp_forwarder.require_auth();

        let amount_usdc = scale_cctp_to_stellar(amount_6dec)?;
        let usdc = token::Client::new(&env, &config.usdc_token);
        usdc.transfer(
            &config.cctp_forwarder,
            &env.current_contract_address(),
            &amount_usdc,
        );

        Self::store_pending_landing(
            &env,
            config.cctp_forwarder,
            recipient,
            amount_usdc,
            sponsor_id,
            DEFAULT_LANDING_TTL_SECS,
        )
    }

    /// Atomic 1-tx activation for brand-new `0 XLM` Stellar accounts (`CAP-0073`):
    /// 1. Pulls `2.0 XLM` (`Standard`) or `2.5 XLM` (`MultiAsset`) from a dApp's `W...` Sponsor Tank
    ///    (`$0.00` fee) or from the Self-Sustaining XLM Reserve Pool (multi-oracle priced).
    /// 2. Transfers XLM to `recipient` (auto-creating the on-chain `G...` account via CAP-0073).
    /// 3. Opens the `USDC` trustline (and `EURC` trustline for `MultiAsset`) via CAP-0073.
    /// 4. Delivers net USDC directly to the newly activated wallet.
    pub fn claim_and_activate(
        env: Env,
        landing_id: u64,
        recipe: ArrivalRecipe,
    ) -> Result<i128, LandpadError> {
        let config = Self::load_config(&env)?;
        if config.paused {
            return Err(LandpadError::Paused);
        }

        let key = DataKey::Landing(landing_id);
        let mut landing: PendingLanding = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(LandpadError::LandingNotFound)?;

        if landing.status != LandingStatus::Pending {
            return Err(LandpadError::NotPending);
        }

        let required_xlm = recipe.required_xlm();
        let total_fee_usdc: i128;

        if let Some(sponsor_id) = landing.sponsor_id {
            let tank_key = DataKey::SponsorTankXlm(sponsor_id);
            let tank_bal: i128 = env.storage().persistent().get(&tank_key).unwrap_or(0);
            if tank_bal < required_xlm {
                return Err(LandpadError::InsufficientSponsorTank);
            }
            let new_tank_bal = tank_bal
                .checked_sub(required_xlm)
                .ok_or(LandpadError::ArithmeticOverflow)?;
            env.storage().persistent().set(&tank_key, &new_tank_bal);
            env.storage().persistent().extend_ttl(
                &tank_key,
                PERSISTENT_TTL_THRESHOLD,
                PERSISTENT_TTL_EXTEND_TO,
            );
            total_fee_usdc = 0;
        } else {
            let quote = compute_activation_quote(&env, &config, recipe, None)?;
            if landing.amount_usdc < quote.total_fee_usdc {
                return Err(LandpadError::InsufficientForActivation);
            }
            let pool_xlm: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalPoolXlm)
                .unwrap_or(0);
            if pool_xlm < required_xlm {
                return Err(LandpadError::InsufficientXlmPool);
            }
            let pool_usdc: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalPoolUsdc)
                .unwrap_or(0);

            let new_pool_xlm = pool_xlm
                .checked_sub(required_xlm)
                .ok_or(LandpadError::ArithmeticOverflow)?;
            let new_pool_usdc = pool_usdc
                .checked_add(quote.total_fee_usdc)
                .ok_or(LandpadError::ArithmeticOverflow)?;

            env.storage()
                .instance()
                .set(&DataKey::TotalPoolXlm, &new_pool_xlm);
            env.storage()
                .instance()
                .set(&DataKey::TotalPoolUsdc, &new_pool_usdc);
            total_fee_usdc = quote.total_fee_usdc;
        }

        let net_usdc = landing
            .amount_usdc
            .checked_sub(total_fee_usdc)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        // Checks-Effects-Interactions: mark Claimed BEFORE external transfers.
        let recipient = landing.recipient.clone();
        landing.status = LandingStatus::Claimed;
        env.storage().persistent().set(&key, &landing);
        env.storage().persistent().extend_ttl(
            &key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );
        Self::bump_instance(&env);

        let contract = env.current_contract_address();

        // 1) CAP-0073: Transfer >= 1.0 XLM FIRST so the brand-new G... AccountEntry exists
        //    in ledger storage within this atomic tx before Ed25519 account auth is verified.
        //    If recipient.require_auth() fails in step 2, the entire tx traps & rolls back this XLM transfer.
        let xlm_client = token::Client::new(&env, &config.xlm_token);
        xlm_client.transfer(&contract, &recipient, &required_xlm);

        // 2) Verify recipient authorization against the now-live AccountEntry.
        recipient.require_auth();

        // 3) CAP-0073: Open USDC trustline atomically (authorized by recipient).
        let usdc_sac = token::StellarAssetClient::new(&env, &config.usdc_token);
        usdc_sac.trust(&recipient);

        // 4) CAP-0073: Open EURC trustline for MultiAsset Arrival Recipe.
        if recipe == ArrivalRecipe::MultiAsset {
            let eurc_sac = token::StellarAssetClient::new(&env, &config.eurc_token);
            eurc_sac.trust(&recipient);
        }

        // 5) Deliver net USDC to the newly activated account.
        if net_usdc > 0 {
            let usdc_client = token::Client::new(&env, &config.usdc_token);
            usdc_client.transfer(&contract, &recipient, &net_usdc);
        }

        Ok(net_usdc)
    }

    /// Already-active fast-path (`$0.00` activation fee).
    /// Delivers 100% of pending USDC to a recipient whose account and USDC trustline already exist.
    /// Remains callable even if the protocol is paused so user funds are never trapped.
    pub fn claim_direct(env: Env, landing_id: u64) -> Result<i128, LandpadError> {
        let config = Self::load_config(&env)?;
        let key = DataKey::Landing(landing_id);
        let mut landing: PendingLanding = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(LandpadError::LandingNotFound)?;

        if landing.status != LandingStatus::Pending {
            return Err(LandpadError::NotPending);
        }
        landing.recipient.require_auth();

        // Checks-Effects-Interactions: mark Claimed BEFORE external token transfer.
        let amount = landing.amount_usdc;
        let recipient = landing.recipient.clone();
        landing.status = LandingStatus::Claimed;
        env.storage().persistent().set(&key, &landing);
        env.storage().persistent().extend_ttl(
            &key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );

        let usdc = token::Client::new(&env, &config.usdc_token);
        usdc.transfer(&env.current_contract_address(), &recipient, &amount);
        Ok(amount)
    }

    /// Sender reclaim path after `expires_at` (Unix seconds).
    /// Remains callable even if paused so unclaimed funds can always be recovered cleanly.
    pub fn refund_expired(env: Env, landing_id: u64) -> Result<i128, LandpadError> {
        let config = Self::load_config(&env)?;
        let key = DataKey::Landing(landing_id);
        let mut landing: PendingLanding = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(LandpadError::LandingNotFound)?;

        if landing.status != LandingStatus::Pending {
            return Err(LandpadError::NotPending);
        }
        landing.sender.require_auth();

        if env.ledger().timestamp() <= landing.expires_at {
            return Err(LandpadError::NotExpired);
        }

        // Checks-Effects-Interactions: mark Refunded BEFORE external token transfer.
        let amount = landing.amount_usdc;
        let sender = landing.sender.clone();
        landing.status = LandingStatus::Refunded;
        env.storage().persistent().set(&key, &landing);
        env.storage().persistent().extend_ttl(
            &key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );

        let usdc = token::Client::new(&env, &config.usdc_token);
        usdc.transfer(&env.current_contract_address(), &sender, &amount);
        Ok(amount)
    }

    // -------------------------------------------------------------------------
    // Self-Sustaining XLM Reserve Pool (LPs) & CAP-84 W... Sponsor Tanks
    // -------------------------------------------------------------------------

    /// Permissionless LP deposit into the XLM-to-USDC Reserve Pool.
    /// Returns the LP shares minted.
    pub fn deposit_xlm_pool(
        env: Env,
        lp: Address,
        amount_xlm: i128,
    ) -> Result<i128, LandpadError> {
        let config = Self::load_config(&env)?;
        if config.paused {
            return Err(LandpadError::Paused);
        }
        lp.require_auth();
        if amount_xlm <= 0 {
            return Err(LandpadError::InsufficientXlmPool);
        }

        let xlm = token::Client::new(&env, &config.xlm_token);
        xlm.transfer(&lp, &env.current_contract_address(), &amount_xlm);

        let total_xlm: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPoolXlm)
            .unwrap_or(0);
        let total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalLpShares)
            .unwrap_or(0);

        let minted_shares = if total_shares == 0 || total_xlm == 0 {
            amount_xlm
        } else {
            amount_xlm
                .checked_mul(total_shares)
                .ok_or(LandpadError::ArithmeticOverflow)?
                .checked_div(total_xlm)
                .ok_or(LandpadError::ArithmeticOverflow)?
        };
        if minted_shares <= 0 {
            return Err(LandpadError::ArithmeticOverflow);
        }

        let new_total_xlm = total_xlm
            .checked_add(amount_xlm)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        let new_total_shares = total_shares
            .checked_add(minted_shares)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        let lp_key = DataKey::LpShares(lp);
        let prev_lp_shares: i128 = env.storage().persistent().get(&lp_key).unwrap_or(0);
        let new_lp_shares = prev_lp_shares
            .checked_add(minted_shares)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        env.storage()
            .instance()
            .set(&DataKey::TotalPoolXlm, &new_total_xlm);
        env.storage()
            .instance()
            .set(&DataKey::TotalLpShares, &new_total_shares);
        env.storage().persistent().set(&lp_key, &new_lp_shares);
        env.storage().persistent().extend_ttl(
            &lp_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );
        Self::bump_instance(&env);
        Ok(minted_shares)
    }

    /// Withdraws an LP's proportional share of remaining XLM plus earned USDC.
    /// Remains callable even if paused so LP funds are never locked.
    pub fn withdraw_lp(env: Env, lp: Address) -> Result<(i128, i128), LandpadError> {
        let config = Self::load_config(&env)?;
        lp.require_auth();

        let lp_key = DataKey::LpShares(lp.clone());
        let lp_shares: i128 = env.storage().persistent().get(&lp_key).unwrap_or(0);
        if lp_shares <= 0 {
            return Err(LandpadError::InsufficientXlmPool);
        }

        let total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalLpShares)
            .unwrap_or(0);
        if total_shares <= 0 {
            return Err(LandpadError::ArithmeticOverflow);
        }
        let total_xlm: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPoolXlm)
            .unwrap_or(0);
        let total_usdc: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPoolUsdc)
            .unwrap_or(0);

        let xlm_out = lp_shares
            .checked_mul(total_xlm)
            .ok_or(LandpadError::ArithmeticOverflow)?
            .checked_div(total_shares)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        let usdc_out = lp_shares
            .checked_mul(total_usdc)
            .ok_or(LandpadError::ArithmeticOverflow)?
            .checked_div(total_shares)
            .ok_or(LandpadError::ArithmeticOverflow)?;

        // Checks-Effects-Interactions: update pool accounting BEFORE transfers.
        env.storage().persistent().set(&lp_key, &0i128);
        env.storage().instance().set(
            &DataKey::TotalLpShares,
            &total_shares
                .checked_sub(lp_shares)
                .ok_or(LandpadError::ArithmeticOverflow)?,
        );
        env.storage().instance().set(
            &DataKey::TotalPoolXlm,
            &total_xlm
                .checked_sub(xlm_out)
                .ok_or(LandpadError::ArithmeticOverflow)?,
        );
        env.storage().instance().set(
            &DataKey::TotalPoolUsdc,
            &total_usdc
                .checked_sub(usdc_out)
                .ok_or(LandpadError::ArithmeticOverflow)?,
        );
        Self::bump_instance(&env);

        let contract = env.current_contract_address();
        if xlm_out > 0 {
            let xlm = token::Client::new(&env, &config.xlm_token);
            xlm.transfer(&contract, &lp, &xlm_out);
        }
        if usdc_out > 0 {
            let usdc = token::Client::new(&env, &config.usdc_token);
            usdc.transfer(&contract, &lp, &usdc_out);
        }
        Ok((xlm_out, usdc_out))
    }

    /// Funds a dApp's `$0.00` Welcome Sponsor Tank by numeric `sponsor_id`.
    pub fn fund_sponsor_tank(
        env: Env,
        sponsor: Address,
        sponsor_id: u64,
        amount_xlm: i128,
    ) -> Result<i128, LandpadError> {
        let config = Self::load_config(&env)?;
        if config.paused {
            return Err(LandpadError::Paused);
        }
        sponsor.require_auth();
        if amount_xlm <= 0 {
            return Err(LandpadError::InsufficientSponsorTank);
        }

        let xlm = token::Client::new(&env, &config.xlm_token);
        xlm.transfer(&sponsor, &env.current_contract_address(), &amount_xlm);

        let tank_key = DataKey::SponsorTankXlm(sponsor_id);
        let prev: i128 = env.storage().persistent().get(&tank_key).unwrap_or(0);
        let next = prev
            .checked_add(amount_xlm)
            .ok_or(LandpadError::ArithmeticOverflow)?;
        env.storage().persistent().set(&tank_key, &next);
        env.storage().persistent().extend_ttl(
            &tank_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );
        Self::bump_instance(&env);
        Ok(next)
    }

    /// Protocol 30 CAP-84 `W...` Muxed Address Sponsor Tank top-up.
    /// Extracts the `u64` sponsor ID directly from a `W...` muxed contract address.
    pub fn fund_sponsor_tank_muxed(
        env: Env,
        sponsor: Address,
        tank: MuxedAddress,
        amount_xlm: i128,
    ) -> Result<i128, LandpadError> {
        if tank.address() != env.current_contract_address() {
            return Err(LandpadError::InsufficientSponsorTank);
        }
        let sponsor_id = tank.id().ok_or(LandpadError::InsufficientSponsorTank)?;
        Self::fund_sponsor_tank(env, sponsor, sponsor_id, amount_xlm)
    }

    // -------------------------------------------------------------------------
    // Governance (CAP-87 ML-DSA-65 Post-Quantum Gate + Admin Fallback)
    // -------------------------------------------------------------------------

    /// Updates protocol fee/oracle/pause settings gated by Protocol 30 CAP-87
    /// NIST FIPS 204 `ML-DSA-65` signature verification (`ml_dsa_65_verify`).
    pub fn update_config_pq(
        env: Env,
        new_fee: i128,
        new_max_age_secs: u64,
        new_spread_bps: u32,
        paused: bool,
        sig_ml_dsa_65: BytesN<3309>,
    ) -> Result<(), LandpadError> {
        let config = Self::load_config(&env)?;
        if new_fee > config.max_service_fee_usdc {
            return Err(LandpadError::FeeExceedsCap);
        }
        verify_pq_governance_sig(
            &env,
            &config,
            new_fee,
            new_max_age_secs,
            new_spread_bps,
            paused,
            &sig_ml_dsa_65,
        )?;
        Self::apply_config_update(&env, config, new_fee, new_max_age_secs, new_spread_bps, paused)
    }

    /// Standard Soroban admin config update (ONLY enabled when `pq_admin_pubkey` is `None`,
    /// guaranteeing a classical key cannot bypass an active ML-DSA-65 post-quantum gate).
    pub fn update_config_admin(
        env: Env,
        new_fee: i128,
        new_max_age_secs: u64,
        new_spread_bps: u32,
        paused: bool,
    ) -> Result<(), LandpadError> {
        let config = Self::load_config(&env)?;
        if config.pq_admin_pubkey.is_some() {
            return Err(LandpadError::InvalidPqSignature);
        }
        config.admin.require_auth();
        Self::apply_config_update(&env, config, new_fee, new_max_age_secs, new_spread_bps, paused)
    }

    // -------------------------------------------------------------------------
    // Read-Only Quote & Getters
    // -------------------------------------------------------------------------

    /// Read-only multi-oracle activation quote.
    /// Returns `$0.00` total fee when `sponsor_id` is `Some(...)`.
    pub fn quote_activation(
        env: Env,
        recipe: ArrivalRecipe,
        sponsor_id: Option<u64>,
    ) -> Result<ActivationQuote, LandpadError> {
        let config = Self::load_config(&env)?;
        compute_activation_quote(&env, &config, recipe, sponsor_id)
    }

    pub fn get_landing(env: Env, landing_id: u64) -> Result<PendingLanding, LandpadError> {
        env.storage()
            .persistent()
            .get(&DataKey::Landing(landing_id))
            .ok_or(LandpadError::LandingNotFound)
    }

    pub fn get_config(env: Env) -> Result<ProtocolConfig, LandpadError> {
        Self::load_config(&env)
    }

    pub fn get_pool_stats(env: Env) -> PoolStats {
        PoolStats {
            total_pool_xlm: env
                .storage()
                .instance()
                .get(&DataKey::TotalPoolXlm)
                .unwrap_or(0),
            total_pool_usdc: env
                .storage()
                .instance()
                .get(&DataKey::TotalPoolUsdc)
                .unwrap_or(0),
            total_lp_shares: env
                .storage()
                .instance()
                .get(&DataKey::TotalLpShares)
                .unwrap_or(0),
        }
    }

    pub fn get_sponsor_tank(env: Env, sponsor_id: u64) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::SponsorTankXlm(sponsor_id))
            .unwrap_or(0)
    }

    pub fn get_lp_shares(env: Env, lp: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::LpShares(lp))
            .unwrap_or(0)
    }
}
