use soroban_sdk::{Bytes, BytesN, Env};

use crate::types::{LandpadError, ProtocolConfig};

/// FIPS 204 domain-separation context string for Landpad governance updates.
pub const PQ_GOV_CONTEXT: &[u8] = b"LANDPAD_GOV_V1";

/// Builds the deterministic domain-separated governance message bytes:
/// `network_id (32B) || governance_nonce (u64 BE) || new_fee (i128 BE) ||
///  new_max_age_secs (u64 BE) || new_spread_bps (u32 BE) || paused (u8)`.
pub fn build_governance_payload(
    env: &Env,
    governance_nonce: u64,
    new_fee: i128,
    new_max_age_secs: u64,
    new_spread_bps: u32,
    paused: bool,
) -> Bytes {
    let mut payload = Bytes::new(env);
    let net_id: BytesN<32> = env.ledger().network_id();
    payload.append(&Bytes::from_slice(env, &net_id.to_array()));
    payload.append(&Bytes::from_slice(env, &governance_nonce.to_be_bytes()));
    payload.append(&Bytes::from_slice(env, &new_fee.to_be_bytes()));
    payload.append(&Bytes::from_slice(env, &new_max_age_secs.to_be_bytes()));
    payload.append(&Bytes::from_slice(env, &new_spread_bps.to_be_bytes()));
    payload.append(&Bytes::from_slice(env, &[if paused { 1u8 } else { 0u8 }]));
    payload
}

/// Verifies a Protocol 30 CAP-87 NIST FIPS 204 `ML-DSA-65` governance signature.
/// Traps on invalid signature (standard Soroban `ml_dsa_65_verify` host semantics).
pub fn verify_pq_governance_sig(
    env: &Env,
    config: &ProtocolConfig,
    new_fee: i128,
    new_max_age_secs: u64,
    new_spread_bps: u32,
    paused: bool,
    sig: &BytesN<3309>,
) -> Result<(), LandpadError> {
    let pubkey = config
        .pq_admin_pubkey
        .as_ref()
        .ok_or(LandpadError::InvalidPqSignature)?;

    let msg = build_governance_payload(
        env,
        config.governance_nonce,
        new_fee,
        new_max_age_secs,
        new_spread_bps,
        paused,
    );
    let ctx = Bytes::from_slice(env, PQ_GOV_CONTEXT);

    // Native Protocol 30 CAP-87 host verification (traps if signature is invalid).
    env.crypto().ml_dsa_65_verify(pubkey, &msg, sig, &ctx);
    Ok(())
}
